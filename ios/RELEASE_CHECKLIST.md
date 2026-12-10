# Trainkit TestFlight release

## CI simulator recovery, 10 December 2026

- [x] Diagnosed run `48360921688`: app tests/compilation passed; the first runner's simulator registry stalled, and the replacement job was abandoned without a runner. The upload guard rejected the missing launch result.
- [x] Reran only the cancelled verification job. Its new runner again timed out querying both devices' registries and could not shut down the first device. No Trainkit launch or upload occurred.
- [x] Added an explicitly opted-in, GitHub Actions-only CoreSimulator service restart between setup attempts. Local runs do not restart the service. Launch/render/process failures remain fatal, and the signed production APNs guard is unchanged.
- [x] Sixteen Python release regressions and workflow YAML syntax checks pass locally.
- [x] Run `48465650023` for commit `6e850a1d2f8c14e29209ed37ae24d10a1882cdb1` passed actual cold launch/relaunch, signed production APNs export verification and upload. Apple processed **0.1.0 (1048.1)** on 10 December, and Fastlane confirmed distribution to the existing **Trainkit Internal** group.

The successful hosted runner prepared its first simulator without restarting the service. The recovery branch is covered by regression tests; a real hosted service restart was not exercised in this successful run.

## Native coaching notifications, 9 December 2026

### Prepared and configured

- [x] Enabled Push Notifications on the existing `app.trainkit.companion` App ID. Regenerated the existing CI distribution profile with production APNs; verified the matching team/certificate and retained HealthKit/background delivery; updated the GitHub signing secret.
- [x] Account holder explicitly approved creation and production Vercel storage of **Trainkit Production Notifications**. Created a production-only APNs key restricted to the Trainkit topic. Private key and profile backups are protected outside the checkout.
- [x] Configured all three APNs values as production-only sensitive environment variables. Deployed commit `41a63389f9171e4c7563b742b94a6523013f58e8` at `https://trainkit.dev`, deployment `dpl_BKnre4uLzpx3UHYQBzJvJt1xhvxh`, **READY**. Scheduler, Clerk and private Blob configuration already exist. Unauthenticated push/delivery/cron requests return `401` and `no-store`.
- [x] APNs provider connection check using an intentionally unregistered all-zero device token returned the expected invalid-token outcome. No athlete token or review content was used. This does not prove device receipt.
- [x] All 551 JavaScript tests, Node API/worker checks and production build pass. Twelve Python release regressions pass. CI now requires a production-push profile and checks the exported IPA's native feature flag, signed APNs entitlement and embedded profile before upload.

### Distribution and device verification

Original run `48360921688` and its rerun did not publish builds 1047.1/1047.2 because simulator verification could not complete. The CI recovery change and successful release below supersede those attempts.

- [x] TestFlight workflow `48465650023` built commit `6e850a1` as **0.1.0 (1048.1)**, passed simulator launch/relaunch and signed production APNs checks, completed Apple processing and distributed to **Trainkit Internal**. No new testers were invited. Installation and actual notification receipt remain unverified.
- [ ] Install the push-enabled update on a physical iPhone. Sign in, explicitly enable coaching sync and scheduled reviews, then opt in under **Coaching delivery → iPhone notifications** and grant iOS authorization. Confirm **Enabled on this iPhone**.
- [ ] Generate a new review after registration, verify the private inbox, APNs acceptance and actual generic device alert separately; test notification opening, disable, permission denial and sign-out. Synthetic checks and APNs provider authentication do not establish physical receipt.

## Automatic TestFlight publishing, 6 December 2026

