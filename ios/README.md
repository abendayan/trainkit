# Trainkit iPhone companion

This is a real native iOS app, with a read-only HealthKit bridge and the same React application built for the Vercel website. It bundles the production `dist` output. It does not load a remote website inside a privileged web view, and it has no Capacitor or third-party native dependency.

## Build and run locally

Requirements: Xcode (tested with 26.3), an installed iOS Simulator runtime, Node/npm, and [XcodeGen](https://github.com/yonaskolb/XcodeGen). `project.yml` is the source for the generated, checked-in Xcode project.

From the repository root:

```sh
npm ci
npm run build
node scripts/prepare-ios.mjs
xcodebuild -project ios/Trainkit.xcodeproj -scheme Trainkit \
  -sdk iphonesimulator -configuration Debug \
  -derivedDataPath /tmp/trainkit-ios-build CODE_SIGNING_ALLOWED=NO build
open ios/Trainkit.xcodeproj
```

Select an iPhone simulator and run. `prepare-ios.mjs` copies `dist` into `ios/Trainkit/Web` and regenerates the Xcode project. Re-run it after web changes. Generated web resources, derived data, and user-specific Xcode settings are ignored by `ios/.gitignore`.

For a physical iPhone, use your own unique bundle identifier in `ios/project.yml`, regenerate, choose your Apple Developer signing team in Xcode, and enable HealthKit for that identifier/profile. The current bundle identifier `app.trainkit.companion` is a local project configuration, not a registered identifier or signed distribution. No team, provisioning profile, credentials, signing keys, App Store record, or TestFlight build is supplied.

## HealthKit behavior

In **Your data → Apple Health connection**, tap **Enable Apple Health**. The app requests only read access to workouts, sleep analysis, resting heart rate, and heart-rate variability SDNN. It never writes Health samples. The usage description explains the data and its purpose before the system permission sheet.

Once enabled, opening or returning to the foreground reads the last 365 days. There is no background delivery. Running, cycling, and swimming workout UUIDs provide stable refresh identities. Refresh updates measured fields while preserving user effort, intent, notes, and benchmark annotations. RHR and SDNN are aggregated by civil date and source bundle; sleep stages are unioned per source, nearby overnight stages use their wake date, and awake gaps are excluded. Separate sources are never summed together. No sample produces no observation, rather than a zero value. The most recent 50,000 samples per Health type are queried; a truncated query returns a warning.

Apple does not reveal whether read permission was denied. Empty results therefore say that data may be missing, limited, or denied. Review access in Apple Health → profile → Apps → Trainkit. Previously read data stays available if permissions are revoked. Refresh merges readable records and does not infer deletions from missing results. Stopping refresh does not revoke system permission or delete saved records. Deleting imported Health records in Trainkit also stops refresh.

## Storage and encrypted transfer

The native app serves only bundled assets from a stable `http://127.0.0.1:43127` origin, preserving WebKit IndexedDB, workers, and Web Crypto. It listens only on loopback. The browser service worker is excluded from this bundle and not registered in native mode, preventing a stale cached website from surviving an app update. A server-offline reload, bundled-plan browsing and offline enrollment persistence passed in macOS Safari. Physical-iPhone offline behavior still needs verification; the in-app browser failed this check.

Health reads stay local. Local recovery points keep the latest state and up to nine older hourly versions, within a 25 MB history budget. Older history is dropped when needed; a quota failure retries once with only the newest version. Failure to save is surfaced with an encrypted-export action rather than silently claiming recovery is available. These recovery points use ordinary on-device IndexedDB storage; they are not passphrase encrypted and do not survive clearing app storage or losing a device. Before a reviewed restore, a recovery point preserves the preceding state. Clearing local data also clears recovery history and the saved cloud pairing code.

**Encrypted file export** uses AES-256-GCM, a random 16-byte salt and 12-byte nonce, and PBKDF2-SHA256 with 310,000 iterations. The passphrase must have at least 12 characters. The native share sheet receives only ciphertext. Importing an encrypted file unlocks it locally and presents a replacement review before restore.

**Encrypted device transfer** is optional and runs only after an explicit upload/read action. It uses the Vercel `/api/sync` endpoint, backed by private Blob storage. Native requests use `https://trainkit-gamma.vercel.app/api/sync`; changing the deployed host requires changing `src/features/connections/cloud.ts` and the native CSP in `BundleServer.swift`. Native cross-origin requests omit cookies; same-origin browser requests can use the existing deployment authentication session. Redirects are rejected. A protected deployment may still block native access until a suitable public endpoint or native authentication flow is configured. The 256-bit random pairing code is a bearer capability for the ciphertext collection and is stored separately from AppState. It must be copied privately to the other device. The encryption passphrase is never persisted or sent to the server. Each upload creates an immutable version. Unlocking a remote version previews a replacement; it does not silently merge another device's changes. Cloud backups are limited to 3 MB. Offline, missing-storage configuration, protection/authorization failures, and damaged ciphertext produce actionable errors without replacing local data.

There is no automatic cross-device synchronization or iCloud integration. Apple [App Review Guideline 5.1.3(ii)](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research) prohibits apps from storing personal health information in iCloud. User-requested encrypted Vercel transfer supplies the private device-transfer path instead. Forgetting a pairing code locally does not delete remote versions; **Delete cloud versions** does. Keep the pairing code and passphrase securely: neither is recoverable by Trainkit.

The bundled app does not proxy arbitrary external training-plan URLs through the loopback server. Web-only `/api/expl` import needs the website's deployed backend. The app includes current bundled source and plan-version notes; those are static snapshots and do not update dynamically when a publisher changes a plan.

## Direct Apple Calendar integration

**Your data → Apple Calendar connection** supports explicit EventKit access in the native companion. The system full-access request uses `NSCalendarsFullAccessUsageDescription`, because this feature both reads chosen calendars and creates reviewed events. No access is requested on launch. Connect to list calendar names, choose source calendars individually, and choose a date range of up to 366 days (31 days initially). Only clicking **Read selected busy time** reads their event intervals. EventKit expands recurrences and resolves timezones. Free/cancelled events and the companion's own exported training events are excluded. Raw event titles are never returned to React or saved; only hashed instance IDs, dates, and busy intervals enter planning state. Busy imports replace prior native blocks inside that range; existing .ics blocks and dates outside the range remain.

For writing, select a writable destination and preview the exact planned dates, names, and times before **Confirm add to Apple Calendar**. Export includes complete source prescriptions, saved personal fueling notes, and planned strength prescriptions. A session without a confirmed time or known duration becomes an all-day placeholder. Exports are limited to 500 events per action. This is deliberate add-only export: events are identified by a stable `trainkit://calendar/session?id=…` URL and a protected local EventKit-identifier registry. Matching events in the destination's bounded date window or the device registry are skipped; existing events are never edited, moved, or deleted, including events created by Trainkit. An app reschedule therefore requires manually updating an already exported Calendar event. After reinstalling or changing destination calendars, review existing Calendar events before exporting again; local identifiers may no longer be available.

Calendar event notes become part of the destination calendar. Apple Calendar may sync that calendar through its configured account, so the user must choose an appropriate private calendar. There is no background calendar synchronization, Google OAuth connection, or direct Google Calendar API integration. Browser/Google interoperability remains the existing .ics file exchange. No calendar read or write was executed during automated QA: tests used synthetic mapping fixtures and unsigned compilation only. Before release, test permission refusal/revocation, multiple/read-only calendars, all-day/recurring/DST events, explicit preview, repeat-export deduplication, moved-event handling, and add-only behavior with an account-owned physical-device build.

Apple's [Accessing the event store](https://developer.apple.com/documentation/eventkit/accessing-the-event-store) and [Accessing Calendar using EventKit and EventKitUI](https://developer.apple.com/documentation/eventkit/accessing-calendar-using-eventkit-and-eventkitui) describe iOS 17+ access levels and usage descriptions. Full access is needed here to read selected calendars and deduplicate the app's prior exports; write-only access would not support those reads.

## Verification and remaining device checks

Verified locally on 2026-12-04:

- Production React build and TypeScript checks passed.
- Unsigned iOS Simulator build passed with Xcode 26.3.
- The built app was installed and launched on iPhone 17 Pro Simulator; the bundled React interface rendered successfully.
- Connection tests cover UUID deduplication, annotation preservation, cross-midnight sleep union/source separation, missing-vs-zero readings, validation, authenticated backup encryption/tamper rejection, recovery version restore, and two-device encrypted-transfer fixtures.

Simulator compilation and a rendered app are not proof of real HealthKit access. Before distribution, the account owner must configure signing/capabilities and verify on a physical iPhone: full/partial/denied permission, no samples, known running/cycling/swimming samples, source-separated sleep/RHR/SDNN, relaunch/foreground refresh, annotations after repeat reads, offline use, encrypted file share/import, two-device transfer against the deployed endpoint, and deletion/revocation. Check fresh installation and upgrade persistence. App icon/store assets, account-owned privacy/support disclosures, signing, TestFlight, physical-device testing, and App Store review remain release work. No archive, signing, upload, or publication was performed.

Official Apple references:

- [Authorizing access to health data](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data): permission per type; read denial is intentionally indistinguishable from no readable samples.
- [HealthKit data types](https://developer.apple.com/documentation/healthkit/data-types): supported workout/category/quantity types, including RHR and SDNN.
- [Resting heart rate](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/restingheartrate): estimates may be replaced as the day progresses.
- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research): health-data use and iCloud restrictions.
