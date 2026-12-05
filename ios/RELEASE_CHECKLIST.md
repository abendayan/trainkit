# Trainkit TestFlight release

Target: internal TestFlight beta, not public App Store submission. Updated 5 December 2026.

## Prepared locally

- [x] Existing bundled training interface retained: full plans, scheduling, progress, recovery and data tools. Native SwiftUI Clerk sign-in/sign-up and native HealthKit services surround the bundled interface.
- [x] Production backend `https://trainkit.dev`; same verified email accounts on web and iPhone.
- [x] Bundle `app.trainkit.companion`; Apple Team and registered App ID Prefix `B39Q295P7G`; version `0.1.0`, build `1`.
- [x] Official ClerkKit/ClerkKitUI pinned to `1.8.0`; production public key only in binary; SDK telemetry disabled; native credentials in device-only Keychain.
- [x] Explicit Health upload consent, read-only Health permissions, anchored background queries, durable retries, deletion tombstones, acknowledgement-only checkpoints and account/session fencing.
- [x] Private Vercel account storage, atomic conditional writes, per-device consent and server deletion generations, stable paginated downloads; web Progress/Recovery consume the same account feed.
- [x] Native Health journal and persistent WebKit storage excluded from backup and protected until first unlock; no iCloud Health storage.
- [x] Opaque RGB 1024-pixel app icon, usage descriptions, HealthKit/background entitlements and app privacy manifest.
- [x] 268 JavaScript tests across 38 suites; TypeScript and web production build.
- [x] Native journal, expected-identity and private-storage regression executables; simulator and device SDK checks.
- [x] Release Simulator build and signed device archive; App Store Connect IPA export.
- [x] User completed Apple Program License Agreement acceptance on 5 December 2026; subsequent signed archive succeeded.
- [x] User configured Clerk Native API and production native registration; public native environment request now returns 200 (previously `native_api_disabled`).

The generated IPA is kept outside Git at `ios/build/releases/0.1.0-1/Trainkit.ipa`. Local archive: `/tmp/trainkit-release/Trainkit.xcarchive`. Export options use automatic App Store Connect distribution signing; no credentials or signing keys are committed.

## Account and distribution steps

- [x] Apple app record created and verified: **Trainkit: Endurance Planner**, Apple ID `6843380073`, SKU `trainkit-ios`.
- [ ] Upload validated and processed by App Store Connect.
- [ ] Export-compliance response reviewed and affirmed by the account holder. No export-compliance attestation is assumed or embedded in Info.plist.
- [ ] Internal beta group and build association verified. Invitation, acceptance, installation and physical testing are separate states.
- [ ] Real production email sign-in/sign-out/relaunch tested; no test token or authentication bypass is compiled into the app.
- [ ] Physical iPhone Health permission and background-delivery checks complete.

Before external TestFlight review or public App Store submission, prepare the support contact/URLs, accurate privacy responses and content-rights disclosure for account-holder review, beta review access and completed metadata. Native in-app account deletion with cleanup of every account-owned cloud collection remains a separate external/public-release requirement; the present app offers data deletion and sign-out. Do not present an SDK account-deletion UI that leaves backend records orphaned.

## Post-upload physical verification

1. Install from TestFlight on an iPhone; use a real verified email account. Confirm correct account after app termination/relaunch and switching accounts.
2. Read the upload consent, approve selected Health types, and verify one known workout and source-separated sleep, resting HR and SDNN on iPhone and website. Denied/empty access must stay honest.
3. Add and delete samples in Apple Health. Verify repeat delivery produces one record, deletions reach the website, and annotations on retained workouts survive refresh.
4. Verify offline upload/retry, lock/unlock, foreground catch-up and system-delivered background updates on hardware. iOS does not guarantee timing; Simulator cannot prove background Health delivery.
5. Stop uploads, delete cloud Health, retry stale batches and switch accounts during activity. Verify revocation prevents resurrection and no record reaches another account.
6. Confirm a local clear/backup restore pauses the native sender and cloud reader, while plans/manual logs and independent imports behave as described.
7. Verify real-device Keychain/Data Protection, backup exclusions, Calendar permission/refusal and reviewed add-only exports.

## Evidence

- Signed archive: `/tmp/trainkit-ios-signed-archive.log`.
- Distribution export: `/tmp/trainkit-ios-export.log`.
- Simulator build: `/tmp/trainkit-ios-final-build.log` (later properly signed Simulator build follows).
- Signed Simulator launch opens the native email form; no Clerk API or Keychain errors in fresh launch logs. Real sign-in remains a physical test.
- Initial upload validation rejected missing iPad multitasking orientation and Health update purpose metadata; corrected before the next upload.
- Store asset preflight validates metadata lengths and the opaque icon. Public store screenshots/keywords/promotional text remain outside this internal-beta release.
- Server/client tests: repository test suite; synthetic fixtures only.