- [x] Prepared `.github/workflows/testflight.yml` for app changes on `main` (the current default) or `master`, plus manual runs. It tests, bundles, signs, uploads, waits for Apple processing and distributes to the existing **Trainkit Internal** group.
- [x] Workflow syntax validated with actionlint; 341 JavaScript tests, four native service check executables and the web/iOS preparation build passed locally.
- [x] On 6 December 2026, configured and verified all six repository Actions secrets documented in [TESTFLIGHT_CI.md](TESTFLIGHT_CI.md). Secret values were passed directly to GitHub without printing them or committing them.
- [x] Account holder accepted Apple's API access terms and explicitly approved CI credential creation. API access was approved; created **Trainkit GitHub Actions** team key with App Manager access and verified it can access the existing **Trainkit Internal** group. This team key covers all apps in the Apple account.
- [x] Created a dedicated Apple Distribution identity and **Trainkit GitHub Actions App Store** profile for `app.trainkit.companion`; both expire 6 December 2027. Verified matching certificate, team, bundle ID, HealthKit/background entitlements, P12 password and valid signing private key using a temporary keychain. Protected backups are outside the repository in `~/.config/trainkit-ci`; temporary signing files/keychain were removed.
- [x] Workflow pushed and authenticated upload/processing/internal distribution verified in successful runs `47990454494` and `48465650023`. Physical-device installation and smoke checks remain separately tracked below.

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
- [x] Corrected archive uploaded successfully to App Store Connect: version `0.1.0` (`1`).
- [x] Apple processing completed; initial **Missing Compliance** cleared after approved declaration. Upload/build ID `a755bfe5-4272-4b83-a876-36ffd81d52b9`.
- [x] On 5 December 2026, the account holder explicitly affirmed the prepared export response for version `0.1.0` (`1`): **None of the algorithms mentioned above**, based on Apple-provided HTTPS, Keychain and Web Crypto only. The holder also authorized a TestFlight invitation to their current Apple account only. No other invitations authorized. No export-compliance attestation is embedded in Info.plist.
- [x] **Trainkit Internal** group created with manual distribution; version `0.1.0` (`1`) association verified after approved export response saved. Internal build status **Ready to Test**, expires in 90 days.
- [x] Only the authorized account holder added; Apple displays **Invited**, 1 tester and 1 build. Acceptance, installation and physical testing remain unverified.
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

- Final signed archive: `/tmp/trainkit-ios-final-archive.log`; `/tmp/trainkit-release/Trainkit-final.xcarchive`.
- Distribution export: `/tmp/trainkit-ios-final-export.log`.
- Successful upload: `/tmp/trainkit-ios-final-upload.log` (`Uploaded Trainkit`, `EXPORT SUCCEEDED`).
- Simulator build: `/tmp/trainkit-ios-final-build.log` (later properly signed Simulator build follows).
- Signed Simulator launch opens the native email form; no Clerk API or Keychain errors in fresh launch logs. Real sign-in remains a physical test.
- Initial upload validation rejected missing iPad multitasking orientation and Health update purpose metadata; corrected before the next upload.
- Store asset preflight validates metadata lengths and the opaque icon. Public store screenshots/keywords/promotional text remain outside this internal-beta release.
- Backend release `d8ade4596a2d894efd88f1c7b36ee9d6b92ef7b9`: Vercel production deployment `dpl_4DchtR159gbfzQS82JDMFnVJPnTZ`, `READY`, canonical `https://trainkit.dev`. Public new Health UI present; unsigned GET/DELETE and malformed-bearer POST to `/api/health` return `401` with `Cache-Control: no-store`. No authenticated live Health upload is claimed.
- The final archive's bundled HTML matches the prepared assets containing the deletion/restore fixes. Distribution signing retains HealthKit and background delivery; the exported IPA is verified separately from the development-signed archive.
- Internal group **Trainkit Internal** created (`f363cd50-e3ac-43af-91cd-a78562aaa404`), manual distribution. Build association verified after compliance was cleared.
- Server/client tests: repository test suite; synthetic fixtures only.

## Build 2 — Sunday weeks and continuation

- [x] Version `0.1.0` (`2`), signed archive `/tmp/trainkit-release/Trainkit-build2.xcarchive`; archive log `/tmp/trainkit-ios-build2-archive.log`.
- [x] Prepared native HTML matches the signed archive, includes Sunday/continuation controls, and excludes the removed synthetic QA harness.
- [x] 301 JavaScript tests across 44 suites; production build and XcodeGen preparation pass. Mobile browser checks use isolated synthetic data (see `docs/VERIFICATION.md`).
- [x] Uploaded successfully; `/tmp/trainkit-ios-build2-upload.log` reports `Uploaded Trainkit` and `EXPORT SUCCEEDED`.
- [x] Apple processing completed for build 2; **Missing Compliance**. Build 2 was not added to a testing group and is superseded by build 3 below.

