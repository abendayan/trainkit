# Account-holder review draft — Trainkit 0.1.0 (1)

This is a preparation record, not a published App Store attestation.

| Data | Purpose | Linked to account | Tracking |
| --- | --- | --- | --- |
| Email address and Clerk user/session identifiers | Email authentication, verification and account isolation | Yes | No |
| Supported running, cycling and swimming workouts and source identifiers | Opt-in account sync, training history and progress | Yes | No |
| Sleep, resting heart rate and HRV SDNN samples | Opt-in account sync and source-separated recovery views | Yes | No |
| Authentication/hosting network and security metadata | Authentication, service delivery and abuse protection | Provider/account dependent | No advertising tracking configured |

Native upload requires app-level consent plus Apple's read permissions. Health records use private Vercel backend storage; they are readable by the application backend and are not end-to-end encrypted. HTTPS protects transfer. The native journal and WebKit files use device protection and are excluded from backups. SDK credentials use device-only Keychain. No HealthKit writes, ads or analytics are enabled; Clerk SDK telemetry is disabled.

Other training notes, profile fields and check-ins stay on the device unless the user explicitly creates a backup or encrypted transfer. Those optional transfers use client-side encryption and a separate user passphrase.

ClerkKit's bundled privacy manifest conservatively declares additional possible account/service categories. Before publishing App Privacy, inspect the final archive report and actual instance configuration; do not copy all optional categories blindly or treat this draft as a legal conclusion.

Still required for external/public release: chosen support contact and privacy/support URLs; account-holder approval of the exact completed privacy answers and third-party content rights; secure in-app account deletion with all backend cleanup; any beta review access and other Apple metadata. None of these are attested automatically.

Export-compliance preparation: cryptography is provided through Apple's standard platform services (HTTPS, Keychain, CryptoKit/Web Crypto) rather than a custom cryptographic implementation. The account holder must review and affirm Apple's exact export-compliance response before it is submitted; Info.plist intentionally omits an assumed exemption answer.
