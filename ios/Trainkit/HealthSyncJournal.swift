import Foundation

/// Read-only HealthKit samples and optional, explicitly enabled workout statistics.
struct HealthSyncRecord: Codable {
    let id: String
    var type: String
    let sourceName: String
    let sourceBundle: String
    let start: String
    let end: String
    var day: String
    var sport: String?
    var durationMin: Double?
    var distanceKm: Double?
    var value: Double?
    var avgHeartRate: Double?
    var avgPowerWatts: Double?
    var elevationM: Double?
    var swimStrokeCount: Int?
    var poolLengthM: Double?
    var minHeartRate: Double?
    var maxHeartRate: Double?
    var maxPowerWatts: Double?
    var elevationDescentM: Double?
    var activeEnergyKcal: Double?
    var basalEnergyKcal: Double?
    var stepCount: Double?
    var avgCadence: Double?
    var avgSpeedKmh: Double?
    var maxSpeedKmh: Double?
    var runningStrideLengthM: Double?
    var runningGroundContactTimeMs: Double?
    var runningVerticalOscillationCm: Double?

    var dictionary: [String: Any] {
        // The bridge and native uploader use exactly the same sample representation.
        guard let data = try? JSONEncoder().encode(self),
              let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return value
    }
}

struct HealthSyncCheckpoint: Codable {
    var anchor: Data?
}

struct HealthSyncBatch: Codable {
    let batchId: String
    let sequence: Int
    let sampleType: String
    let nextAnchor: Data
    let rawCount: Int
    let skippedCount: Int
    let records: [HealthSyncRecord]
    let deletedIds: [String]
    // Older durable batches used the original 200-object query limit.
    var pageLimit: Int? = nil
    var exhausted: Bool { rawCount < (pageLimit ?? 200) }
}

struct HealthSyncAcknowledgement: Decodable {
    let accepted: Bool
    let batchId: String
    let sequence: Int
}

/// Device-specific permission to deliver original workout details. An older
/// summary-only journal decodes without this setting; it cannot silently
/// acquire background detail or route consent.
struct NativeDetailSettings: Codable, Equatable {
    let epoch: String
    let consentId: String
    let includeRoute: Bool
    let historyDays: Int
    var suppressedIds: Set<String> = []
}
struct HealthSyncConnection: Codable {
    let accountId: String
    let generation: String
    let consentId: String
    let historyStart: Date
    var enabled: Bool
    var needsRevocation = false
    var needsDeletion = false
    var nextSequence = 1
    var checkpoints: [String: HealthSyncCheckpoint] = [:]
    var pending: HealthSyncBatch?
    var lastAttemptAt: Date?
    var lastSyncedAt: Date?
    var uploadedSamples = 0
    var skippedSamples = 0
    // Optional additions keep journals written by older builds decodable.
    var scan: HealthSyncScan?
    var historyImportComplete: Bool?
    var workoutMetricsEnabled: Bool?
    var workoutHistoryStart: Date?
    var needsWorkoutBackfill: Bool?
    var workoutMetricImportVersion: Int?
    // The recent lane keeps its own immutable query predicate and anchor.
    // Never move its date boundary while reusing an anchor.
    static let recentWorkoutKey = "trainkit.recentWorkouts.v1"
    var recentWorkoutStart: Date?
    var detailSettings: NativeDetailSettings?
    var detailAttempts: [String: Date]?
    var detailLastSyncedAt: Date?
    var detailUploadedWorkouts: Int?

    mutating func configureDetails(_ settings: NativeDetailSettings?) {
        detailSettings = settings
        detailAttempts = nil
    }

    /// The cloud catalog is the acknowledgement/checkpoint. Failed reads
    /// have bounded cooldowns, without persisting raw medical payloads.
    func nextDetail(_ missing: [String], at now: Date) -> String? {
        guard enabled, let settings = detailSettings else { return nil }
        return missing.first { id in
            UUID(uuidString: id) != nil && !settings.suppressedIds.contains(id) &&
            (detailAttempts?[id].map { now.timeIntervalSince($0) >= 6 * 3600 } ?? true)
        }
    }

    mutating func noteDetailAttempt(_ id: String, at now: Date, uploaded: Bool) {
        if uploaded {
            detailAttempts?.removeValue(forKey: id)
            detailLastSyncedAt = now
            detailUploadedWorkouts = (detailUploadedWorkouts ?? 0) + 1
        } else {
            var attempts = (detailAttempts ?? [:]).filter { now.timeIntervalSince($0.value) < 6 * 3600 }
            attempts[id] = now
            detailAttempts = Dictionary(uniqueKeysWithValues: attempts.sorted { $0.value > $1.value }.prefix(400).map { ($0.key, $0.value) })
        }
    }