Physical-device sign-in, real Health delivery and background scheduling remain unchecked as listed above. This update changes bundled planning behavior and does not expand Health access or change encryption implementation.

## Build 3 — final source-label correction

- [x] Version `0.1.0` (`3`), signed archive `/tmp/trainkit-release/Trainkit-build3.xcarchive`; archive log `/tmp/trainkit-ios-build3-archive.log`.
- [x] Corrected existing linked manual/demo records so the earlier-activity review preserves their true source label. Regression assertion included; 301 tests in 44 suites still pass.
- [x] Archived HTML matches prepared production assets. No new Health permissions or encryption implementation changes.
- [x] Upload succeeded; `/tmp/trainkit-ios-build3-upload.log` reports `Uploaded Trainkit` and `EXPORT SUCCEEDED`.
- [x] Apple processing completed for build 3 (`187ba3b2-610d-4279-9bda-e5273a2f1d0a`); Apple reports **Missing Compliance**.
- [x] Account holder explicitly affirmed “None of the algorithms mentioned above” for `0.1.0` (`3`) on 5 December 2026. Submitted that response; compliance action disappeared.
- [x] Build 3 attached to the existing **Trainkit Internal** group (1 tester). Group build status **Testing**, expires in 90 days. Testing notes saved. No new tester invitations. Apple reports the account holder installed `0.1.0` (`3`); sign-in and Health behavior remain unverified.

## Build 4 — physical iPhone launch fix

- [x] Reproduced the installed build-3 failure on the connected iPhone (iOS 27.2.1). WebKit reported main-frame provisional navigation failure `-1005`; native server diagnostics showed `Rejected resource outside root` for bundled resources.
- [x] Canonicalized the bundle root and requested file using the same symlink/path normalization before the containment check. Physical iOS `/var` versus `/private/var` aliases no longer reject the bundled page; paths and symlinks outside the root remain blocked.
- [x] Local HTTP responses send a final TCP message and await peer closure, with bounded request lifetimes. Added native opening/error/retry UI, a render acknowledgement, navigation/process-failure handling and a launch timeout. No storage is deleted, no remote content replaces the bundled interface, and account verification stays in place.
- [x] Installed the Release-configured development-signed fix on the connected iPhone. The account holder confirmed **“Yes, it opens now”** after the corrected path handling was installed. The earlier fallback-only build showed the visible error rather than white, separating recovery UI from the underlying path fix.
- [x] Real TCP regression executable covers an aliased root, rejection of a symlink escape, concurrent exact-byte HTML/large-asset transfers, HEAD, 404 and a slow reader that receives complete bytes before EOF. JavaScript suite: 301 tests across 44 files.
- [x] Final archive `/tmp/trainkit-release/Trainkit-build4.xcarchive` is version `0.1.0` (`4`); its bundled HTML matches the prepared interface. Installed and launched this archive on the connected iPhone after the user-confirmed fix. A subsequent device Console message, **Training interface rendered**, confirms the bundled interface reached its render acknowledgement.
- [x] Build 4 uploaded successfully; `/tmp/trainkit-ios-build4-upload.log` reports `Uploaded Trainkit` and `EXPORT SUCCEEDED`. Existing native identity, private-storage and Health journal regression executables pass.
- [x] Apple processing completed for build 4 (`9adfd8db-8380-403b-84e9-60b5211aad7f`). On 5 December 2026, the account holder explicitly affirmed “None of the algorithms mentioned above” for `0.1.0` (`4`); submitted the approved response.
- [x] Saved testing notes and added build 4 to the existing **Trainkit Internal** group (1 tester). Apple displays **Testing**, expires in 90 days. No new testers invited. TestFlight installation of build 4 is separate from the development-signed archive installed during debugging.

## Health batch rejection — production backend repair

