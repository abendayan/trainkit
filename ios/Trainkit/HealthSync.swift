import Foundation
import HealthKit
import Network
import UIKit
import CryptoKit

extension Notification.Name {
    static let trainkitHealthSyncChanged = Notification.Name("trainkit.healthSync.changed")
}

private struct HealthCloudStatus: Decodable {
    let generation: String
    let consentRevision: Int
    let enabled: Bool
    let consentId: String?
}

private struct NativeDetailStatus: Decodable {
    let generation: String
    let epoch: String?
    let revision: String?
    let consentId: String?
    let enabled: Bool
    let includeGps: Bool
    let deviceConsentId: String
    let missing: [String]
}
private struct NativeDetailAcknowledgement: Decodable {
    struct Entry: Decodable { let id: String; let digest: String }
    let generation: String
    let epoch: String
    let entry: Entry
}
private enum HealthSyncError: LocalizedError {
    case signIn, unavailable, stopped, cloud(Int), invalidResponse, storage, permission, timedOut
    var errorDescription: String? {
        switch self {
        case .signIn: return "Sign in to your Trainkit account on this device to sync Apple Health."
        case .unavailable: return "Apple Health is unavailable on this device."
        case .stopped: return "Apple Health sharing stopped or the account changed."
        case .cloud(409): return "Cloud Health sharing changed. Review it and enable sharing again to restart."
        case .cloud(401), .cloud(403): return "Your native account session needs to reconnect before Apple Health can sync."
        case .cloud: return "Trainkit could not accept this Health batch. It remains queued for retry."
        case .invalidResponse: return "Trainkit did not acknowledge the Health batch. It remains queued for retry."
        case .storage: return "The protected Health sync checkpoint could not be saved. Unlock the device and try again."
        case .permission: return "The Apple Health permission request did not complete. Review access in Apple Health."
        case .timedOut: return "Apple Health sync will continue when the app next has background time or opens."
        }
    }
}

