import Foundation
import EventKit
import CryptoKit

/// Explicit, user-selected calendar reads and add-only reviewed exports. This
/// service never edits/deletes existing events or reads a calendar implicitly.
final class CalendarService {
    private let store = EKEventStore()
    private let queue = DispatchQueue(label: "trainkit.calendar")
    private func requireAccess() throws {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            throw CompanionError.message("Calendar access is not available. Connect Apple Calendar, or review permission in iPhone Settings → Privacy & Security → Calendars.")
        }
    }
    func list(completion: @escaping ([String:Any]?, Error?) -> Void) {
        let load = { [weak self] in
            self?.queue.async {
                guard let self else { return }
                do {
                    try self.requireAccess()
                    let calendars = self.store.calendars(for: .event)
                    guard calendars.count <= 200 else { throw CompanionError.message("More than 200 calendars are available. Reduce the calendars enabled on this device.") }
                    completion(["calendars":calendars.map { ["id":$0.calendarIdentifier,"title":String($0.title.prefix(500)),"writable":$0.allowsContentModifications] }],nil)
                } catch { completion(nil,error) }
            }
        }
        if EKEventStore.authorizationStatus(for: .event) == .fullAccess { load(); return }
        store.requestFullAccessToEvents { granted, error in
            if let error { completion(nil,error) }
            else if granted { load() }
            else { completion(nil,CompanionError.message("Calendar access was declined. Your calendars were not read or changed. Review access in iPhone Settings → Privacy & Security → Calendars.")) }
        }
    }
    private func date(_ value: Any?) -> Date? {
        guard let text = value as? String, text.count <= 50 else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
        if let result = formatter.date(from:text) { return result }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from:text)
    }
    private func ownedURL(_ id: String) -> URL? {
        var components = URLComponents()
        components.scheme = "trainkit"; components.host = "calendar"; components.path = "/session"
        components.queryItems = [URLQueryItem(name:"id",value:id)]
        return components.url
    }
    private func isOwned(_ event: EKEvent) -> Bool {
        guard let url = event.url else { return false }
        return url.scheme == "trainkit" && url.host == "calendar" && url.path == "/session"
    }
    func read(_ payload: [String:Any], completion: @escaping ([String:Any]?,Error?) -> Void) {
        queue.async { [self] in
            do {
                try requireAccess()
                guard let from = date(payload["from"]), let to = date(payload["to"]), to > from, to.timeIntervalSince(from) <= 367 * 86400,
                      let ids = payload["calendarIds"] as? [String], !ids.isEmpty, ids.count <= 200, Set(ids).count == ids.count, ids.allSatisfy({ !$0.isEmpty && $0.count <= 300 }) else { throw CompanionError.message("Choose a valid date range and at least one calendar.") }
                let calendars = try ids.map { id -> EKCalendar in
                    guard let calendar = store.calendar(withIdentifier:id) else { throw CompanionError.message("A selected calendar is no longer available. Reconnect and choose calendars again.") }
                    return calendar
                }
                let predicate = store.predicateForEvents(withStart:from,end:to,calendars:calendars)
                let matches = store.events(matching:predicate).filter { $0.availability != .free && $0.status != .canceled && !isOwned($0) }
                guard matches.count <= 5000 else { throw CompanionError.message("This range contains more than 5,000 busy events. Choose a smaller range.") }
                let iso = ISO8601DateFormatter()
                let events: [[String:Any]] = matches.compactMap { event in
                    guard let start = event.startDate, let end = event.endDate, end > start else { return nil }
                    // Hash system IDs; never send native event titles or calendar IDs
                    // into persistent training state or an encrypted training backup.
                    let identity = "\(event.calendar.calendarIdentifier)\u{0}\(event.calendarItemIdentifier)\u{0}\(iso.string(from:start))"
                    let id = SHA256.hash(data:Data(identity.utf8)).map { String(format:"%02x",$0) }.joined()
                    return ["id":id,"start":iso.string(from:start),"end":iso.string(from:end),"allDay":event.isAllDay]
                }
                completion(["events":events],nil)
            } catch { completion(nil,error) }
        }
    }
    private var registryURL: URL {
        FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("trainkit-calendar-registry.json")
    }
    private func registry() -> [String:String] {
        guard let data = try? Data(contentsOf:registryURL), data.count <= 5 * 1024 * 1024, let values = try? JSONDecoder().decode([String:String].self,from:data) else { return [:] }
        return values
    }
    func export(_ payload:[String:Any], completion:@escaping ([String:Any]?,Error?) -> Void) {
        queue.async { [self] in
            do {
                try requireAccess()
                guard let calendarID = payload["calendarId"] as? String, calendarID.count <= 300,
                      let calendar = store.calendar(withIdentifier:calendarID), calendar.allowsContentModifications,
                      let rows = payload["events"] as? [[String:Any]], !rows.isEmpty, rows.count <= 500 else { throw CompanionError.message("Choose a writable calendar and between 1 and 500 reviewed events.") }
                var seen = Set<String>()
                let prepared: [(id:String,title:String,start:Date,end:Date,allDay:Bool,notes:String,url:URL)] = try rows.map { row in
                    guard let id = row["id"] as? String, !id.isEmpty, id.count <= 500, seen.insert(id).inserted,
                          let title = row["title"] as? String, !title.isEmpty, title.count <= 500,
                          let start = date(row["start"]), let end = date(row["end"]), end > start, end.timeIntervalSince(start) <= 8 * 86400,
                          let allDay = row["allDay"] as? Bool, let notes = row["notes"] as? String, notes.count <= 20000,
                          let url = ownedURL(id) else { throw CompanionError.message("The reviewed export contains invalid or duplicate calendar events. Preview it again.") }
                    return (id,title,start,end,allDay,notes,url)
                }
                guard let earliest = prepared.map({$0.start}).min(), let latest = prepared.map({$0.end}).max(), latest.timeIntervalSince(earliest) <= 374 * 86400 else { throw CompanionError.message("Choose a calendar export range of at most 366 days.") }
                var saved = registry()
                // Recover ownership for events from restored/reinstalled app state.
                // The persistent identifier registry also deduplicates moved events
                // outside this bounded search window while the app remains installed.
                let predicate = store.predicateForEvents(withStart:earliest.addingTimeInterval(-366*86400),end:latest.addingTimeInterval(366*86400),calendars:[calendar])
                let existing = Set(store.events(matching:predicate).filter(isOwned).compactMap({$0.url?.absoluteString}))
                var added = 0, skipped = 0, newIDs: [(String,EKEvent)] = []
                for item in prepared {
                    let identity = item.url.absoluteString
                    let known = saved[identity].flatMap { store.event(withIdentifier:$0) }
                    if existing.contains(identity) || (known.map({isOwned($0) && $0.url?.absoluteString == identity}) ?? false) { skipped += 1; continue }
                    let event = EKEvent(eventStore:store)
                    event.calendar = calendar; event.title = item.title; event.startDate = item.start; event.endDate = item.end
                    event.isAllDay = item.allDay; event.notes = item.notes; event.url = item.url
                    try store.save(event,span:.thisEvent,commit:false)
                    newIDs.append((identity,event)); added += 1
                }
                try store.commit()
                for (identity,event) in newIDs { if let id = event.eventIdentifier { saved[identity] = id } }
                // Failure to persist dedup metadata must not turn a successful Calendar
                // commit into a misleading claim that no events were written.
                var warning: String?
                do {
                    let directory = registryURL.deletingLastPathComponent()
                    try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true)
                    try JSONEncoder().encode(saved).write(to:registryURL,options:[.atomic,.completeFileProtection])
                } catch { warning = "Events were added, but the local identity registry could not be saved. Review Calendar before exporting again." }
                var result: [String:Any] = ["added":added,"skipped":skipped]
                if let warning { result["warning"] = warning }
                completion(result,nil)
            } catch {
                store.reset()
                completion(nil,CompanionError.message("Calendar export could not complete: \(error.localizedDescription) Review Apple Calendar before retrying."))
            }
        }
    }
}
