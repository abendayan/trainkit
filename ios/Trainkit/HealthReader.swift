import Foundation
import HealthKit

final class HealthReader {
    private let store = HKHealthStore()
    static var sampleTypes: [HKSampleType] {
        [HKObjectType.workoutType(), HKObjectType.categoryType(forIdentifier: .sleepAnalysis)!, HKObjectType.quantityType(forIdentifier: .restingHeartRate)!, HKObjectType.quantityType(forIdentifier: .heartRateVariabilitySDNN)!]
    }
    static var workoutQuantityTypes: [HKQuantityType] {
        [.heartRate, .runningPower, .cyclingPower, .distanceWalkingRunning,
         .distanceCycling, .distanceSwimming, .swimmingStrokeCount, .activeEnergyBurned,
         .basalEnergyBurned, .stepCount, .cyclingCadence, .runningSpeed, .cyclingSpeed,
         .runningStrideLength, .runningGroundContactTime, .runningVerticalOscillation]
            .compactMap { HKObjectType.quantityType(forIdentifier: $0) }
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
        let group = DispatchGroup(), accumulator = ReadAccumulator()
        for sampleType in Self.sampleTypes {
            group.enter()
            let query = HKSampleQuery(sampleType: sampleType, predicate: predicate, limit: 50000, sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]) { _, results, error in
                Task {
                    var records: [[String: Any]] = []
                    var readError = error
                    if readError == nil {
                        do {
                            for sample in results ?? [] {
                                if let record = try await Self.enrichedRecord(for: sample, store: self.store, includeWorkoutMetrics: true) { records.append(record.dictionary) }
                            }
                        } catch { readError = error }
                    }
                    accumulator.append(records, error: readError, truncated: results?.count == 50000)
                    group.leave()
                }
            }
            store.execute(query)
        }
        group.notify(queue: .main) {
            let result = accumulator.result()
            completion(result.payload, result.error)
        }
    }

    /// All mutable state is protected by the same lock, including the final read.
    private final class ReadAccumulator: @unchecked Sendable {
        private let lock = NSLock()
        private var samples: [[String: Any]] = []
        private var firstError: Error?
        private var warnings: [String] = []
        func append(_ records: [[String: Any]], error: Error?, truncated: Bool) {
            lock.withLock {
                if let error { firstError = firstError ?? error }
                if truncated { warnings.append("The latest 50,000 samples per type were read; older samples may be omitted.") }
                samples.append(contentsOf: records)
            }
        }
        func result() -> (payload: [String: Any]?, error: Error?) {
            lock.withLock {
                if let firstError { return (nil, firstError) }
                return (["samples": samples, "queriedAt": ISO8601DateFormatter().string(from: Date()), "warnings": warnings], nil)
            }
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
                for specification in metricSpecifications(sport: sport) {
                    if let type = HKObjectType.quantityType(forIdentifier: specification.identifier),
                       let statistics = workout.statistics(for: type) {
                        apply(statistics, specification: specification, to: &record)
                    }
                }
                if record.activeEnergyKcal == nil, let energy = workout.totalEnergyBurned {
                    let value = energy.doubleValue(for: .kilocalorie())
                    if value.isFinite, (0...100000).contains(value) { record.activeEnergyKcal = value }
                }
                for (key, field) in [(HKMetadataKeyElevationAscended, \HealthSyncRecord.elevationM), (HKMetadataKeyElevationDescended, \HealthSyncRecord.elevationDescentM)] where sport != "swim" {
                    if let quantity = workout.metadata?[key] as? HKQuantity {
                        let value = quantity.doubleValue(for: .meter())
                        if value.isFinite, (0...100000).contains(value) { record[keyPath: field] = value }
                    }
                }
                if sport == "swim", let length = workout.metadata?[HKMetadataKeyLapLength] as? HKQuantity {
                    let value = length.doubleValue(for: .meter())
                    if value.isFinite, value > 0, value <= 1000 { record.poolLengthM = value }
                }
                deriveCadence(&record)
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

    private enum Statistic { case average, minimum, maximum, sum }
    private struct MetricField {
        let key: WritableKeyPath<HealthSyncRecord, Double?>
        let statistic: Statistic
        let range: ClosedRange<Double>
    }
    private struct MetricSpecification {
        let identifier: HKQuantityTypeIdentifier
        let unit: HKUnit
        let fields: [MetricField]
        var cumulative = false
    }
    private static func metricSpecifications(sport: String) -> [MetricSpecification] {
        func field(_ key: WritableKeyPath<HealthSyncRecord, Double?>, _ statistic: Statistic = .average, _ low: Double = Double.leastNonzeroMagnitude, _ high: Double) -> MetricField {
            MetricField(key: key, statistic: statistic, range: low...high)
        }
        let bpm = HKUnit.count().unitDivided(by: .minute())
        var specs = [
            MetricSpecification(identifier: .heartRate, unit: bpm, fields: [field(\.avgHeartRate, .average, 20, 250), field(\.minHeartRate, .minimum, 20, 250), field(\.maxHeartRate, .maximum, 20, 250)]),
            MetricSpecification(identifier: .activeEnergyBurned, unit: .kilocalorie(), fields: [field(\.activeEnergyKcal, .sum, 0, 100000)], cumulative: true),
            MetricSpecification(identifier: .basalEnergyBurned, unit: .kilocalorie(), fields: [field(\.basalEnergyKcal, .sum, 0, 100000)], cumulative: true),
            MetricSpecification(identifier: sport == "swim" ? .distanceSwimming : sport == "bike" ? .distanceCycling : .distanceWalkingRunning, unit: .meterUnit(with: .kilo), fields: [field(\.distanceKm, .sum, Double.leastNonzeroMagnitude, 10000)], cumulative: true)
        ]
        if sport != "swim" {
            specs.append(MetricSpecification(identifier: sport == "bike" ? .cyclingPower : .runningPower, unit: .watt(), fields: [field(\.avgPowerWatts, .average, Double.leastNonzeroMagnitude, 3000), field(\.maxPowerWatts, .maximum, Double.leastNonzeroMagnitude, 5000)]))
            specs.append(MetricSpecification(identifier: sport == "bike" ? .cyclingSpeed : .runningSpeed, unit: HKUnit.meterUnit(with: .kilo).unitDivided(by: .hour()), fields: [field(\.avgSpeedKmh, .average, Double.leastNonzeroMagnitude, 200), field(\.maxSpeedKmh, .maximum, Double.leastNonzeroMagnitude, 200)]))
        }
        if sport == "run" {
            specs += [
                MetricSpecification(identifier: .stepCount, unit: .count(), fields: [field(\.stepCount, .sum, 1, 1000000)], cumulative: true),
                MetricSpecification(identifier: .runningStrideLength, unit: .meter(), fields: [field(\.runningStrideLengthM, .average, Double.leastNonzeroMagnitude, 10)]),
                MetricSpecification(identifier: .runningGroundContactTime, unit: .secondUnit(with: .milli), fields: [field(\.runningGroundContactTimeMs, .average, Double.leastNonzeroMagnitude, 2000)]),
                MetricSpecification(identifier: .runningVerticalOscillation, unit: .meterUnit(with: .centi), fields: [field(\.runningVerticalOscillationCm, .average, Double.leastNonzeroMagnitude, 100)])
            ]
        } else if sport == "bike" {
            specs.append(MetricSpecification(identifier: .cyclingCadence, unit: bpm, fields: [field(\.avgCadence, .average, Double.leastNonzeroMagnitude, 400)]))
        } else {
            specs.append(MetricSpecification(identifier: .swimmingStrokeCount, unit: .count(), fields: [], cumulative: true))
        }
        return specs
    }
    private static func apply(_ statistics: HKStatistics, specification: MetricSpecification, source: HKSource? = nil, to record: inout HealthSyncRecord) {
        if specification.identifier == .swimmingStrokeCount {
            if let value = (source == nil ? statistics.sumQuantity() : statistics.sumQuantity(for: source!))?.doubleValue(for: .count()), value.isFinite, (1...1000000).contains(value), value.rounded() == value { record.swimStrokeCount = Int(value) }
            return
        }
        for field in specification.fields where record[keyPath: field.key] == nil {
            let quantity: HKQuantity?
            switch field.statistic {
            case .average: quantity = source.map { statistics.averageQuantity(for: $0) } ?? statistics.averageQuantity()
            case .minimum: quantity = source.map { statistics.minimumQuantity(for: $0) } ?? statistics.minimumQuantity()
            case .maximum: quantity = source.map { statistics.maximumQuantity(for: $0) } ?? statistics.maximumQuantity()
            case .sum: quantity = source.map { statistics.sumQuantity(for: $0) } ?? statistics.sumQuantity()
            }
            if let value = quantity?.doubleValue(for: specification.unit), value.isFinite, field.range.contains(value) { record[keyPath: field.key] = value }
        }
    }
    private static func deriveCadence(_ record: inout HealthSyncRecord) {
        if record.sport == "run", record.avgCadence == nil, let steps = record.stepCount, let minutes = record.durationMin, minutes > 0 {
            let cadence = steps / minutes
            if cadence > 0, cadence <= 400 { record.avgCadence = cadence }
        }
    }

    // An empty associated query is common with imports that saved quantity samples
    // independently. Only recover from an isolated source/window or exact device.
    // Never infer distance from loose samples: the cloud treats known distance as
    // immutable. Keep cached/associated metric groups intact.
    private static func needsWindowFallback(_ specification: MetricSpecification, record: HealthSyncRecord) -> Bool {
        if [.distanceWalkingRunning, .distanceCycling, .distanceSwimming].contains(specification.identifier) { return false }
        if specification.identifier == .swimmingStrokeCount { return record.swimStrokeCount == nil }
        return !specification.fields.isEmpty && specification.fields.allSatisfy { record[keyPath: $0.key] == nil }
    }

    private static func isolatedWorkout(_ workout: HKWorkout, store: HKHealthStore, identity: NSPredicate) async throws -> Bool {
        let overlap = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: [])
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [overlap, identity])
        let descriptor = HKSampleQueryDescriptor(predicates: [.workout(predicate)], sortDescriptors: [], limit: 2)
        do {
            let candidates = try await descriptor.result(for: store)
            return candidates.count == 1 && candidates.first?.uuid == workout.uuid
        } catch let error as HKError where error.code == .errorAuthorizationDenied || error.code == .errorNoData {
            return false
        }
    }

    private static func enrichWindow(_ record: inout HealthSyncRecord, workout: HKWorkout, store: HKHealthStore, specifications: [MetricSpecification], identity: NSPredicate, discreteOnly: Bool) async throws {
        let window = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: [.strictStartDate, .strictEndDate])
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [window, identity])
        for specification in specifications {
            try Task.checkCancellation()
            guard needsWindowFallback(specification, record: record),
                  !discreteOnly || !specification.cumulative,
                  let type = HKObjectType.quantityType(forIdentifier: specification.identifier) else { continue }
            let options: HKStatisticsOptions = specification.cumulative ? [.cumulativeSum, .separateBySource] : [.discreteAverage, .discreteMin, .discreteMax, .separateBySource]
            do {
                let sample = HKSamplePredicate.quantitySample(type: type, predicate: predicate)
                if let statistics = try await HKStatisticsQueryDescriptor(predicate: sample, options: options).result(for: store),
                   let sources = statistics.sources, sources.count == 1, let source = sources.first {
                    apply(statistics, specification: specification, source: source, to: &record)
                }
            } catch let error as HKError where error.code == .errorAuthorizationDenied || error.code == .errorNoData {
                continue
            }
        }
    }

    /// Prefer workout statistics, then associated samples. Fall back to strictly
    /// contained, single-source data only when the source/device identifies an
    /// isolated workout; ambiguous or unshared readings remain missing.
    static func enrichedRecord(for sample: HKSample, store: HKHealthStore, includeWorkoutMetrics: Bool) async throws -> HealthSyncRecord? {
        guard var record = record(for: sample, includeWorkoutMetrics: includeWorkoutMetrics) else { return nil }
        guard includeWorkoutMetrics, let workout = sample as? HKWorkout, let sport = record.sport else { return record }
        let specifications = metricSpecifications(sport: sport)
        for specification in specifications {
            try Task.checkCancellation()
            let missing = specification.identifier == .swimmingStrokeCount ? record.swimStrokeCount == nil : specification.fields.contains { record[keyPath: $0.key] == nil }
            guard missing, let type = HKObjectType.quantityType(forIdentifier: specification.identifier) else { continue }
            let predicate = HKSamplePredicate.quantitySample(type: type, predicate: HKQuery.predicateForObjects(from: workout))
            let options: HKStatisticsOptions = specification.cumulative ? .cumulativeSum : [.discreteAverage, .discreteMin, .discreteMax]
            do {
                if let statistics = try await HKStatisticsQueryDescriptor(predicate: predicate, options: options).result(for: store) {
                    apply(statistics, specification: specification, to: &record)
                }
            } catch let error as HKError where error.code == .errorAuthorizationDenied || error.code == .errorNoData {
                // HealthKit deliberately does not reveal whether read access was denied.
                continue
            }
        }
        if specifications.contains(where: { needsWindowFallback($0, record: record) }) {
            let source = HKQuery.predicateForObjects(from: workout.sourceRevision.source)
            if try await isolatedWorkout(workout, store: store, identity: source) {
                try await enrichWindow(&record, workout: workout, store: store, specifications: specifications, identity: source, discreteOnly: false)
            }
            // An exact local device ID (not merely model/name) can recover watch
            // HR/form/power samples saved by another app. Never sum background
            // energy or steps across apps, and reject overlapping device workouts.
            if specifications.contains(where: { !$0.cumulative && needsWindowFallback($0, record: record) }),
               let identifier = workout.device?.localIdentifier, !identifier.isEmpty {
                let device = HKDevice(name: nil, manufacturer: nil, model: nil, hardwareVersion: nil, firmwareVersion: nil, softwareVersion: nil, localIdentifier: identifier, udiDeviceIdentifier: nil)
                let identity = HKQuery.predicateForObjects(from: Set([device]))
                if try await isolatedWorkout(workout, store: store, identity: identity) {
                    try await enrichWindow(&record, workout: workout, store: store, specifications: specifications, identity: identity, discreteOnly: true)
                }
            }
        }
        deriveCadence(&record)
        return record
    }

}
