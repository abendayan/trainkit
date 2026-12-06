import Foundation
import HealthKit
import CoreLocation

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


// Explicit local raw import; the automatic aggregate uploader never calls this.
extension HealthReader {
    private struct TrackSpec {
        let identifier: HKQuantityTypeIdentifier
        let key: String
        let unit: HKUnit
        let range: ClosedRange<Double>
        var cumulative = false
    }
    private static var rawPointLimit: Int { 60_000 }

    private static func trackSpecifications(sport: String) -> [TrackSpec] {
        let bpm = HKUnit.count().unitDivided(by: .minute())
        let speed = HKUnit.meter().unitDivided(by: .second())
        var specs = [
            TrackSpec(identifier: .heartRate, key: "heartRate", unit: bpm, range: 0...1000),
            TrackSpec(identifier: sport == "run" ? .distanceWalkingRunning : sport == "bike" ? .distanceCycling : .distanceSwimming,
                      key: "distanceDeltaM", unit: .meter(), range: 0...10_000_000, cumulative: true),
            TrackSpec(identifier: .activeEnergyBurned, key: "energyDeltaKcal", unit: .kilocalorie(), range: 0...100000, cumulative: true)
        ]
        if sport != "swim" {
            specs += [
                TrackSpec(identifier: sport == "run" ? .runningPower : .cyclingPower, key: "watts", unit: .watt(), range: 0...10000),
                TrackSpec(identifier: sport == "run" ? .runningSpeed : .cyclingSpeed, key: "speedMps", unit: speed, range: 0...300)
            ]
        }
        if sport == "run" {
            specs += [
                TrackSpec(identifier: .stepCount, key: "stepCount", unit: .count(), range: 0...1000000, cumulative: true),
                TrackSpec(identifier: .runningStrideLength, key: "strideLengthM", unit: .meter(), range: 0...10),
                TrackSpec(identifier: .runningGroundContactTime, key: "groundContactTimeMs", unit: .secondUnit(with: .milli), range: 0...2000),
                TrackSpec(identifier: .runningVerticalOscillation, key: "verticalOscillationCm", unit: .meterUnit(with: .centi), range: 0...100)
            ]
        } else if sport == "bike" {
            specs.append(TrackSpec(identifier: .cyclingCadence, key: "cadence", unit: bpm, range: 0...1000))
        } else {
            specs.append(TrackSpec(identifier: .swimmingStrokeCount, key: "swimStrokeCount", unit: .count(), range: 0...1000000, cumulative: true))
        }
        return specs
    }
    private static func milliseconds(_ date: Date) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }
    private struct RawSeries {
        var points: [[String: Any]] = []
        var source: String?
        var ambiguous = false
    }

    /// Expand condensed quantity samples to their original time intervals.
    @MainActor
    private func rawSeries(spec: TrackSpec, predicate: NSPredicate, workout: HKWorkout,
                           verify: () throws -> Void) async throws -> RawSeries {
        guard let type = HKObjectType.quantityType(forIdentifier: spec.identifier) else { return RawSeries() }
        let descriptor = HKQuantitySeriesSampleQueryDescriptor(
            predicate: .quantitySample(type: type, predicate: predicate),
            options: [.includeSample, .orderByQuantitySampleStartDate])
        var result = RawSeries()
        do {
            for try await entry in descriptor.results(for: store) {
                try Task.checkCancellation()
                try verify()
                guard entry.dateInterval.start >= workout.startDate, entry.dateInterval.end <= workout.endDate,
                      let owner = entry.sample else { continue }
                // A single quantity covering practically the entire workout is
                // an aggregate, not an interval series. Keep it in the summary only.
                if owner.count <= 1, entry.dateInterval.duration >= max(1, workout.endDate.timeIntervalSince(workout.startDate) * 0.9) { continue }
                let source = owner.sourceRevision.source.bundleIdentifier
                guard !source.isEmpty, source.utf8.count <= 140 else { continue }
                if let previous = result.source, previous != source { return RawSeries(ambiguous: true) }
                let value = entry.quantity.doubleValue(for: spec.unit)
                guard value.isFinite, spec.range.contains(value) else { continue }
                result.source = source
                guard result.points.count < Self.rawPointLimit else {
                    throw CompanionError.message("This workout contains more raw samples than Trainkit can store locally. No partial track was saved.")
                }
                result.points.append([
                    "timeMs": Self.milliseconds(entry.dateInterval.start),
                    "sampleEndMs": Self.milliseconds(entry.dateInterval.end),
                    spec.key: value
                ])
            }
        } catch let error as HKError where error.code == .errorAuthorizationDenied || error.code == .errorNoData {
            return RawSeries()
        }
        return result
    }

    /// Preserve HealthKit's recorded time intervals. Modern laps/segments
    /// are ranges; older lap endpoints and point markers are kept verbatim.
    /// Workout activities have their own source statistics, not workout totals.
    private static func recordedEvents(_ workout: HKWorkout, sport: String) throws -> [[String: Any]] {
        var result: [[String: Any]] = []
        for event in workout.workoutEvents ?? [] {
            let interval = event.dateInterval
            guard interval.start >= workout.startDate, interval.end <= workout.endDate else { continue }
            let kind: String
            switch event.type {
            case .lap: kind = "lap"
            case .segment: kind = "segment"
            case .marker: kind = "marker"
            case .pause: kind = "pause"
            case .resume: kind = "resume"
            case .motionPaused: kind = "motion-paused"
            case .motionResumed: kind = "motion-resumed"
            case .pauseOrResumeRequest: kind = "pause-resume-request"
            @unknown default: continue
            }
            var item: [String: Any] = ["kind": kind, "startMs": milliseconds(interval.start), "endMs": milliseconds(interval.end)]
            if kind == "lap", let length = event.metadata?[HKMetadataKeyLapLength] as? HKQuantity {
                let metres = length.doubleValue(for: .meter())
                if metres.isFinite, (0...10_000_000).contains(metres) { item["distanceM"] = metres }
            }
            result.append(item)
        }
        let activities = workout.workoutActivities
        for activity in activities {
            guard let end = activity.endDate, activity.startDate >= workout.startDate, end <= workout.endDate, end > activity.startDate,
                  activity.workoutConfiguration.activityType == workout.workoutActivityType,
                  activities.count > 1 || activity.startDate > workout.startDate || end < workout.endDate else { continue }
            var item: [String: Any] = ["kind": "activity", "startMs": milliseconds(activity.startDate), "endMs": milliseconds(end)]
            let duration = activity.duration
            if duration.isFinite, duration > 0, duration <= end.timeIntervalSince(activity.startDate) + 1 { item["durationSec"] = duration }
            let distanceID: HKQuantityTypeIdentifier = sport == "run" ? .distanceWalkingRunning : sport == "bike" ? .distanceCycling : .distanceSwimming
            if let type = HKObjectType.quantityType(forIdentifier: distanceID), let quantity = activity.statistics(for: type)?.sumQuantity() {
                let value = quantity.doubleValue(for: .meter())
                if value.isFinite, (0...10_000_000).contains(value) { item["distanceM"] = value }
            }
            if let type = HKObjectType.quantityType(forIdentifier: .heartRate), let quantity = activity.statistics(for: type)?.averageQuantity() {
                let value = quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
                if value.isFinite, (20...250).contains(value) { item["avgHeartRate"] = value }
            }
            if sport != "swim", let type = HKObjectType.quantityType(forIdentifier: sport == "run" ? .runningPower : .cyclingPower), let quantity = activity.statistics(for: type)?.averageQuantity() {
                let value = quantity.doubleValue(for: .watt())
                if value.isFinite, (0...5000).contains(value) { item["avgPowerWatts"] = value }
            }
            result.append(item)
        }
        guard result.count <= 4000 else { throw CompanionError.message("This workout has too many recorded events to import without loss.") }
        return result.sorted {
            let a = $0["startMs"] as! Int64, b = $1["startMs"] as! Int64
            if a != b { return a < b }
            return ($0["endMs"] as! Int64) < ($1["endMs"] as! Int64)
        }
    }

    @MainActor
    func authorizeWorkoutDetails(includeRoute: Bool, verify: () throws -> Void) async throws {
        try verify()
        guard HKHealthStore.isHealthDataAvailable() else { throw CompanionError.message("Apple Health is not available on this device.") }
        var types = Set<HKObjectType>(Self.workoutQuantityTypes.map { $0 as HKObjectType })
        types.insert(HKObjectType.workoutType())
        if includeRoute { types.insert(HKSeriesType.workoutRoute()) }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            store.requestAuthorization(toShare: [], read: types) { success, error in
                if let error { continuation.resume(throwing: error) }
                else if success { continuation.resume() }
                else { continuation.resume(throwing: CompanionError.message("The Health read request did not complete.")) }
            }
        }
        try verify()
    }

    @MainActor
    func readWorkoutTrack(id: UUID, includeRoute: Bool, requestAccess: Bool = true, verify: () throws -> Void) async throws -> [String: Any] {
        try verify()
        guard HKHealthStore.isHealthDataAvailable() else { throw CompanionError.message("Apple Health is not available on this device.") }
        if requestAccess { try await authorizeWorkoutDetails(includeRoute: includeRoute, verify: verify) }
        try verify()
        let descriptor = HKSampleQueryDescriptor(predicates: [.workout(HKQuery.predicateForObject(with: id))], sortDescriptors: [], limit: 2)
        let matches = try await descriptor.result(for: store)
        try verify()
        guard matches.count == 1, let workout = matches.first, workout.uuid == id,
              let summary = Self.record(for: workout), let sport = summary.sport else {
            throw CompanionError.message("This workout is not readable in Apple Health on this iPhone. Check the workout and Health permissions.")
        }
        let associated = HKQuery.predicateForObjects(from: workout)
        let window = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate, options: [.strictStartDate, .strictEndDate])
        let source = HKQuery.predicateForObjects(from: workout.sourceRevision.source)
        let sourceIsolated = try await Self.isolatedWorkout(workout, store: store, identity: source)
        try verify()
        var deviceIdentity: NSPredicate?
        if let identifier = workout.device?.localIdentifier, !identifier.isEmpty {
            let device = HKDevice(name: nil, manufacturer: nil, model: nil, hardwareVersion: nil, firmwareVersion: nil, softwareVersion: nil, localIdentifier: identifier, udiDeviceIdentifier: nil)
            let identity = HKQuery.predicateForObjects(from: Set([device]))
            if try await Self.isolatedWorkout(workout, store: store, identity: identity) { deviceIdentity = identity }
        }
        try verify()
        var points: [[String: Any]] = [], sources: [String: String] = [:], warnings: [String] = []
        func append(_ incoming: [[String: Any]]) throws {
            guard points.count + incoming.count <= Self.rawPointLimit else {
                throw CompanionError.message("This workout exceeds the local raw sample limit. No partial track was saved.")
            }
            points.append(contentsOf: incoming)
        }
        for spec in Self.trackSpecifications(sport: sport) {
            try verify()
            var series = try await rawSeries(spec: spec, predicate: associated, workout: workout, verify: verify)
            var provenance = "associated"
            if !series.ambiguous, series.points.isEmpty, sourceIsolated, (!spec.cumulative || spec.key == "distanceDeltaM") {
                series = try await rawSeries(spec: spec, predicate: NSCompoundPredicate(andPredicateWithSubpredicates: [window, source]), workout: workout, verify: verify)
                provenance = "source-window"
                if spec.key == "distanceDeltaM", !series.points.isEmpty {
                    // Standalone cumulative quantities must be isolated and
                    // agree with recorded workout distance before attribution.
                    let ordered = series.points.sorted { ($0["timeMs"] as! Int64) < ($1["timeMs"] as! Int64) }
                    let total = ordered.reduce(0.0) { $0 + ($1["distanceDeltaM"] as! Double) }
                    let expected = summary.distanceKm.map { $0 * 1000 }
                    var previousEnd = Self.milliseconds(workout.startDate)
                    var nonoverlap = true
                    for point in ordered {
                        let start = point["timeMs"] as! Int64, end = point["sampleEndMs"] as! Int64
                        if start < previousEnd || end <= start { nonoverlap = false; break }
                        previousEnd = end
                    }
                    if !nonoverlap || expected == nil || abs(total - expected!) > max(100, expected! * 0.05) {
                        series = RawSeries(ambiguous: true)
                    }
                }
            }
            if !series.ambiguous, series.points.isEmpty, !spec.cumulative, let deviceIdentity {
                series = try await rawSeries(spec: spec, predicate: NSCompoundPredicate(andPredicateWithSubpredicates: [window, deviceIdentity]), workout: workout, verify: verify)
                provenance = "device-window"
            }
            if series.ambiguous {
                warnings.append("Multiple recording sources for \(spec.key); that metric was not combined.")
            } else if let source = series.source, !series.points.isEmpty {
                sources[spec.key] = "\(provenance):\(source)"
                try append(series.points)
            }
        }
        if includeRoute {
            do {
                let routeDescriptor = HKSampleQueryDescriptor(predicates: [.workoutRoute(associated)], sortDescriptors: [], limit: 2)
                let routes = try await routeDescriptor.result(for: store)
                try verify()
                if routes.count == 1, let route = routes.first {
                    var routePoints: [[String: Any]] = []
                    for try await location in HKWorkoutRouteQueryDescriptor(route).results(for: store) {
                        try Task.checkCancellation()
                        try verify()
                        guard location.timestamp >= workout.startDate, location.timestamp <= workout.endDate,
                              CLLocationCoordinate2DIsValid(location.coordinate),
                              location.horizontalAccuracy.isFinite, location.horizontalAccuracy >= 0 else { continue }
                        guard routePoints.count + points.count < Self.rawPointLimit else {
                            throw CompanionError.message("This workout exceeds the local raw sample limit. No partial track was saved.")
                        }
                        var point: [String: Any] = ["timeMs": Self.milliseconds(location.timestamp), "latitude": location.coordinate.latitude, "longitude": location.coordinate.longitude]
                        if location.horizontalAccuracy <= 100000 { point["horizontalAccuracyM"] = location.horizontalAccuracy }
                        if location.verticalAccuracy.isFinite, location.verticalAccuracy >= 0,
                           location.altitude.isFinite, (-12000...30000).contains(location.altitude) {
                            point["altitudeM"] = location.altitude
                            if location.verticalAccuracy <= 100000 { point["verticalAccuracyM"] = location.verticalAccuracy }
                        }
                        if location.speed.isFinite, (0...300).contains(location.speed),
                           location.speedAccuracy.isFinite, location.speedAccuracy >= 0 {
                            point["gpsSpeedMps"] = location.speed
                        }
                        routePoints.append(point)
                    }
                    if !routePoints.isEmpty {
                        try append(routePoints)
                        sources["gps"] = "associated:\(route.sourceRevision.source.bundleIdentifier)"
                    }
                } else if routes.count > 1 {
                    warnings.append("Multiple route samples were found; the route was not combined.")
                } else { warnings.append("No readable route was found. It may not have been recorded or shared.") }
            } catch let error as HKError where error.code == .errorAuthorizationDenied || error.code == .errorNoData {
                warnings.append("No readable route was found. Check Apple Health route access.")
            }
        }
        try verify()
        let events = try Self.recordedEvents(workout, sport: sport)
        guard !points.isEmpty || !events.isEmpty else { throw CompanionError.message("No raw samples or workout events are readable. Review Health access or import the original recording file.") }
        if points.isEmpty { warnings.append("Workout events were readable, but no raw sensor series were available.") }
        if events.isEmpty { warnings.append("No recorded HealthKit workout events were available.") }
        let boundaries = Array(Set((workout.workoutEvents ?? []).filter {
            $0.type == .pause || $0.type == .resume || $0.type == .motionPaused || $0.type == .motionResumed
        }.map { Self.milliseconds($0.dateInterval.start) })).sorted()
        // Combine only disjoint fields at the same exact interval. Do not
        // average, downsample, or lose conflicting readings.
        points.sort {
            let a = $0["timeMs"] as! Int64, b = $1["timeMs"] as! Int64
            if a != b { return a < b }
            return ($0["sampleEndMs"] as? Int64 ?? a) < ($1["sampleEndMs"] as? Int64 ?? b)
        }
        var compact: [[String: Any]] = []
        var segment = 0
        for var point in points {
            let time = point["timeMs"] as! Int64
            while segment < boundaries.count && boundaries[segment] <= time { segment += 1 }
            point["segment"] = segment
            if var previous = compact.last,
               previous["timeMs"] as? Int64 == time,
               previous["sampleEndMs"] as? Int64 == point["sampleEndMs"] as? Int64,
               point.keys.filter({ !["timeMs","sampleEndMs","segment"].contains($0) }).allSatisfy({ previous[$0] == nil }) {
                for (key,value) in point { previous[key] = value }
                compact[compact.count-1] = previous
            } else { compact.append(point) }
        }
        let track: [String: Any] = [
            "version": 1, "format": "healthkit", "startMs": Self.milliseconds(workout.startDate),
            "workoutEndMs": Self.milliseconds(workout.endDate), "events": events,
            "points": compact, "laps": [], "seriesSources": sources,
            "nativeRead": ["version": 2, "routeRequested": includeRoute, "warnings": warnings]
        ]
        let result: [String: Any] = ["workoutId": "healthkit-\(id.uuidString.lowercased())", "sport": sport, "track": track, "warnings": warnings]
        guard try JSONSerialization.data(withJSONObject: result).count <= 12 * 1024 * 1024 else {
            throw CompanionError.message("This workout is too large for local raw import. No partial track was saved.")
        }
        try verify()
        return result
    }
}
