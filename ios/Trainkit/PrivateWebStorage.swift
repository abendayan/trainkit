import Foundation

/// Protect the persistent web app's IndexedDB and related files before WebKit
/// opens them. The enclosing directory excludes existing and future web data
/// from device/iCloud backups; new files inherit its data-protection class.
enum PrivateWebStorage {
    static func prepare() throws {
        let library = try FileManager.default.url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        try prepare(in: library)
    }

    static func prepare(in library: URL) throws {
        let files = FileManager.default
        var directory = library.appendingPathComponent("WebKit", isDirectory: true)
        try files.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        let rootValues = try directory.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey])
        guard rootValues.isSymbolicLink != true, rootValues.isDirectory == true else { throw ProtectionError.invalidDirectory }
        var backup = URLResourceValues()
        backup.isExcludedFromBackup = true
        try directory.setResourceValues(backup)
        directory.removeAllCachedResourceValues()
        guard try directory.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true else { throw ProtectionError.backupExclusion }
        try protect(directory)

        // An upgrade may already have IndexedDB files, so setting only the
        // inheritance policy on an existing parent directory is insufficient.
        var enumerationError: Error?
        guard let entries = files.enumerator(at: directory, includingPropertiesForKeys: [.isSymbolicLinkKey], errorHandler: { _, error in
            enumerationError = error
            return false
        }) else { throw ProtectionError.invalidDirectory }
        for case let entry as URL in entries {
            guard try entry.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else { throw ProtectionError.invalidDirectory }
            try protect(entry)
        }
        if let enumerationError { throw enumerationError }
    }

    private static func protect(_ url: URL) throws {
        let files = FileManager.default
        try files.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: url.path)
        #if os(iOS) && !targetEnvironment(simulator)
        // Simulator files do not implement iOS Data Protection attributes.
        let attributes = try files.attributesOfItem(atPath: url.path)
        let protection = (attributes[.protectionKey] as? FileProtectionType)?.rawValue ?? attributes[.protectionKey] as? String
        guard protection == FileProtectionType.completeUntilFirstUserAuthentication.rawValue else { throw ProtectionError.dataProtection }
        #endif
    }

    enum ProtectionError: Error {
        case invalidDirectory
        case backupExclusion
        case dataProtection
    }
}
