import Foundation
import HealthKit

final class HealthReader {
    private let store = HKHealthStore()
    private let dateFormatter: DateFormatter = {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.calendar = Calendar(identifier: .gregorian); f.dateFormat = "yyyy-MM-dd"; return f
    }()
    private let iso = ISO8601DateFormatter()
    private var types: Set<HKObjectType> {
        [HKObjectType.workoutType(), HKObjectType.categoryType(forIdentifier: .sleepAnalysis)!, HKObjectType.quantityType(forIdentifier: .restingHeartRate)!, HKObjectType.quantityType(forIdentifier: .heartRateVariabilitySDNN)!]
    }
    func authorize(completion: @escaping (Error?) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { completion(CompanionError.message("HealthKit is unavailable on this device.")); return }
        // The success flag means the request finished; it does not reveal read grants.
        store.requestAuthorization(toShare: [], read: types) { success, error in
            completion(error ?? (success ? nil : CompanionError.message("The Health permission request did not complete. Review access in Apple Health.")))
        }
    }
    func read(completion: @escaping ([String:Any]?, Error?) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { completion(nil, CompanionError.message("HealthKit is unavailable on this device.")); return }
        let end = Date(), start = Calendar.current.date(byAdding: .day, value: -365, to: Date())!
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let group = DispatchGroup(), lock = NSLock()
        var samples: [[String:Any]] = [], firstError: Error?, warnings: [String] = []
        for type in types {
            guard let sampleType = type as? HKSampleType else { continue }
            group.enter()
            let query = HKSampleQuery(sampleType: sampleType, predicate: predicate, limit: 50000, sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]) { [weak self] _, results, error in
                guard let self else { group.leave(); return }
                lock.lock(); defer { lock.unlock(); group.leave() }
                if let error { firstError = firstError ?? error; return }
                if results?.count == 50000 { warnings.append("The latest 50,000 samples per type were read; older samples may be omitted.") }
                self.dateFormatter.timeZone = .current
                for sample in results ?? [] {
                    var row: [String:Any] = ["id":sample.uuid.uuidString, "sourceName":String(sample.sourceRevision.source.name.prefix(150)), "sourceBundle":String(sample.sourceRevision.source.bundleIdentifier.prefix(140)), "start":self.iso.string(from: sample.startDate), "end":self.iso.string(from: sample.endDate), "day":self.dateFormatter.string(from: sample.startDate)]
                    if let workout = sample as? HKWorkout {
                        let sports: [HKWorkoutActivityType:String] = [.running:"run",.cycling:"bike",.swimming:"swim"]
                        guard let sport = sports[workout.workoutActivityType], workout.duration > 0 else { continue }
                        row["type"] = "workout"; row["sport"] = sport; row["durationMin"] = workout.duration / 60
                        if let distance = workout.totalDistance { row["distanceKm"] = distance.doubleValue(for: .meterUnit(with: .kilo)) }
                    } else if let sleep = sample as? HKCategorySample {
                        guard [1,3,4,5].contains(sleep.value) else { continue } // asleep only; exclude awake and in-bed
                        row["type"] = "sleep"; row["day"] = self.dateFormatter.string(from: sample.endDate)
                    } else if let quantity = sample as? HKQuantitySample {
                        if quantity.quantityType.identifier == HKQuantityTypeIdentifier.restingHeartRate.rawValue {
                            row["type"] = "restingHeartRate"; row["value"] = quantity.quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
                        } else {
                            row["type"] = "hrv"; row["value"] = quantity.quantity.doubleValue(for: .secondUnit(with: .milli))
                        }
                    } else { continue }
                    samples.append(row)
                }
            }
            store.execute(query)
        }
        group.notify(queue: .main) {
            if let firstError { completion(nil, firstError) }
            else { completion(["samples":samples,"queriedAt":self.iso.string(from: Date()),"warnings":warnings],nil) }
        }
    }
}