- [x] The physical iPhone retained its failed batch durably. Metadata-only diagnostics confirmed that its payload passed the server validator and size limit; production logs showed repeated conditional-write conflicts returning `503`, rather than a rejected Health record.
- [x] Private Blob reads now request identity encoding so the ETag used by conditional writes is not changed by HTTP compression. Atomic compare-and-swap, per-account isolation, consent/revocation checks and idempotent acknowledgements remain enforced. Safe failure diagnostics exclude tokens, account/sample identifiers, values, paths and upstream exception messages.
- [x] Regression coverage simulates a compressed representation ETag after the first successful batch. Removing the identity header causes the new regression to fail; restoring it passes. The complete JavaScript suite passes: **303 tests across 44 files**; TypeScript and production build pass.
- [x] Backend commit `ede0f4ad1a7795793e6291f77c6ddb750674f7a6` deployed to Vercel production (`dpl_J6P5X3NS8AjBGtK4B28jpyoom1zU`, **READY**, `https://trainkit.dev`). Relaunching the installed build resumed the exact queued batch without resetting consent, deleting data or reinstalling.
- [x] Subsequent physical-device journal checks showed acknowledgements advancing through the initial history. The final check had no pending batch and persisted checkpoints for workouts, sleep, resting heart rate and SDNN. Diagnostic copies were deleted immediately after reporting counts/checkpoint types only; no Health values are retained in this repository.

This establishes a real authenticated upload to the production backend and native checkpoint advancement. It does not establish sign-out/account-switch behavior, deletion propagation, system-scheduled background delivery, or that the full snapshot has appeared in the web interface; those checks remain separate. Snapshot downloads correctly reject a revision that changes during an active upload rather than applying mixed pages.

## Build 5 — mobile UX and Health history

### Prepared locally

- [x] Four main mobile tabs; persistent settings entry; workout-first Today and day agenda with complete workout labels.
- [x] Chart-first Progress with consistent sport filtering; focused availability, adjustments, toolkit and connection screens.
- [x] Short activity entry, discard protection, valid continuation defaults and hours/minutes preferences.
- [x] One-step scheduled-activity recording preserves partial completion, existing matches and instructor-reviewed skill progression.
- [x] Combined JavaScript tests: 331 across 47 files; production build, Release Simulator build, Health journal/scan and bundle-server regressions pass.
- [x] 320 px and 393 px layout and core interactions verified with isolated synthetic records; no page overflow. Discard protection, saving, partial recording, filtering and focused planning/toolkit screens exercised.
- [x] Signed archive `/tmp/trainkit-release/Trainkit-build5-final.xcarchive` is version `0.1.0` (`5`); bundled HTML matches the final prepared assets. Archive log `/tmp/trainkit-ios-build5-final-archive.log` reports `ARCHIVE SUCCEEDED`.
- [x] Upload log `/tmp/trainkit-ios-build5-upload.log` reports `Uploaded Trainkit` and `EXPORT SUCCEEDED`; Apple lists build 5 as **Processing**. The SDK 27 requirement shown in the upload warning starts April 2027 and did not block this upload.
- [x] Final combined source `0fa27fdc2b2764cbcf0af571ddcf0e0a400c01f4` deployed to Vercel production (`dpl_2gV22TGroG6GssHkjXpE7RovMufY`, **READY**, `https://trainkit.dev`).

### Credentials or legal confirmation

- [x] User signed into App Store Connect and explicitly authorized combining the concurrent HealthKit fixes in this beta on 5 December 2026.
- [ ] Build 5 export-compliance response affirmed by the account holder if Apple requests it.

### Post-upload verification

- [x] Apple processing completed for build 5 (`3c97550e-e2c8-43da-a2f8-91e4fdd3cdb7`); build-specific testing notes saved. Apple requests export compliance before adding a group.
- [ ] Existing Trainkit Internal group associated after compliance.
- [ ] Physical TestFlight install and account/Health/Calendar smoke tests complete.


## Export-compliance metadata — 6 December 2026

- [x] Prepared Boolean `ITSAppUsesNonExemptEncryption = false` in the source Info.plist. It describes the same encryption implementation covered by the account holder’s prior affirmations, which were explicitly scoped to builds 1, 3 and 4: Apple-provided HTTPS, Keychain and WKWebView Web Crypto, with no separately bundled encryption implementation. This source preparation does **not** record approval for build 5 or a future upload; release ownership must obtain the holder’s direct affirmation before submitting an applicable declaration. The current code still uses Web Crypto for PBKDF2/AES-GCM encrypted backups; `false` does not mean that the app has no encryption.
- [x] Checked Apple's current [key documentation](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption) and [export guidance](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations). No Apple-issued documentation code is added.
- [x] Source plist passes `plutil -lint`. An unsigned Release device build succeeds (`/tmp/trainkit-encryption-plist-build.log`); the built app plist contains the Boolean `false`. This verification build was not uploaded.
- [ ] Verify the next distribution archive contains this Boolean before uploading it. Reassess classification whenever cryptography or dependencies change; this is not a blanket declaration for changed encryption behavior.