    /// Restart only the workout cursor. Existing consent and recovery history
    /// stay intact, and a pending upload must replay byte-for-byte first.
    mutating func prepareRecentWorkouts(at now: Date) {
        if recentWorkoutStart == nil {
            recentWorkoutStart = max(workoutHistoryStart ?? historyStart, now.addingTimeInterval(-7 * 86400))
        }
    }

    mutating func scheduleWorkoutMetricBackfill(version: Int, sampleTypes: [String], workoutType: String, force: Bool = false) {
        guard enabled, workoutMetricsEnabled == true,
              force || (workoutMetricImportVersion ?? 1) < version else { return }
        workoutMetricImportVersion = version
        workoutHistoryStart = Date(timeIntervalSince1970: 0)
        historyImportComplete = false
        scan = HealthSyncScan(types: sampleTypes)
        if pending != nil {
            needsWorkoutBackfill = true
        } else {
            checkpoints.removeValue(forKey: workoutType)
            checkpoints.removeValue(forKey: Self.recentWorkoutKey)
            needsWorkoutBackfill = false
        }
    }

    /// The checkpoint moves only after a matching server acknowledgement. A crash before
    /// this atomic journal write resends the same batch ID/sequence, which is idempotent.
    mutating func acknowledge(_ acknowledgement: HealthSyncAcknowledgement, at date: Date) throws {
        guard enabled, let batch = pending,
              acknowledgement.accepted,
              acknowledgement.batchId == batch.batchId,
              acknowledgement.sequence == batch.sequence,
              batch.sequence == nextSequence else { throw HealthSyncJournalError.invalidAcknowledgement }
        checkpoints[batch.sampleType] = HealthSyncCheckpoint(anchor: batch.nextAnchor)
        scan?.acknowledge(type: batch.sampleType, exhausted: batch.exhausted)
        if needsWorkoutBackfill == true {
            // Never mutate an already queued payload; finish it before restarting
            // the workout query with its expanded permission/history scope.
            checkpoints.removeValue(forKey: "HKWorkoutTypeIdentifier")
            checkpoints.removeValue(forKey: Self.recentWorkoutKey)
            scan?.reopen(type: "HKWorkoutTypeIdentifier")
            historyImportComplete = false
            needsWorkoutBackfill = false
        }
        if scan?.isComplete == true { historyImportComplete = true }
        nextSequence += 1
        uploadedSamples += batch.records.count
        skippedSamples += batch.skippedCount
        lastSyncedAt = date
        pending = nil
    }

    mutating func stop(deleting: Bool = false) {
        enabled = false
        needsRevocation = true
        needsDeletion = needsDeletion || deleting
        // Do not retain sample payloads once sharing stops. Unacknowledged anchors remain
        // unchanged, so an explicit future opt-in can safely restart the history import.
        pending = nil
        scan = nil
        detailSettings = nil
        detailAttempts = nil
        historyImportComplete = false
    }
}

struct HealthSyncJournal: Codable {
    var deviceId = UUID().uuidString.lowercased()
    var connection: HealthSyncConnection?
}

enum HealthSyncJournalError: Error {
    case invalidAcknowledgement
}

/// Durable round-robin cursor: a time slice does not restart at the first type.
/// Exhaustion is committed together with the matching batch acknowledgement.
struct HealthSyncScan: Codable {
    let types: [String]
    private(set) var finished: Set<String> = []
    private(set) var nextIndex = 0
    var isComplete: Bool { types.allSatisfy { finished.contains($0) } }

    mutating func nextType() -> String? {
        guard !types.isEmpty else { return nil }
        for _ in types {
            let type = types[nextIndex % types.count]
            nextIndex = (nextIndex + 1) % types.count
            if !finished.contains(type) { return type }
        }
        return nil
    }
    mutating func acknowledge(type: String, exhausted: Bool) {
        guard types.contains(type) else { return }
        if exhausted { finished.insert(type) } else { finished.remove(type) }
    }
    mutating func reopen(type: String) { finished.remove(type) }
}

/// iOS time limits apply after leaving the foreground, not to an open import.
struct HealthSyncBudget {
    private var backgroundSince: Date?
    mutating func shouldCancel(isForeground: Bool, at date: Date) -> Bool {
        if isForeground { backgroundSince = nil; return false }
        backgroundSince = backgroundSince ?? date
        return date.timeIntervalSince(backgroundSince!) >= 20
    }
}
