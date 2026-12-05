import Foundation

/// swiftc ios/Trainkit/NativeAccountIdentity.swift ios/Tests/NativeAccountIdentityChecks.swift -o /tmp/trainkit-native-identity-checks
@main
enum NativeAccountIdentityChecks {
    static func main() throws {
        let selectedByA = try NativeAccountIdentity(payload: ["userId": "user_A", "sessionId": "session_A"])
        precondition(selectedByA.matches(userId: "user_A", sessionId: "session_A"))
        precondition(!selectedByA.matches(userId: "user_B", sessionId: "session_B"), "A queued Health deletion must not run for B")
        precondition(!selectedByA.matches(userId: "user_A", sessionId: "session_new"), "Replacing a session must invalidate its queued actions")
        precondition(!selectedByA.matches(userId: nil, sessionId: nil), "A signed-out account must reject queued mutations")
        precondition(!selectedByA.matches(userId: "user_A", sessionId: nil))
        precondition(!selectedByA.matches(userId: " user_A", sessionId: "session_A"), "Identity matching must be exact")

        let invalid: [Any?] = [nil, NSNull(), "user_A", [:], ["userId": "user_A"], ["sessionId": "session_A"],
            ["userId": "", "sessionId": "session_A"], ["userId": "user_A", "sessionId": " \n"],
            ["userId": 1, "sessionId": "session_A"], ["userId": "user_A", "sessionId": 1],
            ["userId": String(repeating: "x", count: 301), "sessionId": "session_A"]]
        for payload in invalid {
            do {
                _ = try NativeAccountIdentity(payload: payload)
                preconditionFailure("An unbound or malformed native mutation must be rejected")
            } catch NativeAccountIdentityError.missingIdentity {}
        }
        print("Native account identity checks passed")
    }
}