The already uploaded build 5 predates this key and is unchanged. Its pending App Store Connect questionnaire cannot be cleared by editing the local plist; release ownership and the existing build-5 compliance/group steps remain in the UI release chat. A new upload needs a new build number.

## Build 6 — screen-by-screen QA and UX corrections, 6 December 2026

### Prepared locally

- [x] Screen-by-screen Safari audit with a disposable synthetic scope; coverage and limits in `docs/VERIFICATION.md` (6 December section).
- [x] Fixed empty-week enrollment, week continuity between Calendar/Fit my week, visible adjustment dates, consistent draft guards (including continuation buttons and settings shortcuts), dialog interaction/focus while discarding, toolkit page headings, fueling form reset, and current-date refresh after midnight/foreground.
- [x] Improved secondary-text contrast and minimum label size; adaptive mobile header for enlarged text; sidebar caption wraps. 320/393 px main layouts, iPad/desktop layout and 150% text stress check inspected.
- [x] 332 JavaScript tests across 47 suites, TypeScript/production build, native bundle server, Health journal, identity and private WebKit regression checks pass.
- [x] Version `0.1.0` (`6`); source uses the existing exempt-encryption metadata and unchanged cryptographic implementation. No new Health/Calendar permissions, SDKs, analytics or advertising.
- [x] Final signed archive `/tmp/trainkit-release/Trainkit-build6-final.xcarchive`; `/tmp/trainkit-ios-build6-final-archive.log` reports `ARCHIVE SUCCEEDED`. All 9 prepared web files match byte-for-byte; production account gate retained and synthetic harness strings/service worker absent.
- [x] Distribution IPA `ios/build/releases/0.1.0-6/Trainkit.ipa` matches the prepared assets. Verified version/build, Boolean `ITSAppUsesNonExemptEncryption=false`, Team/App ID, HealthKit/background entitlements and distribution `get-task-allow=false`.
- [x] Final Release Simulator build launches the welcome gate and native email form. Malformed email produces accessible “Identifier is invalid.” feedback. No real account credentials entered.
- [x] Development-signed archive installed on the connected iPhone and process launch succeeded. This is distinct from a TestFlight install or a visual/device-service smoke test. Mirroring subsequently reported “iPhone in Use”; no screen success is claimed.
- [x] Upload succeeded: `/tmp/trainkit-ios-build6-upload.log` reports `Uploaded Trainkit` and `EXPORT SUCCEEDED`. Apple warns about the SDK 27 requirement beginning April 2027; it does not block this upload.
- [x] Current production dependency audit: no high/critical advisories; the same two moderate transitive `standardwebhooks`/`@stablelib/ed25519` findings remain. Trainkit does not use webhook verification; no incompatible cryptography override was introduced.

### Credentials or legal confirmation

- Existing account-owned signing and App Store Connect session available. Preserve the authorized Trainkit Internal group and its existing tester; no new invitations requested.
- Any new Apple legal questionnaire remains for account-holder affirmation if requested. Do not reuse a build-specific questionnaire answer from another build.

### Post-upload verification

- [x] After the owner unlocked the Mac, Apple processing was verified complete for build 6 (`3566ee68-f17e-49ae-b191-05fdeb15497f`). Apple displayed Ready to Submit without a new compliance questionnaire. Saved build-specific What to Test notes, including explicit hardware-test limits.
- [x] Added build 6 to the existing **Trainkit Internal** group; group build table shows **0.1.0 (6) — Testing**, expires in 90 days, with the existing 1 tester. No additional testers invited. Verified in App Store Connect on 6 December 2026.
- [ ] Physical TestFlight install / account / Health / Calendar / VoiceOver smoke tests remain unverified. On 6 December 2026 the owner explicitly chose “Continue with simulator/browser QA” and “Finish TestFlight with hardware checks noted”; no further physical-device walkthrough was attempted.

## Build 7 — complete workout measurements and scientific analysis, 6 December 2026

