# Trainkit iPhone companion

Automatic builds from `main`/`master` to the existing internal TestFlight group are configured in GitHub Actions. See [TestFlight CI setup](TESTFLIGHT_CI.md) for the required signing secrets and first-run verification.

This native iOS project bundles the full React training interface and includes native Clerk authentication plus read-only HealthKit and EventKit bridges. Native sign-in uses the same verified-email accounts as the website. Clerk credentials are held by its SDK in device-only Keychain storage. Login and session revalidation require connectivity. The app loads bundled assets, not a remote website inside a privileged web view, and has no Capacitor dependency.

## Build and run locally

Requirements: Xcode (tested with 26.3), an installed iOS Simulator runtime, Node/npm, and [XcodeGen](https://github.com/yonaskolb/XcodeGen). `project.yml` is the source for the generated, checked-in Xcode project.

From the repository root:

```sh
npm ci
npm run build
node scripts/prepare-ios.mjs
xcodebuild -project ios/Trainkit.xcodeproj -scheme Trainkit \
  -sdk iphonesimulator -configuration Release \
  -derivedDataPath /tmp/trainkit-ios-build \
  CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- \
  DEVELOPMENT_TEAM=B39Q295P7G CODE_SIGN_STYLE=Automatic build
open ios/Trainkit.xcodeproj
```

Select an iPhone simulator and run to inspect the bundled training interface. `prepare-ios.mjs` copies `dist` into `ios/Trainkit/Web` and regenerates the Xcode project. Re-run it after web changes. Generated web resources, derived data, and user-specific Xcode settings are ignored by `ios/.gitignore`. Native sign-in requires the production Clerk publishable key and Native API registration described in [NATIVE_AUTH.md](NATIVE_AUTH.md).

The signed Release Simulator build opens the native email sign-in field without fresh Clerk or Keychain errors. No credentials were entered, so this does not verify account login. The signed archive and App Store Connect IPA export previously succeeded for `app.trainkit.companion`, version 0.1.0 (1), Team/App Prefix `B39Q295P7G`. The App Store Connect app record **Trainkit: Endurance Planner** (Apple ID `6843380073`) has been created. After correcting the initial orientation and Health purpose-string validation errors, Apple accepted and processed version 0.1.0 (1). The account holder affirmed the exact export response on 5 December 2026. Trainkit Internal now contains the build with status Ready to Test and one explicitly authorized account-holder tester with status Invited. Manual distribution is enabled. Invitation acceptance, installation and physical-device testing remain unverified; no public App Store submission is claimed.

## HealthKit behavior

The **Your data → Apple Health** flow first requires a separate consent checkbox for automatic cloud upload, then requests Apple read access to workouts, their heart rate/power/energy/speed/elevation/cadence/running-form/swim measurements, sleep analysis, resting heart rate and HRV SDNN. It never writes Health samples. Supported workouts are running, cycling and swimming. New connections include all accessible workout history and the past year of recovery records. Existing connections use **Update Health access & measurements** to explicitly add measurement access and backfill older workouts. Anchored queries follow additions and deletions using batches of at most 200 objects; one foreground task automatically drains pages with durable round-robin progress. Tentative anchors are committed only after matching server acknowledgement, making retry batches idempotent. Cloud deletions invalidate the generation so stale device queues cannot restore deleted records.

iOS background delivery is enabled where available but is not guaranteed or continuously scheduled. Locked Health data, force-quitting, offline access and expired sign-in can delay updates. Pending work retries on connectivity, HealthKit delivery and foreground launch. Apple does not reveal whether read permission was denied; empty results can mean limited/denied access or no samples. **Stop uploads on this iPhone** pauses its future uploads while existing cloud records remain. **Delete cloud Health records** invalidates all device generations and requires fresh consent on each device; it does not delete Apple Health data or Health permissions. Sign-out stops sync and clears the previous account's pending queue.

The device journal is excluded from backup and protected until first unlock; Clerk credentials remain in Keychain. The server stores raw supported samples in private Vercel Blob storage for reaggregation on other devices. Transport uses TLS and storage is private/encrypted by the provider, but this is not end-to-end encryption: the service can read sample content. The web app fetches a stable paginated snapshot before updating local analysis, replacing only Health-owned workouts/metrics and preserving manual annotations. See [HEALTH_SYNC.md](HEALTH_SYNC.md) for implementation details and physical-device verification steps.

## Storage and encrypted transfer

The native app serves only bundled assets from a stable `http://127.0.0.1:43127` origin, preserving WebKit IndexedDB, workers, and Web Crypto. It listens only on loopback. The browser service worker is excluded from this bundle and not registered in native mode. Account login and session revalidation require connectivity.

In the signed-in web app, training state, recovery history and pairing codes are separated by account in IndexedDB. Recovery keeps the latest state and up to nine older hourly versions within a 25 MB history budget. Older history is dropped when needed; a quota failure retries with the newest version. Local records and recovery points are not encrypted and do not survive clearing storage or device loss. Clearing an account's data also clears its local history and pairing code, without affecting another account or the preserved records from before accounts.

Unowned legacy device records remain in their original keys. Their original owner can explicitly download a validated JSON backup through the web app's **Your data → Previous device data** when using the same browser storage, review ownership privately and import through reviewed restore. Nothing is assigned, uploaded or deleted automatically. Native WKWebView storage is separate from Safari storage; Safari cannot read an old native installation's records. Native recovery access needs the native-authentication follow-up.

**Encrypted file export** in the web app uses AES-256-GCM, a random 16-byte salt and 12-byte nonce, and PBKDF2-SHA256 with 310,000 iterations. The passphrase must have at least 12 characters. Import unlocks the file locally and presents a replacement review. The implemented native share bridge passes ciphertext to the system share sheet, but that flow is currently inaccessible behind the native account gate.

**Encrypted device transfer** in the web app requires an explicit action, a verified Clerk session and the account's 256-bit pairing code. The Vercel `/api/sync` endpoint stores ciphertext in private Blob storage under SHA-256 hashes of the verified user ID and pairing code. A pairing code alone no longer grants access. Sign into the same account on the other device and copy the code privately; the passphrase is never persisted or sent to the server. Each upload creates an immutable version up to 3 MB. Unlocking a remote version previews a replacement without automatic merging. Older capability-only cloud collections remain untouched in their old namespace, without automatic migration or account ownership claims. The native app shares the same authentication requirement and can request this service after sign-in.

Encrypted manual transfer remains explicit, end-to-end encrypted and separate from automatic Health sync. Forgetting a pairing code locally does not delete remote versions; the web app's **Delete cloud versions** removes the current account and pairing collection. Keep the pairing code and passphrase securely: neither is recoverable by Trainkit.

The bundled app does not proxy arbitrary external training-plan URLs through the loopback server. Web-only `/api/expl` import needs the website's deployed backend. The app includes current bundled source and plan-version notes; those are static snapshots and do not update dynamically when a publisher changes a plan.

## Direct Apple Calendar integration

This EventKit bridge is available after native sign-in. Its **Your data → Apple Calendar connection** flow uses `NSCalendarsFullAccessUsageDescription`, because it reads chosen calendars and creates reviewed events. No access is requested on launch. Connect lists calendar names; the user chooses individual sources and up to 366 days (31 days initially). Only **Read selected busy time** reads event intervals. EventKit expands recurrences and resolves timezones. Free/cancelled events and the companion's own training exports are excluded. Raw event titles are never returned to React or saved; only hashed instance IDs, dates, and busy intervals enter planning state. Busy imports replace prior native blocks inside that range; existing .ics blocks and dates outside it remain.

For writing, select a writable destination and preview the exact planned dates, names, and times before **Confirm add to Apple Calendar**. Export includes complete source prescriptions, saved personal fueling notes, and planned strength prescriptions. A session without a confirmed time or known duration becomes an all-day placeholder. Exports are limited to 500 events per action. This is deliberate add-only export: events are identified by a stable `trainkit://calendar/session?id=…` URL and a protected local EventKit-identifier registry. Matching events in the destination's bounded date window or the device registry are skipped; existing events are never edited, moved, or deleted, including events created by Trainkit. An app reschedule therefore requires manually updating an already exported Calendar event. After reinstalling or changing destination calendars, review existing Calendar events before exporting again; local identifiers may no longer be available.

Calendar event notes become part of the destination calendar. Apple Calendar may sync that calendar through its configured account, so the user must choose an appropriate private calendar. There is no background calendar synchronization, Google OAuth connection, or direct Google Calendar API integration. Browser/Google interoperability remains the existing .ics file exchange. No calendar read or write was executed during automated QA: tests used synthetic mapping fixtures and unsigned compilation only. Before release, test permission refusal/revocation, multiple/read-only calendars, all-day/recurring/DST events, explicit preview, repeat-export deduplication, moved-event handling, and add-only behavior with an account-owned physical-device build.

Apple's [Accessing the event store](https://developer.apple.com/documentation/eventkit/accessing-the-event-store) and [Accessing Calendar using EventKit and EventKitUI](https://developer.apple.com/documentation/eventkit/accessing-calendar-using-eventkit-and-eventkitui) describe iOS 17+ access levels and usage descriptions. Full access is needed here to read selected calendars and deduplicate the app's prior exports; write-only access would not support those reads.

## Verification and remaining device checks

See [current verification notes](../docs/VERIFICATION.md) for dated evidence. The signed Simulator build confirms that the native email field opens without fresh Clerk or Keychain errors, but no credentials were entered. Archive/export and App Store Connect record creation do not establish real account login or physical HealthKit access.

Before distribution, complete a real production native email sign-in and verify on a physical iPhone: verified-email login, sign-out/account switching, storage isolation, full/partial/denied Health permissions, no samples, known workouts, source-separated sleep/RHR/SDNN, foreground and background delivery, offline replay, repeat-read annotations, encrypted file share/import, account-scoped device transfer, and deletion/revocation. The internal TestFlight build is Ready to Test and the authorized account holder is Invited. No invitation acceptance, installation or physical-device test is claimed; public App Store submission remains outside this internal beta.

Official Apple references:

- [Authorizing access to health data](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data): permission per type; read denial is intentionally indistinguishable from no readable samples.
- [HealthKit data types](https://developer.apple.com/documentation/healthkit/data-types): supported workout/category/quantity types, including RHR and SDNN.
- [Resting heart rate](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/restingheartrate): estimates may be replaced as the day progresses.
- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research): health-data use and iCloud restrictions.

## Native launch regression check

The bundle server compares canonical root/file paths so physical iOS bundle aliases (`/var` and `/private/var`) do not reject valid assets. It retains the containment check for files outside the bundle. The native launch panel stays visible until the web interface renders and offers retry on navigation, script or process failure; retry preserves training data.

Run the real loopback TCP checks on macOS:

```sh
swiftc ios/Trainkit/BundleServer.swift ios/Tests/BundleServerChecks.swift -o /tmp/trainkit-bundle-server-checks
/tmp/trainkit-bundle-server-checks
```
