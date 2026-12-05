import Foundation
import HealthKit

final class HealthReader {
    private let store = HKHealthStore()
    static var sampleTypes: [HKSampleType] {
        [HKObjectType.workoutType(), HKObjectType.categoryType(forIdentifier: .sleepAnalysis)!, HKObjectType.quantityType(forIdentifier: .restingHeartRate)!, HKObjectType.quantityType(forIdentifier: .heartRateVariabilitySDNN)!]
    }
    static var workoutQuantityTypes: [HKQuantityType] {
        [.heartRate, .runningPower, .cyclingPower, .distanceWalkingRunning,
         .distanceCycling, .distanceSwimming, .swimmingStrokeCount].compactMap { HKObjectType.quantityType(forIdentifier: $0) }
    }
    func authorize(completion: @escaping (Error?) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { completion(CompanionError.message("HealthKit is unavailable on this device.")); return }
        // The success flag means the request finished; it does not reveal read grants.
        store.requestAuthorization(toShare: [], read: Set(Self.sampleTypes + Self.workoutQuantityTypes)) { success, error in
            completion(error ?? (success ? nil : CompanionError.message("The Health permission request did not complete. Review access in Apple Health.")))
        }
    }
    func read(completion: @escaping ([String:Any]?, Error?) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { completion(nil, CompanionError.message("HealthKit is unavailable on this device.")); return }
        let end = Date(), start = Calendar.current.date(byAdding: .day, value: -365, to: Date())!
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let group = DispatchGroup(), lock = NSLock()
        var samples: [[String:Any]] = [], firstError: Error?, warnings: [String] = []
        for sampleType in Self.sampleTypes {
            group.enter()
            let query = HKSampleQuery(sampleType: sampleType, predicate: predicate, limit: 50000, sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]) { _, results, error in
                lock.lock(); defer { lock.unlock(); group.leave() }
                if let error { firstError = firstError ?? error; return }
                if results?.count == 50000 { warnings.append("The latest 50,000 samples per type were read; older samples may be omitted.") }
                for sample in results ?? [] {
                    if let record = Self.record(for: sample, includeWorkoutMetrics: true) { samples.append(record.dictionary) }
                }
            }
            store.execute(query)
        }
        group.notify(queue: .main) {
            if let firstError { completion(nil, firstError) }
            else { completion(["samples":samples,"queriedAt":ISO8601DateFormatter().string(from: Date()),"warnings":warnings],nil) }
        }
    }

    static func record(for sample: HKSample, includeWorkoutMetrics: Bool = false) -> HealthSyncRecord? {
        let interval = sample.endDate.timeIntervalSince(sample.startDate)
        guard sample.startDate.timeIntervalSince1970 >= 0, interval >= 0, interval <= 7 * 86400,
              sample.endDate <= Date().addingTimeInterval(86400) else { return nil }
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.calendar = Calendar(identifier: .gregorian)
        day.timeZone = .current
        day.dateFormat = "yyyy-MM-dd"
        let iso = ISO8601DateFormatter()
        func sourceText(_ value: String, maximumUTF16Length: Int, fallback: String) -> String {
            var sanitized = String.UnicodeScalarView()
            var length = 0
            for scalar in value.unicodeScalars where !CharacterSet.controlCharacters.contains(scalar) {
                let count = scalar.value > 0xFFFF ? 2 : 1
                guard length + count <= maximumUTF16Length else { break }
                sanitized.append(scalar)
                length += count
            }
            let cleaned = String(sanitized).trimmingCharacters(in: .whitespacesAndNewlines)
            return cleaned.isEmpty ? fallback : cleaned
        }
        var record = HealthSyncRecord(id: sample.uuid.uuidString.lowercased(), type: "", sourceName: sourceText(sample.sourceRevision.source.name, maximumUTF16Length: 150, fallback: "Unknown Health source"), sourceBundle: sourceText(sample.sourceRevision.source.bundleIdentifier, maximumUTF16Length: 140, fallback: "unknown"), start: iso.string(from: sample.startDate), end: iso.string(from: sample.endDate), day: day.string(from: sample.startDate))
        if let workout = sample as? HKWorkout {
            let sports: [HKWorkoutActivityType: String] = [.running: "run", .cycling: "bike", .swimming: "swim"]
            guard let sport = sports[workout.workoutActivityType], workout.duration.isFinite,
                  workout.duration >= 0.06, workout.duration <= 7 * 86400,
                  workout.duration <= interval + 60 else { return nil }
            record.type = "workout"
            record.sport = sport
            record.durationMin = workout.duration / 60
            if let distance = workout.totalDistance {
                let value = distance.doubleValue(for: .meterUnit(with: .kilo))
                if value.isFinite, value > 0, value <= 10000 { record.distanceKm = value }
            }
            if includeWorkoutMetrics {
                func statistic(_ identifier: HKQuantityTypeIdentifier, unit: HKUnit, sum: Bool = false) -> Double? {
                    guard let type = HKObjectType.quantityType(forIdentifier: identifier),
                          let stats = workout.statistics(for: type),
                          let quantity = sum ? stats.sumQuantity() : stats.averageQuantity() else { return nil }
                    let value = quantity.doubleValue(for: unit)
                    return value.isFinite ? value : nil
                }
                if let value = statistic(.heartRate, unit: .count().unitDivided(by: .minute())), (20...250).contains(value) { record.avgHeartRate = value }
                if sport != "swim" {
                    if let value = statistic(sport == "bike" ? .cyclingPower : .runningPower, unit: .watt()), value > 0, value <= 3000 { record.avgPowerWatts = value }
                    if let elevation = workout.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity {
                        let value = elevation.doubleValue(for: .meter())
                        if value.isFinite, (0...100000).contains(value) { record.elevationM = value }
                    }
                } else {
                    if let value = statistic(.swimmingStrokeCount, unit: .count(), sum: true), value >= 1, value <= 1000000, value.rounded() == value { record.swimStrokeCount = Int(value) }
                    if let length = workout.metadata?[HKMetadataKeyLapLength] as? HKQuantity {
                        let value = length.doubleValue(for: .meter())
                        if value.isFinite, value > 0, value <= 1000 { record.poolLengthM = value }
                    }
                }
                if record.distanceKm == nil {
                    let identifier: HKQuantityTypeIdentifier = sport == "swim" ? .distanceSwimming : sport == "bike" ? .distanceCycling : .distanceWalkingRunning
                    if let value = statistic(identifier, unit: .meterUnit(with: .kilo), sum: true), value > 0, value <= 10000 { record.distanceKm = value }
                }
            }
        } else if let sleep = sample as? HKCategorySample {
            guard [1, 3, 4, 5].contains(sleep.value), interval > 0, interval <= 86400 else { return nil }
            record.type = "sleep"
            record.day = day.string(from: sample.endDate)
        } else if let quantity = sample as? HKQuantitySample {
            let resting = quantity.quantityType.identifier == HKQuantityTypeIdentifier.restingHeartRate.rawValue
            guard resting || quantity.quantityType.identifier == HKQuantityTypeIdentifier.heartRateVariabilitySDNN.rawValue else { return nil }
            let value = quantity.quantity.doubleValue(for: resting ? HKUnit.count().unitDivided(by: .minute()) : .secondUnit(with: .milli))
            guard value.isFinite, resting ? (20...250).contains(value) : (0.001...500).contains(value) else { return nil }
            record.type = resting ? "restingHeartRate" : "hrv"
            record.value = value
        } else { return nil }
        return record
    }
}