### Prepared locally

- [x] Expanded native and XML/ZIP imports to heart-rate ranges, power, energy, steps/derived step rate, recorded speed, climbing/descent and running-form metrics. Historical reimport preserves annotations and fills available measurements on the same activity.
- [x] Unified measurement validation across cloud, native normalization, backup storage and analysis. Associated-sample enrichment retains acknowledged-anchor and account/cancellation boundaries.
- [x] Scientific audit documented in `research/science.md`; in-app methods link original research. Calories are device estimates; running step rate is an estimate from totals. Comparison groups require a matching recording source. Source selectors and honest coverage support interpretation. No new readiness, injury, threshold or fitness prediction model.
- [x] 341 JavaScript tests across 48 suites; TypeScript and production web build pass. Existing concurrent copy edits are preserved; wording assertions retain the same completion/confirmation semantics.
- [x] Version `0.1.0` (`7`); no new SDKs or cryptographic implementation. Health permission descriptions and consent copy list the expanded measurement types. Existing connections explicitly update Health access before backfill.
- [x] Signed Release archive `/tmp/trainkit-release/Trainkit-build7.xcarchive` and distribution IPA `ios/build/releases/0.1.0-7/Trainkit.ipa` verified: version/build, team, HealthKit, distribution `get-task-allow=false`, existing encryption flag, and all 9 prepared web files. Archive/export logs `/tmp/trainkit-ios-build7-{archive,export}.log`.
- [x] Expanded backend deployed to production `dpl_EBKM5TsFnPMwb3ZKndxYXCmAoFep`, READY at `https://trainkit.dev`. Source manifest SHA-256 `e50a89f0dc215991d4ad81b8dc261076e6082aa65b1c0345115e3e0d44e37bf9`; fixed source snapshot `/tmp/trainkit-release7-source` keeps backend/native inputs aligned while other copy edits continue. Public bundle contains methods/source controls; unsigned GET/POST/DELETE on `/api/health` return 401/no-store.

### Credentials or legal confirmation

- Use the existing signing team `B39Q295P7G` and Trainkit Internal group. No new tester invitations or public App Store submission requested.
- Preserve existing encryption metadata. Any new Apple legal questionnaire requires the account holder's affirmation of the actual declaration.

### Post-upload verification

- [x] Build 7 upload accepted (`Uploaded Trainkit`, `EXPORT SUCCEEDED`, `/tmp/trainkit-ios-build7-upload.log`); Apple processing completed, build ID `1e3b1e67-b601-492e-8a31-44e3a219bba7`, Ready to Submit with no new compliance questionnaire. The SDK 27 requirement shown in the warning begins April 2027 and did not block the upload.
- [x] Build 7 added to **Trainkit Internal** (existing 1 tester), build-specific testing notes saved, and group table verified **0.1.0 (7) — Testing**, expires in 90 days. No additional testers invited. Screenshot `ios/build/releases/0.1.0-7/testflight-testing.jpg`.
- [ ] Physical TestFlight installation, actual sensor values, new permissions and background delivery remain unverified; software/Simulator checks do not establish hardware accuracy.

- [x] Signed Release Simulator app installed and launched on iPhone 17 Pro / iOS 26.3; welcome/account gate visible. Source-filter interaction changed the synthetic average HR from 160 bpm (two sources) to 140 bpm (Watch A only). Five original-research links visible; 320 px view had no page overflow. Native journal, identity, private WebKit storage and real-TCP bundle server regressions pass.
- [x] Exact reviewed source and per-file hashes retained beside the IPA in ignored release artifacts (`reviewed-source.tar.gz`, `source-manifest.json`); no environment files, credentials or personal samples included. Later workspace copy edits are preserved and do not retroactively change this tested upload.

## iOS 27 launch regression

- [ ] Verify the new Release simulator cold launch and relaunch gate passes.
- [ ] Verify exported IPA's scene manifest, iOS 27 SDK and iOS 17 minimum deployment target.
- [ ] Install the next signed TestFlight build over the existing app on an iOS 27 device (do not uninstall). Open, terminate, reopen, background and resume. Confirm existing account-local records and settings remain; verify sign-in callback, Health foreground catch-up and optional notification opening. Physical launch remains unverified until a tester confirms.
