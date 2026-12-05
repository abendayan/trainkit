import Foundation

/// Only the four explicitly requested, read-only HealthKit types leave the device.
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
}

struct HealthSyncAcknowledgement: Decodable {
    let accepted: Bool
    let batchId: String
    let sequence: Int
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

    /// The checkpoint moves only after a matching server acknowledgement. A crash before
    /// this atomic journal write resends the same batch ID/sequence, which is idempotent.
    mutating func acknowledge(_ acknowledgement: HealthSyncAcknowledgement, at date: Date) throws {
        guard enabled, let batch = pending,
              acknowledgement.accepted,
              acknowledgement.batchId == batch.batchId,
              acknowledgement.sequence == batch.sequence,
              batch.sequence == nextSequence else { throw HealthSyncJournalError.invalidAcknowledgement }
        checkpoints[batch.sampleType] = HealthSyncCheckpoint(anchor: batch.nextAnchor)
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
    }
}

struct HealthSyncJournal: Codable {
    var deviceId = UUID().uuidString.lowercased()
    var connection: HealthSyncConnection?
}

enum HealthSyncJournalError: Error {
    case invalidAcknowledgement
}
