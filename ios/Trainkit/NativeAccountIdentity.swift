import Foundation

/// The account captured by JavaScript when an account-owned action was chosen.
/// It must still match the native account when queued work actually begins.
struct NativeAccountIdentity: Sendable {
    let userId: String
    let sessionId: String

    init(payload: Any?) throws {
        guard let payload = payload as? [String: Any],
              let userId = payload["userId"] as? String, !userId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, userId.count <= 300,
              let sessionId = payload["sessionId"] as? String, !sessionId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, sessionId.count <= 300 else {
            throw NativeAccountIdentityError.missingIdentity
        }
        self.userId = userId
        self.sessionId = sessionId
    }

    func matches(userId: String?, sessionId: String?) -> Bool {
        self.userId == userId && self.sessionId == sessionId
    }
}

enum NativeAccountIdentityError: LocalizedError {
    case missingIdentity
    case accountChanged

    var errorDescription: String? {
        switch self {
        case .missingIdentity: return "This request needs the account and session that selected it. Reopen your training space and try again."
        case .accountChanged: return "Your account changed. Try again from your current account."
        }
    }
}
