import Foundation

/// Run without an iPhone or account:
/// swiftc ios/Trainkit/HealthSyncJournal.swift ios/Tests/HealthSyncJournalChecks.swift -o /tmp/trainkit-health-journal-checks
/// /tmp/trainkit-health-journal-checks
@main
enum HealthSyncJournalChecks {
    static func main() throws {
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
        print("Health sync journal checks passed: durable replay, strict acknowledgement, account clearing and revocation.")
    }
}
