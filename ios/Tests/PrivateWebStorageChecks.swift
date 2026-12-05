import Foundation

/// Compile with PrivateWebStorage.swift and run on iOS Simulator or macOS.
@main
enum PrivateWebStorageChecks {
    static func main() throws {
        let files = FileManager.default
        let library = files.temporaryDirectory.appendingPathComponent("trainkit-private-web-\(UUID().uuidString)", isDirectory: true)
        defer { try? files.removeItem(at: library) }
        let existing = library.appendingPathComponent("WebKit/WebsiteData/IndexedDB", isDirectory: true)
        try files.createDirectory(at: existing, withIntermediateDirectories: true)
        let sample = existing.appendingPathComponent("upgrade-check.sqlite")
        let bytes = Data("existing training data".utf8)
        try bytes.write(to: sample)
        try PrivateWebStorage.prepare(in: library)
        let root = library.appendingPathComponent("WebKit", isDirectory: true)
        let firstExclusion = try root.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        let preservedBytes = try Data(contentsOf: sample)
        precondition(firstExclusion == true)
        precondition(preservedBytes == bytes, "An upgrade must preserve existing training data")
        try PrivateWebStorage.prepare(in: library)
        let repeatedExclusion = try root.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        precondition(repeatedExclusion == true, "Repeat configuration must retain backup exclusion")

        let invalid = library.appendingPathComponent("invalid", isDirectory: true)
        try files.createDirectory(at: invalid, withIntermediateDirectories: true)
        try bytes.write(to: invalid.appendingPathComponent("WebKit"))
        do {
            try PrivateWebStorage.prepare(in: invalid)
            preconditionFailure("A non-directory storage root must fail closed")
        } catch {}
        print("Private WebKit backup exclusion checks passed")
    }
}
