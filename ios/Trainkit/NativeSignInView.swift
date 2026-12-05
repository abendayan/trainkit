import ClerkKit
import ClerkKitUI
import SwiftUI

/// The production Clerk instance supplies the same email, verification, password
/// reset, and MFA policy used on trainkit.dev. No password enters the web bridge.
struct NativeSignInView: View {
    var body: some View {
        AuthView(mode: .signInOrUp)
            .environment(Clerk.shared)
            .tint(Color(red: 0.18, green: 0.46, blue: 0.31))
    }
}
