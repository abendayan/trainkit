import ClerkKit
import Foundation

struct NativeSession: Sendable {
    let token: String
    let userId: String
    let sessionId: String

    var bridgeValue: [String: String] {
        ["token": token, "userId": userId, "sessionId": sessionId]
    }
}

extension Notification.Name {
    static let trainkitAccountChanged = Notification.Name("trainkit.account.changed")
    static let trainkitAccountWillSignOut = Notification.Name("trainkit.account.will-sign-out")
}

/// Clerk owns the native credential and its device-only Keychain persistence.
/// Tokens are requested for each operation; they are never copied into preferences,
/// the bundled app's storage, or application logs.
@MainActor
final class NativeAccount {
    static let shared = NativeAccount()
    private(set) var configurationError: String?
    private(set) var isConfigured = false
    private var eventTask: Task<Void, Never>?
    private var lastIdentity: String?
    private var signingOut = false

    private init() {}

    var isReady: Bool { isConfigured && Clerk.shared.isLoaded }

    private var activeSession: Session? {
        guard isConfigured, !signingOut, let session = Clerk.shared.session,
              session.status == .active, session.expireAt > Date(), session.user != nil else { return nil }
        return session
    }

    var userID: String? { activeSession?.user?.id }
    var sessionID: String? { activeSession?.id }

    func requireIdentity(_ payload: Any?) throws -> NativeAccountIdentity {
        let identity = try NativeAccountIdentity(payload: payload)
        try requireCurrent(identity)
        return identity
    }

    func requireCurrent(_ identity: NativeAccountIdentity) throws {
        guard identity.matches(userId: userID, sessionId: sessionID) else {
            throw NativeAccountIdentityError.accountChanged
        }
    }

    func configure() {
        guard !isConfigured else { return }
        let key = Bundle.main.object(forInfoDictionaryKey: "ClerkPublishableKey") as? String ?? ""
        let encodedHost = String(key.dropFirst(8)).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let paddedHost = encodedHost + String(repeating: "=", count: (4 - encodedHost.count % 4) % 4)
        guard key.hasPrefix("pk_live_"),
              let decoded = Data(base64Encoded: paddedHost),
              let frontend = String(data: decoded, encoding: .utf8), frontend.hasSuffix("$"),
              frontend.dropLast().allSatisfy({ !"$/?#@:% ".contains($0) }),
              let url = URL(string: "https://" + String(frontend.dropLast())), url.host?.contains(".") == true else {
            configurationError = "Trainkit needs its production Clerk publishable key before native sign-in can start."
            return
        }
        Clerk.configure(publishableKey: key, options: .init(logLevel: .error, telemetryEnabled: false))
        isConfigured = true
        let events = Clerk.shared.auth.events
        eventTask = Task { [weak self] in
            for await _ in events {
                guard let self, !Task.isCancelled else { return }
                self.publishIdentityIfChanged()
            }
        }
    }

    /// No token is returned until an active Clerk session exists. The identity is
    /// checked again after the asynchronous token fetch to prevent account races.
    func currentSession() async throws -> NativeSession? {
        try requireConfiguration()
        guard !signingOut else { return nil }
        if !Clerk.shared.isLoaded {
            try await Clerk.shared.refreshClient()
            publishIdentityIfChanged()
        }
        guard let session = activeSession, let userId = session.user?.id else { return nil }
        guard let token = try await session.getToken(), !token.isEmpty,
              activeSession?.id == session.id, userID == userId else { return nil }
        return NativeSession(token: token, userId: userId, sessionId: session.id)
    }

    func getToken() async throws -> String? { try await currentSession()?.token }

    func refresh() async {
        guard isConfigured, !signingOut else { return }
        // A network failure is not a sign-out. Clerk may still hold an offline
        // session; token refresh and backend verification decide request access.
        _ = try? await Clerk.shared.refreshClient()
        publishIdentityIfChanged()
    }

    func signOut() async throws {
        try requireConfiguration()
        guard !signingOut else { return }
        signingOut = true
        NotificationCenter.default.post(name: .trainkitAccountWillSignOut, object: self)
        publishIdentityIfChanged()
        defer {
            signingOut = false
            publishIdentityIfChanged()
        }
        do {
            try await Clerk.shared.auth.signOut()
        } catch {
            // Ensure an offline sign-out cannot leave a reusable local session.
            // The SDK reports Keychain failures instead of pretending success.
            try await Clerk.clearAllKeychainItemsAndWait()
        }
    }

    func requireConfiguration() throws {
        guard isConfigured else {
            throw CompanionError.message(configurationError ?? "Native sign-in is not configured.")
        }
    }

    private func publishIdentityIfChanged() {
        let identity = activeSession.flatMap { session in session.user.map { "\($0.id):\(session.id)" } }
        guard identity != lastIdentity else { return }
        lastIdentity = identity
        NotificationCenter.default.post(name: .trainkitAccountChanged, object: self)
    }
}
