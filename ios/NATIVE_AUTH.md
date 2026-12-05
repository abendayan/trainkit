# Native Trainkit account

The native shell uses the official Clerk iOS SDK (`ClerkKit` and `ClerkKitUI`, pinned to 1.8.0). The bundled training interface stays on its loopback origin. Native sign-in is presented explicitly by the app's account screen; passwords, email verification and MFA remain inside Clerk's SwiftUI interface.

## Production configuration

Set `ClerkPublishableKey` in `Trainkit/Info.plist` to the public **production** publishable key for the Clerk application already used by `https://trainkit.dev`. Never put a Clerk secret key in the app. A missing or development key fails closed with a configuration error.

In that production Clerk instance's **Native applications** dashboard:

1. Enable the Native API.
2. Register the iOS bundle ID `app.trainkit.companion` and the App ID Prefix from the signed app's Apple Developer identifier.
3. Keep email sign-in enabled with the same account policy as the website.
4. For passkeys or credential AutoFill, configure the `webcredentials:<Clerk Frontend API domain>` associated domain and matching native registration. Email sign-in does not depend on Universal Links.

The app accepts the SDK callback URL `app.trainkit.companion://callback` when that URL scheme is registered in Info.plist. Email code/password sign-in does not require an external browser. Additional social sign-in methods need their own Clerk and Apple configuration before they are offered to users.

Official setup: <https://clerk.com/docs/ios/getting-started/quickstart> and native UI: <https://clerk.com/docs/ios/reference/views/authentication/auth-view>.

## Credential and bridge boundaries

Clerk keeps its device credential in the system Keychain, with `afterFirstUnlockThisDeviceOnly` accessibility in this SDK version. The app requests fresh session tokens using the SDK instead of saving its own token copy. Background HealthKit sync calls `NativeAccount.shared` directly, independently of JavaScript. A device must have been unlocked after reboot before those Keychain items are available.

The bridge accepts only the bundled WKWebView's main frame with the exact `http://127.0.0.1:43127` security origin. Replies are scoped to the document that requested them and discarded on navigation. `getNativeSession` returns `{token,userId,sessionId}` or `null`; the short-lived token is for authenticated backend requests and must stay in memory. `presentNativeSignIn` opens Clerk's native sign-in sheet. `nativeSignOut` disables sync before awaiting sign-out and clears the native session even when server sign-out fails offline.

`trainkit-auth-state` events contain only `{userId,sessionId}` or `null`, never a token. `trainkit-foreground` requests a UI refresh. Each protected request still requires backend token and account verification; native account metadata alone grants no backend access. Neither bridge replies nor credentials are logged.

Before TestFlight release, exercise real production email sign-in, MFA if enabled, restart/Keychain restoration, sign-out offline, switching accounts, and revocation from another device. These require a correctly registered production Clerk native application and a physical signed iPhone for the final HealthKit verification.