/// Prevent authenticated Health requests being redirected to another origin.
private final class HealthSyncRedirectGuard: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// One native coordinator owns consent, queries, account checks and durable uploads.
/// Call start() during didFinishLaunching, before awaiting the account SDK or WebKit.
@MainActor
final class HealthSync {
    static let shared = HealthSync()
    private let store = HKHealthStore()
    private let pageSize = 200
    private let workoutPageSize = 20
    private let workoutMetricImportVersion = 2
    private let stoppedKey = "trainkit.healthSync.explicitlyStopped.v1"
    private let endpoint = URL(string: "https://trainkit.dev/api/health")!
    private let network = NWPathMonitor()
    private let redirectGuard = HealthSyncRedirectGuard()
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 15
        configuration.timeoutIntervalForResource = 20
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration, delegate: redirectGuard, delegateQueue: nil)
    }()
    private var journal = HealthSyncJournal()
    private var storageLoaded = false
    private var observers: [HKObserverQuery] = []
    private typealias RawHealthPage = (samples: [HKSample], deleted: [HKDeletedObject], anchor: HKQueryAnchor)
    private var activeQueries: [UUID: (HKQuery, CheckedContinuation<RawHealthPage, Error>)] = [:]
    private var observerCompletions: [UUID: HKObserverQueryCompletionHandler] = [:]
    private var syncTask: Task<Void, Never>?
    private var retryTask: Task<Void, Never>?
    private var runId: UUID?
    private var lifecycle = UUID()
    private var notificationTokens: [NSObjectProtocol] = []
    private var started = false
    private var lastError: String?
    private var detailError: String?
    private var detailBusy = false
    private var backgroundDeliveryEnabled = false
    private var backgroundTypes = Set<String>()
    private var backgroundTypesInFlight = Set<String>()
    private var retryCount = 0
    private var catchupRequested = false
    private var recentWorkoutsPending = true
    private var recentWorkoutsReady = false

    private init() {}

    func start() {
        guard !started else { return }
        started = true
        loadJournal()
        notificationTokens.append(NotificationCenter.default.addObserver(forName: .trainkitAccountWillSignOut, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.forgetAccount() }
        })
        notificationTokens.append(NotificationCenter.default.addObserver(forName: .trainkitAccountChanged, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if let connection = self.journal.connection,
                   NativeAccount.shared.isReady,
                   NativeAccount.shared.userID != connection.accountId { self.forgetAccount() }
                else { self.foreground() }
            }
        })
        notificationTokens.append(NotificationCenter.default.addObserver(forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if !self.storageLoaded || self.journal.connection == nil { self.loadJournal(); self.installObservers() }
                self.requestSync()
            }
        })
        // Register synchronously on launch: HealthKit may wake the app without WebKit
        // ever being opened. Credentials are refreshed and account-checked later.
        installObservers()
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in self?.requestSync() }
        }
        network.start(queue: DispatchQueue(label: "app.trainkit.health-connectivity"))
        requestSync()
    }

    func foreground() {
        if !started { start() }
        if !storageLoaded { loadJournal() }
        installObservers()
        recentWorkoutsPending = true
        recentWorkoutsReady = false
        requestSync()
    }

    func status() -> [String: Any] {
        let connection = journal.connection
        let enabled = connection?.enabled == true && !UserDefaults.standard.bool(forKey: stoppedKey)
        let pending = connection?.pending != nil || connection?.scan?.isComplete == false || connection?.needsRevocation == true || connection?.needsDeletion == true
        let state = syncTask != nil ? "syncing" : !enabled ? "disabled" : lastError != nil ? "waiting" : (connection?.uploadedSamples ?? 0) > 0 ? "ready" : "empty"
        var result: [String: Any] = [
            "available": HKHealthStore.isHealthDataAvailable(), "enabled": enabled,
            "status": state, "pending": pending, "deviceId": journal.deviceId,
            "backgroundDeliveryEnabled": backgroundDeliveryEnabled,
            "readAccess": "unknown", "historyDays": 365,
            "historyImportComplete": connection?.historyImportComplete == true,
            "recentWorkoutsReady": enabled && recentWorkoutsReady,
            "workoutMetricsEnabled": connection?.workoutMetricsEnabled == true,
            "historyStart": ISO8601DateFormatter().string(from: connection?.workoutHistoryStart ?? connection?.historyStart ?? Date()),
            "uploadedSamples": connection?.uploadedSamples ?? 0,
            "skippedSamples": connection?.skippedSamples ?? 0,
            "message": "iOS schedules background updates. Locked Health data, offline access, a force-quit app or expired sign-in can delay delivery; opening Trainkit retries. Apple does not reveal read permission, so an empty result may also mean access was denied."
        ]
        result["accountId"] = connection?.accountId ?? NSNull()
        result["lastAttemptAt"] = connection?.lastAttemptAt.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
        result["lastSyncedAt"] = connection?.lastSyncedAt.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
        result["lastError"] = lastError ?? NSNull()
        result["detailSyncEnabled"] = enabled && connection?.detailSettings != nil
        result["detailSyncBusy"] = detailBusy
        result["detailSyncRoute"] = connection?.detailSettings?.includeRoute ?? false
        result["detailSyncConsentId"] = connection?.detailSettings?.consentId ?? NSNull()
        result["detailSyncHistoryDays"] = connection?.detailSettings?.historyDays ?? 28
        result["detailUploadedWorkouts"] = connection?.detailUploadedWorkouts ?? 0
        result["detailLastSyncedAt"] = connection?.detailLastSyncedAt.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
        result["detailLastError"] = detailError ?? NSNull()
        return result
    }

    /// An explicit app-level opt-in, independent of Apple's per-type read permission.
    func enable() async throws -> [String: Any] {
        if !started { start() }
        guard HKHealthStore.isHealthDataAvailable() else { throw HealthSyncError.unavailable }
        let revision = lifecycle
        let account = try await requireAccount()
        try checkLifecycle(revision, accountId: account.userId)
        if let previous = journal.connection, previous.accountId != account.userId { forgetAccount() }
        // A previous offline disable/delete must finish before creating fresh consent.
        if journal.connection?.needsDeletion == true || journal.connection?.needsRevocation == true {
            try await finishRevocation(accountId: account.userId, revision: lifecycle)
        }
        let enableRevision = lifecycle
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            HealthReader().authorize { error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume() }
            }
        }
        try checkLifecycle(enableRevision, accountId: account.userId)
        let cloud: HealthCloudStatus = try await api(method: "GET", accountId: account.userId, revision: enableRevision)
        try checkLifecycle(enableRevision, accountId: account.userId)
        // Persist the proposed consent before sending it, so a simultaneous disable can
        // revoke that exact ID even if the consent request is still in flight.
        stopWork()
        let consentRevision = lifecycle
        let consentId = UUID().uuidString.lowercased()
        journal.connection = HealthSyncConnection(accountId: account.userId, generation: cloud.generation, consentId: consentId, historyStart: Calendar.current.date(byAdding: .day, value: -365, to: Date())!, enabled: false)
        UserDefaults.standard.set(true, forKey: stoppedKey)
        try saveJournal()
        let payload: [String: Any] = ["action": "consent", "deviceId": journal.deviceId, "generation": cloud.generation, "consentRevision": cloud.consentRevision, "consentId": consentId, "consent": ["version": 1, "grantedAt": ISO8601DateFormatter().string(from: Date())]]
        let acknowledgement: HealthCloudStatus = try await api(method: "POST", body: payload, accountId: account.userId, revision: consentRevision)
        try checkLifecycle(consentRevision, accountId: account.userId)
        guard acknowledgement.enabled, acknowledgement.generation == cloud.generation, acknowledgement.consentId == consentId else { throw HealthSyncError.invalidResponse }
        journal.connection?.enabled = true
        journal.connection?.workoutMetricsEnabled = true
        journal.connection?.scheduleWorkoutMetricBackfill(version: workoutMetricImportVersion, sampleTypes: HealthReader.sampleTypes.map(\.identifier), workoutType: HKObjectType.workoutType().identifier, force: true)
        try saveJournal()
        UserDefaults.standard.set(false, forKey: stoppedKey)
        lastError = nil
        installObservers()
        requestSync()
        return status()
    }

    /// Local sharing stops before any network operation. Offline revocations are durable.
    func disable() async throws -> [String: Any] {
        stopLocally()
        guard let accountId = journal.connection?.accountId else { return status() }
        do { try await finishRevocation(accountId: accountId, revision: lifecycle); lastError = nil }
        catch {
            lastError = "Sharing is stopped on this device. Cloud revocation will retry when this account reconnects."
            scheduleRetry()
        }
        return status()
    }

    func deleteCloudHealth() async throws -> [String: Any] {
        if !started { start() }
        // Stop and persist the user's intent before refreshing a token. Offline auth
        // must never leave sharing enabled or discard a requested cloud deletion.
        stopLocally(deleting: true)
        guard let accountId = NativeAccount.shared.userID ?? journal.connection?.accountId else { throw HealthSyncError.signIn }
        if journal.connection == nil {
            // Deletion is allowed even if this device never enabled Apple Health.
            journal.connection = HealthSyncConnection(accountId: accountId, generation: "", consentId: "", historyStart: Date(), enabled: false)
            journal.connection?.needsDeletion = true
        }
        guard journal.connection?.accountId == accountId else { throw HealthSyncError.stopped }
        try saveJournal()
        do {
            try await finishRevocation(accountId: accountId, revision: lifecycle)
            lastError = nil
        } catch {
            lastError = "Sharing is stopped. Cloud Health deletion is pending and will retry when this account reconnects."
            scheduleRetry()
            throw error
        }
        return status()
    }

    func syncNow() async throws -> [String: Any] {
        guard journal.connection?.enabled == true else { throw HealthSyncError.stopped }
        journal.connection?.detailAttempts = nil
        try saveJournal()
        recentWorkoutsPending = true
        recentWorkoutsReady = false
        requestSync()
        // The bridge starts one owned drain; progress/completion arrive separately.
        // A large history must not hold a JavaScript bridge request open for minutes.
        return status()
    }

    func updateWorkoutAccess() async throws -> [String: Any] {
        guard journal.connection?.enabled == true else { throw HealthSyncError.stopped }
        let revision = lifecycle
        let account = try await requireAccount()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            HealthReader().authorize { error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume() }
            }
        }
        try checkLifecycle(revision, accountId: account.userId)
        // Preserve any in-flight batch exactly, even if its acknowledgement was
        // lost. It must replay before its workout checkpoint can be restarted.
        stopWork()
        journal.connection?.workoutMetricsEnabled = true
        journal.connection?.scheduleWorkoutMetricBackfill(version: workoutMetricImportVersion, sampleTypes: HealthReader.sampleTypes.map(\.identifier), workoutType: HKObjectType.workoutType().identifier, force: true)
        try saveJournal()
        lastError = nil
        installObservers()
        requestSync()
        return status()
    }

    /// Invoked only by explicit settings save. Native background reads are
    /// bound to both the already active Health device and detailed cloud consent.
    func configureDetails(enabled: Bool, epoch: String?, consentId: String?, includeRoute: Bool,
                          historyDays: Int, suppressedIds: Set<String>) async throws -> [String: Any] {
        guard let connection = journal.connection, connection.enabled else {
            if !enabled { return status() }
            throw HealthSyncError.stopped
        }
        guard enabled else {
            stopWork()
            journal.connection?.configureDetails(nil)
            detailError = nil
            try saveJournal()
            installObservers()
            requestSync()
            return status()
        }
        guard let epoch, let consentId, UUID(uuidString: epoch) != nil, UUID(uuidString: consentId) != nil,
              [7,28,84].contains(historyDays), suppressedIds.count <= 100000,
              suppressedIds.allSatisfy({ UUID(uuidString: $0) != nil }) else { throw HealthSyncError.permission }
        let revision = lifecycle
        let account = try await requireAccount()
        guard account.userId == connection.accountId else { throw HealthSyncError.stopped }
        let cloud: NativeDetailStatus = try await detailAPI(method: "GET", query: [
            URLQueryItem(name: "view", value: "missing"), URLQueryItem(name: "deviceId", value: journal.deviceId),
            URLQueryItem(name: "historyDays", value: String(historyDays))
        ], accountId: account.userId, revision: revision)
        guard cloud.enabled, cloud.generation == connection.generation, cloud.epoch == epoch,
              cloud.consentId == consentId, cloud.deviceConsentId == connection.consentId,
              !includeRoute || cloud.includeGps else { throw HealthSyncError.permission }
        try await HealthReader().authorizeWorkoutDetails(includeRoute: includeRoute) {
            try self.checkLifecycle(revision, accountId: account.userId)
        }
        try checkLifecycle(revision, accountId: account.userId)
        stopWork()
        journal.connection?.configureDetails(NativeDetailSettings(epoch: epoch, consentId: consentId,
            includeRoute: includeRoute, historyDays: historyDays, suppressedIds: suppressedIds))
        detailError = nil
        try saveJournal()
        installObservers()
        requestSync()
        return status()
    }

    /// Changes to local review/removal flags never grant sharing. Cancel a
    /// pending native read before applying the new suppression list.
    func updateDetailSuppression(_ ids: Set<String>) throws {
        guard ids.count <= 100000, ids.allSatisfy({ UUID(uuidString: $0) != nil }) else { throw HealthSyncError.permission }
        guard var settings = journal.connection?.detailSettings, settings.suppressedIds != ids else { return }
        settings.suppressedIds = ids
        stopWork()
        journal.connection?.detailSettings = settings
        try saveJournal()
        installObservers()
        requestSync()
    }

    private func installObservers() {
        guard journal.connection?.enabled == true,
              !UserDefaults.standard.bool(forKey: stoppedKey), HKHealthStore.isHealthDataAvailable() else { return }
        let revision = lifecycle
        if observers.isEmpty {
        for type in HealthReader.sampleTypes {
            let isWorkout = type == HKObjectType.workoutType()
            let observer = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, completion, error in
                // Always complete, including permission/locked-store errors, cancellation,
                // sign-out and observer callbacks racing with coordinator shutdown.
                Task { @MainActor in
                    guard let self, self.lifecycle == revision, self.journal.connection?.enabled == true else { completion(); return }
                    if let error {
                        self.lastError = self.message(for: error)
                        completion()
                        self.scheduleRetry()
                        return
                    }
                    self.observerCompletions[UUID()] = completion
                    if isWorkout {
                        self.recentWorkoutsPending = true
                        self.recentWorkoutsReady = false
                    }
                    self.requestSync()
                }
            }
            observers.append(observer)
            store.execute(observer)
        }
        }
        // A temporary registration failure must not permanently disable automatic
        // delivery. Retry only missing registrations on subsequent foregrounds.
        for type in HealthReader.sampleTypes {
            let identifier = type.identifier
            guard !backgroundTypes.contains(identifier), backgroundTypesInFlight.insert(identifier).inserted else { continue }
            store.enableBackgroundDelivery(for: type, frequency: .immediate) { [weak self] success, _ in
                Task { @MainActor in
                    guard let self, self.lifecycle == revision else { return }
                    self.backgroundTypesInFlight.remove(identifier)
                    if success {
                        self.backgroundTypes.insert(identifier)
                        self.backgroundDeliveryEnabled = self.backgroundTypes.count == HealthReader.sampleTypes.count
                    } else {
                        self.backgroundDeliveryEnabled = false
                        self.lastError = "Background Health delivery is unavailable. Opening Trainkit still retries sync."
                    }
                }
            }
        }
    }

    private func requestSync() {
        guard started, storageLoaded,
              let connection = journal.connection,
              connection.enabled || connection.needsRevocation || connection.needsDeletion else { completeObservers(); return }
        guard syncTask == nil else { catchupRequested = true; return }
        retryTask?.cancel()
        retryTask = nil
        catchupRequested = false
        recentWorkoutsPending = true
        recentWorkoutsReady = false
        let id = UUID()
        let revision = lifecycle
        runId = id
        syncTask = Task { [weak self] in
            guard let self, self.runId == id, self.lifecycle == revision, !Task.isCancelled else { return }
            var backgroundTask = UIBackgroundTaskIdentifier.invalid
            backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Apple Health sync") { [weak self] in
                Task { @MainActor in
                    guard let self, self.runId == id else { return }
                    self.syncTask?.cancel()
                    self.cancelQueries()
                    self.completeObservers()
                    if backgroundTask != .invalid {
                        UIApplication.shared.endBackgroundTask(backgroundTask)
                        backgroundTask = .invalid
                    }
                }
            }
            let watchdog = Task { [weak self] in
                // Foreground imports can take minutes. Only bound time spent in
                // the background, including a transition while an upload awaits.
                var budget = HealthSyncBudget()
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    guard !Task.isCancelled, let self, self.runId == id else { return }
                    if budget.shouldCancel(isForeground: UIApplication.shared.applicationState == .active, at: Date()) {
                        self.syncTask?.cancel()
                        self.cancelQueries()
                        return
                    }
                }
            }
            defer {
                watchdog.cancel()
                if backgroundTask != .invalid { UIApplication.shared.endBackgroundTask(backgroundTask) }
                if self.runId == id {
                    self.syncTask = nil
                    self.runId = nil
                    self.completeObservers()
                    NotificationCenter.default.post(name: .trainkitHealthSyncChanged, object: nil)
                }
            }
            do {
                // Re-enrich already synced workouts once after the reader changes,
                // but only for accounts that already opted into workout metrics.
                if self.journal.connection?.enabled == true,
                   self.journal.connection?.workoutMetricsEnabled == true,
                   (self.journal.connection?.workoutMetricImportVersion ?? 1) < self.workoutMetricImportVersion {
                    self.journal.connection?.scheduleWorkoutMetricBackfill(version: self.workoutMetricImportVersion, sampleTypes: HealthReader.sampleTypes.map(\.identifier), workoutType: HKObjectType.workoutType().identifier)
                    try self.saveJournal()
                }
                if self.journal.connection?.enabled == true && self.journal.connection?.recentWorkoutStart == nil {
                    self.journal.connection?.prepareRecentWorkouts(at: Date())
                    try self.saveJournal()
                }
                if self.journal.connection?.scan == nil || self.journal.connection?.scan?.isComplete == true {
                    self.journal.connection?.scan = HealthSyncScan(types: HealthReader.sampleTypes.map(\.identifier))
                    try self.saveJournal()
                }
                while true {
                    guard self.runId == id, self.lifecycle == revision, !Task.isCancelled else { return }
                    let more = try await self.performSync(revision: revision)
                    guard self.lifecycle == revision else { return }
                    self.lastError = nil
                    self.retryCount = 0
                    // The watchdog and iOS expiration handler bound background
                    // time. Do not abandon a scan just because one slice ended.
                    if !more {
                        guard self.catchupRequested else { return }
                        // An observer/foreground event received during the scan
                        // requests one more pass; it cannot be lost at completion.
                        self.catchupRequested = false
                        self.recentWorkoutsPending = true
                        self.recentWorkoutsReady = false
                        self.journal.connection?.scan = HealthSyncScan(types: HealthReader.sampleTypes.map(\.identifier))
                        try self.saveJournal()
                    }
                    await Task.yield()
                }
            } catch {
                guard self.lifecycle == revision else { return }
                self.lastError = self.message(for: error)
                if case HealthSyncError.cloud(409) = error { self.stopLocally() }
                else { self.scheduleRetry() }
                // Never let a catch-up flag bypass the error retry backoff.
            }
        }
        NotificationCenter.default.post(name: .trainkitHealthSyncChanged, object: nil)
    }

    /// One bounded slice, retaining the journal's scan cursor between slices.
    private func performSync(revision: UUID) async throws -> Bool {
        guard let connection = journal.connection else { return false }
        let account = try await requireAccount()
        try checkLifecycle(revision, accountId: account.userId)
        guard account.userId == connection.accountId else { forgetAccount(); throw HealthSyncError.stopped }
        if connection.needsDeletion || connection.needsRevocation {
            try await finishRevocation(accountId: account.userId, revision: revision)
            return false
        }
        guard connection.enabled, !UserDefaults.standard.bool(forKey: stoppedKey) else { throw HealthSyncError.stopped }
        journal.connection?.lastAttemptAt = Date()
        try saveJournal()
        let cloud: HealthCloudStatus = try await api(method: "GET", accountId: account.userId, revision: revision)
        guard cloud.enabled, cloud.generation == connection.generation, cloud.consentId == connection.consentId else { throw HealthSyncError.cloud(409) }
        let deadline = Date().addingTimeInterval(18)
        for _ in 0..<32 {
            try checkLifecycle(revision, accountId: account.userId)
            if Date() >= deadline { return true }
            let batch: HealthSyncBatch
            if let pending = journal.connection?.pending { batch = pending }
            else {
                if recentWorkoutsPending, let start = journal.connection?.recentWorkoutStart {
                    // Clear before awaiting; an observer arriving during the query
                    // can set this again, and an exhausted page won't erase it.
                    recentWorkoutsPending = false
                    batch = try await readPage(type: HKObjectType.workoutType(), checkpointKey: HealthSyncConnection.recentWorkoutKey, startOverride: start, revision: revision)
                } else {
                    guard let identifier = journal.connection?.scan?.nextType(),
                          let type = HealthReader.sampleTypes.first(where: { $0.identifier == identifier }) else {
                        return await performDetailSlice(revision: revision, accountId: account.userId, deadline: deadline)
                    }
                    batch = try await readPage(type: type, checkpointKey: identifier, revision: revision)
                }
                try checkLifecycle(revision, accountId: account.userId)
                journal.connection?.pending = batch
                try saveJournal()
            }
            guard let current = journal.connection else { throw HealthSyncError.stopped }
            let payload: [String: Any] = ["action": "sync", "deviceId": journal.deviceId, "generation": current.generation, "consentId": current.consentId, "batchId": batch.batchId, "sequence": batch.sequence, "records": batch.records.map(\.dictionary), "deletedIds": batch.deletedIds]
            let acknowledgement: HealthSyncAcknowledgement = try await api(method: "POST", body: payload, accountId: account.userId, revision: revision)
            try checkLifecycle(revision, accountId: account.userId)
            var acknowledged = current
            try acknowledged.acknowledge(acknowledgement, at: Date())
            journal.connection = acknowledged
            do { try saveJournal() }
            catch { journal.connection = current; throw error }
            if batch.sampleType == HealthSyncConnection.recentWorkoutKey {
                if !batch.exhausted || acknowledged.checkpoints[HealthSyncConnection.recentWorkoutKey] == nil {
                    recentWorkoutsPending = true
                }
                recentWorkoutsReady = !recentWorkoutsPending
                if recentWorkoutsReady {
                    NotificationCenter.default.post(name: .trainkitHealthSyncChanged, object: nil)
                }
            }
            // Prefer new workout details without requiring the entire historic
            // import to settle first. A detail failure never moves summary anchors.
            if !recentWorkoutsPending,
               (batch.sampleType == HealthSyncConnection.recentWorkoutKey || UIApplication.shared.applicationState != .active),
               batch.records.contains(where: { $0.type == "workout" }), Date().addingTimeInterval(5) < deadline {
                _ = await performDetailSlice(revision: revision, accountId: account.userId, deadline: deadline)
            }
            if acknowledged.scan?.isComplete == true && !recentWorkoutsPending {
                return await performDetailSlice(revision: revision, accountId: account.userId, deadline: deadline)
            }
        }
        return true
    }

    /// Best-effort bounded work in the same observer delivery/task lifecycle.
    /// Never advance the summary anchor based on a detail result; never let a
    /// detail failure revoke aggregate consent. The server lists still-missing
    /// UUIDs on the next wake, including after a lost acknowledgement.
    private func performDetailSlice(revision: UUID, accountId: String, deadline: Date) async -> Bool {
        guard let connection = journal.connection, connection.enabled, let settings = connection.detailSettings else { return false }
        guard Date().addingTimeInterval(4) < deadline else { return UIApplication.shared.applicationState == .active }
        detailBusy = true
        defer { if lifecycle == revision { detailBusy = false } }
        do {
            let cloud: NativeDetailStatus = try await detailAPI(method: "GET", query: [
                URLQueryItem(name: "view", value: "missing"), URLQueryItem(name: "deviceId", value: journal.deviceId),
                URLQueryItem(name: "historyDays", value: String(settings.historyDays))
            ], accountId: accountId, revision: revision)
            guard cloud.generation == connection.generation, cloud.enabled, cloud.epoch == settings.epoch,
                  cloud.consentId == settings.consentId, cloud.deviceConsentId == connection.consentId,
                  !settings.includeRoute || cloud.includeGps, let cloudRevision = cloud.revision else {
                detailError = "Detailed sharing changed. Open Apple Health settings to review it."
                return false
            }
            guard cloud.missing.count <= 200, let id = journal.connection?.nextDetail(cloud.missing, at: Date()),
                  let uuid = UUID(uuidString: id) else { return false }
            guard Date().addingTimeInterval(3) < deadline else { return UIApplication.shared.applicationState == .active }
            do {
                let result = try await HealthReader().readWorkoutTrack(id: uuid, includeRoute: settings.includeRoute, requestAccess: false) {
                    try self.checkLifecycle(revision, accountId: accountId)
                    guard self.journal.connection?.detailSettings == settings, self.journal.connection?.enabled == true else { throw HealthSyncError.stopped }
                    if UIApplication.shared.applicationState != .active, Date() >= deadline { throw HealthSyncError.timedOut }
                }
                try checkLifecycle(revision, accountId: accountId)
                guard let track = result["track"] as? [String: Any] else { throw HealthSyncError.invalidResponse }
                let plain = try JSONSerialization.data(withJSONObject: track, options: [.sortedKeys])
                guard plain.count <= 16 * 1024 * 1024 else { throw HealthSyncError.cloud(413) }
                let compressed = try (plain as NSData).compressed(using: .zlib) as Data
                guard compressed.count <= 2_750_000 else { throw HealthSyncError.cloud(413) }
                let digest = SHA256.hash(data: plain).map { String(format: "%02x", $0) }.joined()
                let payload: [String: Any] = [
                    "generation": connection.generation, "epoch": settings.epoch, "revision": cloudRevision,
                    "consentId": settings.consentId, "deviceId": journal.deviceId, "deviceConsentId": connection.consentId,
                    "expectedDigest": NSNull(), "digest": digest, "payload": compressed.base64EncodedString(), "encoding": "native-deflate"
                ]
                let ack: NativeDetailAcknowledgement = try await detailAPI(method: "PUT", query: [URLQueryItem(name: "id", value: id)],
                    body: payload, accountId: accountId, revision: revision)
                guard ack.generation == connection.generation, ack.epoch == settings.epoch, ack.entry.id == id, ack.entry.digest == digest else { throw HealthSyncError.invalidResponse }
                journal.connection?.noteDetailAttempt(id, at: Date(), uploaded: true)
                try saveJournal()
                detailError = nil
            } catch {
                guard lifecycle == revision, !Task.isCancelled else { return false }
                // Cancellation/time limits or network failure are retried at
                // the next opportunity. Non-readable samples use a cooldown.
                if case HealthSyncError.timedOut = error { return false }
                journal.connection?.noteDetailAttempt(id, at: Date(), uploaded: false)
                try? saveJournal()
                detailError = "Some workout details could not be uploaded. They may be unavailable, too large, or already stored from another device. Open Trainkit to review."
            }
            return UIApplication.shared.applicationState == .active &&
                cloud.missing.contains { $0 != id && self.journal.connection?.nextDetail([$0], at: Date()) != nil }
        } catch {
            if lifecycle == revision && !Task.isCancelled { detailError = "Detailed recording sync is waiting for access or connectivity." }
            return false
        }
    }

    private func detailAPI<T: Decodable>(method: String, query: [URLQueryItem], body: [String: Any]? = nil,
                                         accountId: String, revision: UUID) async throws -> T {
        let account = try await requireAccount()
        try checkLifecycle(revision, accountId: accountId)
        guard account.userId == accountId else { throw HealthSyncError.stopped }
        var url = URLComponents(string: "https://trainkit.dev/api/workout-tracks")!
        url.queryItems = query
        var request = URLRequest(url: url.url!)
        request.httpMethod = method
        request.setValue("Bearer " + account.token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            let encoded = try JSONSerialization.data(withJSONObject: body)
            guard encoded.count <= 3_700_000 else { throw HealthSyncError.cloud(413) }
            request.httpBody = encoded
        }
        let (data, response) = try await session.data(for: request)
        try checkLifecycle(revision, accountId: accountId)
        guard let http = response as? HTTPURLResponse else { throw HealthSyncError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else { throw HealthSyncError.cloud(http.statusCode) }
        guard data.count <= 128 * 1024 else { throw HealthSyncError.invalidResponse }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func readPage(type: HKSampleType, checkpointKey: String, startOverride: Date? = nil, revision: UUID) async throws -> HealthSyncBatch {
        guard let connection = journal.connection else { throw HealthSyncError.stopped }
        let anchor: HKQueryAnchor?
        if let data = connection.checkpoints[checkpointKey]?.anchor {
            // A corrupt anchor fails closed; silently resetting could duplicate history.
            guard let decoded = try NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data) else { throw HealthSyncError.storage }
            anchor = decoded
        } else { anchor = nil }
        let workout = type == HKObjectType.workoutType()
        let start = startOverride ?? (workout ? connection.workoutHistoryStart ?? connection.historyStart : connection.historyStart)
        let limit = workout ? workoutPageSize : pageSize
        let predicate = HKQuery.predicateForSamples(withStart: start, end: nil, options: .strictStartDate)
        let queryId = UUID()
        let page: RawHealthPage = try await withTaskCancellationHandler(operation: {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                let query = HKAnchoredObjectQuery(type: type, predicate: predicate, anchor: anchor, limit: limit) { [weak self] _, samples, deleted, nextAnchor, error in
                    Task { @MainActor in
                        guard let self, let (_, continuation) = self.activeQueries.removeValue(forKey: queryId) else { return }
                        guard self.lifecycle == revision else { continuation.resume(throwing: HealthSyncError.stopped); return }
                        if let error { continuation.resume(throwing: error); return }
                        do {
                            guard let nextAnchor else { throw HealthSyncError.invalidResponse }
                            continuation.resume(returning: (samples ?? [], deleted ?? [], nextAnchor))
                        } catch { continuation.resume(throwing: error) }
                    }
                }
                activeQueries[queryId] = (query, continuation)
                store.execute(query)
            }
        }, onCancel: {
            Task { @MainActor [weak self] in self?.cancelQuery(queryId) }
        })
        var records: [HealthSyncRecord] = []
        // HealthKit anchored queries do not provide a sort descriptor. Prefer
        // the newest entries within each bounded page without altering its anchor.
        let samples = workout ? page.samples.sorted { $0.startDate > $1.startDate } : page.samples
        for sample in samples {
            try Task.checkCancellation()
            if let record = try await HealthReader.enrichedRecord(for: sample, store: store, includeWorkoutMetrics: connection.workoutMetricsEnabled == true) { records.append(record) }
        }
        try checkLifecycle(revision, accountId: connection.accountId)
        let encoded = try NSKeyedArchiver.archivedData(withRootObject: page.anchor, requiringSecureCoding: true)
        return HealthSyncBatch(batchId: UUID().uuidString.lowercased(), sequence: connection.nextSequence, sampleType: checkpointKey, nextAnchor: encoded, rawCount: page.samples.count + page.deleted.count, skippedCount: page.samples.count - records.count, records: records, deletedIds: page.deleted.map { $0.uuid.uuidString.lowercased() }, pageLimit: limit)
    }

    private func finishRevocation(accountId: String, revision: UUID) async throws {
        guard let connection = journal.connection, connection.accountId == accountId else { throw HealthSyncError.stopped }
        if connection.needsDeletion {
            let _: [String: JSONValue] = try await api(method: "DELETE", accountId: accountId, revision: revision)
            try checkLifecycle(revision, accountId: accountId)
            journal.connection = nil
        } else if connection.needsRevocation {
            let payload: [String: Any] = ["action": "disable", "deviceId": journal.deviceId, "generation": connection.generation, "consentId": connection.consentId]
            do {
                let _: HealthCloudStatus = try await api(method: "POST", body: payload, accountId: accountId, revision: revision)
            } catch HealthSyncError.cloud(409) {
                // A changed cloud generation/consent already rejects this device's old
                // batches. No new consent is created by a retry of an offline disable.
            }
            try checkLifecycle(revision, accountId: accountId)
            journal.connection?.needsRevocation = false
        }
        try saveJournal()
    }

    private func api<T: Decodable>(method: String, body: [String: Any]? = nil, accountId: String, revision: UUID) async throws -> T {
        let account = try await requireAccount()
        try checkLifecycle(revision, accountId: accountId)
        guard account.userId == accountId else { throw HealthSyncError.stopped }
        var components = URLComponents(url: endpoint, resolvingAgainstBaseURL: false)!
        if method == "GET" { components.queryItems = [URLQueryItem(name: "view", value: "status"), URLQueryItem(name: "deviceId", value: journal.deviceId)] }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        request.setValue("Bearer \(account.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        try checkLifecycle(revision, accountId: accountId)
        guard let response = response as? HTTPURLResponse else { throw HealthSyncError.invalidResponse }
        guard (200..<300).contains(response.statusCode) else { throw HealthSyncError.cloud(response.statusCode) }
        guard data.count <= 128 * 1024 else { throw HealthSyncError.invalidResponse }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw HealthSyncError.invalidResponse }
    }

    private func requireAccount() async throws -> NativeSession {
        guard let account = try await NativeAccount.shared.currentSession() else { throw HealthSyncError.signIn }
        return account
    }

    private func checkLifecycle(_ revision: UUID, accountId: String) throws {
        try Task.checkCancellation()
        guard lifecycle == revision, NativeAccount.shared.userID == accountId else { throw HealthSyncError.stopped }
    }

    private func stopLocally(deleting: Bool = false) {
        UserDefaults.standard.set(true, forKey: stoppedKey)
        stopWork()
        journal.connection?.stop(deleting: deleting)
        do { try saveJournal() } catch { lastError = HealthSyncError.storage.localizedDescription }
    }

    private func forgetAccount() {
        UserDefaults.standard.set(true, forKey: stoppedKey)
        stopWork()
        journal.connection = nil
        // No old account's samples, anchors, consent or credentials are available to a
        // replacement account. Auth SDK owns and removes its Keychain credentials.
        try? saveJournal()
        lastError = nil
    }

    private func stopWork() {
        lifecycle = UUID()
        syncTask?.cancel()
        syncTask = nil
        runId = nil
        retryTask?.cancel()
        retryTask = nil
        catchupRequested = false
        recentWorkoutsPending = true
        recentWorkoutsReady = false
        detailBusy = false
        detailError = nil
        cancelQueries()
        for observer in observers { store.stop(observer) }
        observers.removeAll()
        backgroundDeliveryEnabled = false
        backgroundTypes.removeAll()
        backgroundTypesInFlight.removeAll()
        // Limit to these four types, and issue disables before a future enable so
        // HealthKit receives operations in lifecycle order.
        for type in HealthReader.sampleTypes { store.disableBackgroundDelivery(for: type) { _, _ in } }
        completeObservers()
    }

    private func cancelQueries() {
        for id in Array(activeQueries.keys) { cancelQuery(id) }
    }

    private func cancelQuery(_ id: UUID) {
        guard let (query, continuation) = activeQueries.removeValue(forKey: id) else { return }
        store.stop(query)
        continuation.resume(throwing: CancellationError())
    }

    private func completeObservers() {
        let completions = Array(observerCompletions.values)
        observerCompletions.removeAll()
        for completion in completions { completion() }
    }

    private func scheduleRetry() {
        guard retryTask == nil, journal.connection != nil else { return }
        retryCount = min(retryCount + 1, 6)
        let delay = UInt64(min(300, 5 * (1 << retryCount))) * 1_000_000_000
        retryTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: delay)
            guard !Task.isCancelled, let self else { return }
            self.retryTask = nil
            // A suspended process has no timer guarantee. Next observer, connectivity
            // change, unlock or foreground launch retries the same durable batch.
            self.requestSync()
        }
    }

    private func message(for error: Error) -> String {
        if let error = error as? HealthSyncError { return error.localizedDescription }
        if error is CancellationError { return HealthSyncError.timedOut.localizedDescription }
        let value = error as NSError
        if value.domain == HKErrorDomain {
            return "Apple Health could not be read. Unlock the device and review Health access; Trainkit will retry without advancing its checkpoint."
        }
        return "Apple Health sync is waiting for connectivity or native sign-in. Pending changes will retry automatically when iOS gives Trainkit time, or when you open the app."
    }

    private var journalURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("HealthSync", isDirectory: true).appendingPathComponent("journal-v1.json")
    }

    private func loadJournal() {
        do {
            let url = journalURL
            if FileManager.default.fileExists(atPath: url.path) {
                journal = try JSONDecoder().decode(HealthSyncJournal.self, from: Data(contentsOf: url))
            }
            storageLoaded = true
            if UserDefaults.standard.bool(forKey: stoppedKey) { journal.connection?.enabled = false }
        } catch {
            // Never replace an unreadable protected journal with a fresh anchor.
            storageLoaded = false
            lastError = HealthSyncError.storage.localizedDescription
        }
    }

    private func saveJournal() throws {
        do {
            let url = journalURL
            let folder = url.deletingLastPathComponent()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
            try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: folder.path)
            var folderURL = folder
            var excluded = URLResourceValues()
            excluded.isExcludedFromBackup = true
            try folderURL.setResourceValues(excluded)
            try JSONEncoder().encode(journal).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            var fileURL = url
            try fileURL.setResourceValues(excluded)
            storageLoaded = true
        } catch { throw HealthSyncError.storage }
    }
}

/// DELETE acknowledgements are intentionally not coupled to training-state fields.
private enum JSONValue: Decodable {
    case ignored
    init(from decoder: Decoder) throws { self = .ignored }
}
