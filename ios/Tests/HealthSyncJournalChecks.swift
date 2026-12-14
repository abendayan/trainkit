import Foundation

/// Run without an iPhone or account:
/// swiftc ios/Trainkit/HealthSyncJournal.swift ios/Tests/HealthSyncJournalChecks.swift -o /tmp/trainkit-health-journal-checks
/// /tmp/trainkit-health-journal-checks
@main
enum HealthSyncJournalChecks {
    static func main() throws {
        var measuredRun = HealthSyncRecord(id: UUID().uuidString, type: "workout", sourceName: "Watch", sourceBundle: "test.watch", start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:30:00Z", day: "2026-12-01", sport: "run", durationMin: 30)
        measuredRun.maxHeartRate = 175
        measuredRun.activeEnergyKcal = 300
        measuredRun.stepCount = 5100
        measuredRun.avgCadence = 170
        measuredRun.runningStrideLengthM = 1.1
        measuredRun.runningGroundContactTimeMs = 245
        measuredRun.runningVerticalOscillationCm = 8.5
        let restoredRun = try JSONDecoder().decode(HealthSyncRecord.self, from: JSONEncoder().encode(measuredRun))
        precondition(restoredRun.maxHeartRate == 175 && restoredRun.activeEnergyKcal == 300)
        precondition(restoredRun.stepCount == 5100 && restoredRun.avgCadence == 170)
        precondition(restoredRun.runningStrideLengthM == 1.1 && restoredRun.runningGroundContactTimeMs == 245 && restoredRun.runningVerticalOscillationCm == 8.5)
        precondition(measuredRun.dictionary["avgCadence"] as? Double == 170)
        let firstAnchor = Data([1, 2, 3])
        let nextAnchor = Data([4, 5, 6])
        let record = HealthSyncRecord(id: UUID().uuidString, type: "hrv", sourceName: "Watch", sourceBundle: "com.apple.health", start: "2026-12-04T01:00:00Z", end: "2026-12-04T01:00:00Z", day: "2026-12-04", value: 45)
        let batch = HealthSyncBatch(batchId: UUID().uuidString, sequence: 1, sampleType: "hrv", nextAnchor: nextAnchor, rawCount: 3, skippedCount: 1, records: [record], deletedIds: [UUID().uuidString])
        var connection = HealthSyncConnection(accountId: "account-a", generation: UUID().uuidString, consentId: UUID().uuidString, historyStart: Date(timeIntervalSince1970: 0), enabled: true)
        connection.checkpoints["hrv"] = HealthSyncCheckpoint(anchor: firstAnchor)
        connection.pending = batch
        let journal = HealthSyncJournal(connection: connection)
        let encoded = try JSONEncoder().encode(journal)
        var restored = try JSONDecoder().decode(HealthSyncJournal.self, from: encoded)
        precondition(restored.deviceId == journal.deviceId)
        precondition(restored.connection?.accountId == "account-a")
        precondition(restored.connection?.pending?.batchId == batch.batchId)
        precondition(restored.connection?.pending?.deletedIds == batch.deletedIds)
        precondition(restored.connection?.checkpoints["hrv"]?.anchor == firstAnchor, "An unacknowledged batch cannot move the anchor")

        for acknowledgement in [
            HealthSyncAcknowledgement(accepted: false, batchId: batch.batchId, sequence: 1),
            HealthSyncAcknowledgement(accepted: true, batchId: UUID().uuidString, sequence: 1),
            HealthSyncAcknowledgement(accepted: true, batchId: batch.batchId, sequence: 2)
        ] {
            do {
                try restored.connection!.acknowledge(acknowledgement, at: Date())
                preconditionFailure("A mismatched server acknowledgement must fail")
            } catch HealthSyncJournalError.invalidAcknowledgement {}
            precondition(restored.connection?.pending?.batchId == batch.batchId)
            precondition(restored.connection?.checkpoints["hrv"]?.anchor == firstAnchor)
        }

        let accepted = HealthSyncAcknowledgement(accepted: true, batchId: batch.batchId, sequence: 1)
        let acknowledgedAt = Date(timeIntervalSince1970: 12345)
        try restored.connection!.acknowledge(accepted, at: acknowledgedAt)
        precondition(restored.connection?.pending == nil)
        precondition(restored.connection?.checkpoints["hrv"]?.anchor == nextAnchor)
        precondition(restored.connection?.nextSequence == 2)
        precondition(restored.connection?.uploadedSamples == 1)
        precondition(restored.connection?.skippedSamples == 1)
        precondition(restored.connection?.lastSyncedAt == acknowledgedAt)
        do {
            try restored.connection!.acknowledge(accepted, at: Date())
            preconditionFailure("An already committed acknowledgement cannot advance twice")
        } catch HealthSyncJournalError.invalidAcknowledgement {}

        connection.stop(deleting: true)
        precondition(!connection.enabled && connection.needsRevocation && connection.needsDeletion)
        precondition(connection.pending == nil, "Stopping drops health payloads immediately")
        precondition(connection.checkpoints["hrv"]?.anchor == firstAnchor)
        do {
            connection.pending = batch
            try connection.acknowledge(accepted, at: Date())
            preconditionFailure("A stopped connection cannot accept an in-flight acknowledgement")
        } catch HealthSyncJournalError.invalidAcknowledgement {}

        restored.connection = nil // Sign-out drops all account-scoped consent and data.
        let signedOut = try JSONDecoder().decode(HealthSyncJournal.self, from: JSONEncoder().encode(restored))
        precondition(signedOut.connection == nil && signedOut.deviceId == journal.deviceId)
        // Decode the schema written by build 4: optional new fields must not
        // make an existing account lose its consent, pending batch or anchors.
        var legacyObject = try JSONSerialization.jsonObject(with: encoded) as! [String: Any]
        var legacyConnection = legacyObject["connection"] as! [String: Any]
        for key in ["scan", "historyImportComplete", "workoutMetricsEnabled", "workoutHistoryStart", "needsWorkoutBackfill"] { legacyConnection.removeValue(forKey: key) }
        legacyObject["connection"] = legacyConnection
        let legacy = try JSONDecoder().decode(HealthSyncJournal.self, from: JSONSerialization.data(withJSONObject: legacyObject))
        precondition(legacy.connection?.pending?.batchId == batch.batchId)
        precondition(legacy.connection?.workoutMetricsEnabled == nil)

        var scan = HealthSyncScan(types: ["workout", "sleep", "resting", "hrv"])
        precondition(scan.nextType() == "workout")
        scan.acknowledge(type: "workout", exhausted: false)
        // Save/reload between every tiny slice: later types cannot starve.
        scan = try JSONDecoder().decode(HealthSyncScan.self, from: JSONEncoder().encode(scan))
        precondition(scan.nextType() == "sleep")
        scan.acknowledge(type: "sleep", exhausted: true)
        precondition(scan.nextType() == "resting")
        scan.acknowledge(type: "resting", exhausted: true)
        precondition(scan.nextType() == "hrv")
        scan.acknowledge(type: "hrv", exhausted: true)
        precondition(!scan.isComplete && scan.nextType() == "workout")
        scan.acknowledge(type: "workout", exhausted: true)
        precondition(scan.isComplete && scan.nextType() == nil)
        scan.reopen(type: "workout")
        precondition(!scan.isComplete && scan.nextType() == "workout")

        // Short/deletion-only/skipped pages exhaust only after the server ack.
        var importing = legacy.connection!
        importing.scan = HealthSyncScan(types: [batch.sampleType])
        importing.historyImportComplete = false
        do { try importing.acknowledge(HealthSyncAcknowledgement(accepted: false, batchId: batch.batchId, sequence: batch.sequence), at: acknowledgedAt); preconditionFailure() }
        catch HealthSyncJournalError.invalidAcknowledgement {}
        precondition(importing.scan?.isComplete == false && importing.historyImportComplete == false)
        try importing.acknowledge(accepted, at: acknowledgedAt)
        precondition(importing.scan?.isComplete == true && importing.historyImportComplete == true)
        importing.stop()
        precondition(importing.scan == nil && importing.historyImportComplete == false)

        // A permission upgrade never changes an old pending batch. Replay it
        // first, then remove only the workout anchor to backfill new statistics.
        var upgrading = legacy.connection!
        upgrading.checkpoints["HKWorkoutTypeIdentifier"] = HealthSyncCheckpoint(anchor: firstAnchor)
        upgrading.scan = HealthSyncScan(types: ["HKWorkoutTypeIdentifier", batch.sampleType])
        upgrading.needsWorkoutBackfill = true
        try upgrading.acknowledge(accepted, at: acknowledgedAt)
        precondition(upgrading.checkpoints["HKWorkoutTypeIdentifier"] == nil)
        precondition(upgrading.checkpoints[batch.sampleType]?.anchor == nextAnchor)
        precondition(upgrading.historyImportComplete == false && upgrading.needsWorkoutBackfill == false)

        // A reader upgrade must backfill a previously completed import, but
        // never silently expand an older connection's permission scope.
        let workoutType = "HKWorkoutTypeIdentifier"
        var migration = legacy.connection!
        migration.checkpoints[workoutType] = HealthSyncCheckpoint(anchor: firstAnchor)
        migration.scheduleWorkoutMetricBackfill(version: 2, sampleTypes: [workoutType, batch.sampleType], workoutType: workoutType)
        precondition(migration.workoutMetricImportVersion == nil && migration.checkpoints[workoutType]?.anchor == firstAnchor)
        migration.workoutMetricsEnabled = true
        migration.scheduleWorkoutMetricBackfill(version: 2, sampleTypes: [workoutType, batch.sampleType], workoutType: workoutType)
        precondition(migration.workoutMetricImportVersion == 2 && migration.needsWorkoutBackfill == true)
        precondition(migration.pending?.batchId == batch.batchId && migration.checkpoints[workoutType]?.anchor == firstAnchor)
        try migration.acknowledge(accepted, at: acknowledgedAt)
        precondition(migration.checkpoints[workoutType] == nil && migration.checkpoints[batch.sampleType]?.anchor == nextAnchor)
        precondition(migration.historyImportComplete == false && migration.needsWorkoutBackfill == false)
        migration.checkpoints[workoutType] = HealthSyncCheckpoint(anchor: nextAnchor)
        migration.scheduleWorkoutMetricBackfill(version: 2, sampleTypes: [workoutType, batch.sampleType], workoutType: workoutType)
        precondition(migration.checkpoints[workoutType]?.anchor == nextAnchor, "A reader upgrade runs once")
        migration.scheduleWorkoutMetricBackfill(version: 2, sampleTypes: [workoutType, batch.sampleType], workoutType: workoutType, force: true)
        precondition(migration.checkpoints[workoutType] == nil, "Manual repair can retry after permission changes")

        // Recent workout delivery is independent of an unfinished historical scan.
        var priority = HealthSyncConnection(accountId: "account-a", generation: UUID().uuidString, consentId: UUID().uuidString, historyStart: Date(timeIntervalSince1970: 0), enabled: true)
        priority.scan = HealthSyncScan(types: [workoutType, "sleep"])
        priority.checkpoints[workoutType] = HealthSyncCheckpoint(anchor: firstAnchor)
        let now = Date(timeIntervalSince1970: 2_000_000)
        priority.prepareRecentWorkouts(at: now)
        precondition(priority.recentWorkoutStart == now.addingTimeInterval(-7 * 86400))
        priority.prepareRecentWorkouts(at: now.addingTimeInterval(86400))
        precondition(priority.recentWorkoutStart == now.addingTimeInterval(-7 * 86400), "Reusing an anchor requires a fixed predicate")
        let recentKey = HealthSyncConnection.recentWorkoutKey
        let recent = HealthSyncBatch(batchId: UUID().uuidString, sequence: 1, sampleType: recentKey, nextAnchor: nextAnchor, rawCount: 20, skippedCount: 0, records: [measuredRun], deletedIds: [], pageLimit: 20)
        precondition(!recent.exhausted && batch.exhausted)
        priority.pending = recent
        priority = try JSONDecoder().decode(HealthSyncConnection.self, from: JSONEncoder().encode(priority))
        precondition(priority.pending?.pageLimit == 20 && priority.checkpoints[recentKey] == nil)
        try priority.acknowledge(HealthSyncAcknowledgement(accepted: true, batchId: recent.batchId, sequence: 1), at: now)
        precondition(priority.checkpoints[recentKey]?.anchor == nextAnchor)
        precondition(priority.checkpoints[workoutType]?.anchor == firstAnchor)
        precondition(priority.scan?.isComplete == false && priority.scan?.nextType() == workoutType)
        precondition(priority.nextSequence == 2)
        // Reset both workout anchors only on an explicit/authorized re-import.
        priority.workoutMetricsEnabled = true
        priority.scheduleWorkoutMetricBackfill(version: 2, sampleTypes: [workoutType, "sleep"], workoutType: workoutType, force: true)
        precondition(priority.checkpoints[recentKey] == nil && priority.checkpoints[workoutType] == nil)
        let laterStart = now.addingTimeInterval(-3600)
        var limited = HealthSyncConnection(accountId: "account-a", generation: UUID().uuidString, consentId: UUID().uuidString, historyStart: laterStart, enabled: true)
        limited.prepareRecentWorkouts(at: now)
        precondition(limited.recentWorkoutStart == laterStart, "The priority lane cannot expand consented history")
        // Small historic workout pages must not be marked exhausted prematurely.
        let fullPage = HealthSyncBatch(batchId: UUID().uuidString, sequence: 1, sampleType: workoutType, nextAnchor: firstAnchor, rawCount: 20, skippedCount: 0, records: [], deletedIds: [], pageLimit: 20)
        limited.scan = HealthSyncScan(types: [workoutType])
        limited.pending = fullPage
        try limited.acknowledge(HealthSyncAcknowledgement(accepted: true, batchId: fullPage.batchId, sequence: 1), at: now)
        precondition(limited.scan?.isComplete == false)

        // Existing summary consent never implies native raw-data consent.
        precondition(legacy.connection?.detailSettings == nil)
        var details = legacy.connection!
        let first = UUID().uuidString.lowercased(), suppressed = UUID().uuidString.lowercased()
        let settings = NativeDetailSettings(epoch: UUID().uuidString.lowercased(), consentId: UUID().uuidString.lowercased(), includeRoute: false, historyDays: 28, suppressedIds: [suppressed])
        details.configureDetails(settings)
        let savedDetails = try JSONDecoder().decode(HealthSyncConnection.self, from: JSONEncoder().encode(details))
        precondition(savedDetails.detailSettings == settings && savedDetails.pending?.batchId == batch.batchId)
        precondition(details.nextDetail([suppressed,first], at: acknowledgedAt) == first)
        details.noteDetailAttempt(first, at: acknowledgedAt, uploaded: false)
        precondition(details.nextDetail([first], at: acknowledgedAt.addingTimeInterval(3600)) == nil)
        precondition(details.nextDetail([first], at: acknowledgedAt.addingTimeInterval(21600)) == first)
        details.noteDetailAttempt(first, at: acknowledgedAt, uploaded: true)
        precondition(details.detailUploadedWorkouts == 1 && details.detailLastSyncedAt == acknowledgedAt)
        details.stop()
        precondition(details.detailSettings == nil && details.nextDetail([first], at: acknowledgedAt) == nil)
        var budget = HealthSyncBudget()
        let clock = Date(timeIntervalSince1970: 0)
        precondition(!budget.shouldCancel(isForeground: true, at: clock))
        precondition(!budget.shouldCancel(isForeground: true, at: clock.addingTimeInterval(3600)))
        precondition(!budget.shouldCancel(isForeground: false, at: clock.addingTimeInterval(3601)))
        precondition(!budget.shouldCancel(isForeground: false, at: clock.addingTimeInterval(3620)))
        precondition(budget.shouldCancel(isForeground: false, at: clock.addingTimeInterval(3621)))
        precondition(!budget.shouldCancel(isForeground: true, at: clock.addingTimeInterval(3622)))
        precondition(!budget.shouldCancel(isForeground: false, at: clock.addingTimeInterval(3700)))

        print("Health sync journal checks passed: durable replay, strict acknowledgement, account clearing and revocation.")
    }
}
