# Trainkit iPhone companion

This native iOS project bundles the React production `dist` output and contains read-only HealthKit and EventKit bridges. **The current WKWebView build cannot complete Clerk account sign-in. It shows a locked screen directing users to the web app and does not expose the training, HealthKit or Calendar flows.** Secure native authentication is required before those bridges are usable. Existing device storage is preserved.

Use the website in Safari or add it to the Home Screen for the supported iPhone email-account flow. Public production uses a verified Trainkit email account and does not require Vercel sign-in; preview deployment protection is separate. Login and session revalidation require connectivity. The native app loads bundled assets, not a remote website inside a privileged web view, and has no Capacitor dependency.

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

Select an iPhone simulator and run to inspect the native shell and its account-lock guidance. `prepare-ios.mjs` copies `dist` into `ios/Trainkit/Web` and regenerates the Xcode project. Re-run it after web changes. Generated web resources, derived data, and user-specific Xcode settings are ignored by `ios/.gitignore`. Configuring web Clerk keys alone does not add native authentication support.

For a physical iPhone, use your own unique bundle identifier in `ios/project.yml`, regenerate, choose your Apple Developer signing team in Xcode, and enable HealthKit for that identifier/profile. The current bundle identifier `app.trainkit.companion` is a local project configuration, not a registered identifier or signed distribution. No team, provisioning profile, credentials, signing keys, App Store record, or TestFlight build is supplied.

## HealthKit behavior

The following describes the implemented bridge, which remains inaccessible behind the current native account gate. After native authentication is implemented, the intended **Your data → Apple Health connection → Enable Apple Health** flow requests only read access to workouts, sleep analysis, resting heart rate, and heart-rate variability SDNN. It never writes Health samples. The usage description explains the data and its purpose before the system permission sheet.

Once enabled, opening or returning to the foreground reads the last 365 days. There is no background delivery. Running, cycling, and swimming workout UUIDs provide stable refresh identities. Refresh updates measured fields while preserving user effort, intent, notes, and benchmark annotations. RHR and SDNN are aggregated by civil date and source bundle; sleep stages are unioned per source, nearby overnight stages use their wake date, and awake gaps are excluded. Separate sources are never summed together. No sample produces no observation, rather than a zero value. The most recent 50,000 samples per Health type are queried; a truncated query returns a warning.

Apple does not reveal whether read permission was denied. Empty results therefore say that data may be missing, limited, or denied. Review access in Apple Health → profile → Apps → Trainkit. Previously read data stays available if permissions are revoked. Refresh merges readable records and does not infer deletions from missing results. Stopping refresh does not revoke system permission or delete saved records. Deleting imported Health records in Trainkit also stops refresh.

## Storage and encrypted transfer

The native app serves only bundled assets from a stable `http://127.0.0.1:43127` origin, preserving WebKit IndexedDB, workers, and Web Crypto. It listens only on loopback. The browser service worker is excluded from this bundle and not registered in native mode. Earlier offline browsing/enrollment checks predate the account gate and do not demonstrate offline account access. Web login and session revalidation require connectivity; the native build remains locked until secure native sign-in exists.

In the signed-in web app, training state, recovery history and pairing codes are separated by account in IndexedDB. Recovery keeps the latest state and up to nine older hourly versions within a 25 MB history budget. Older history is dropped when needed; a quota failure retries with the newest version. Local records and recovery points are not encrypted and do not survive clearing storage or device loss. Clearing an account's data also clears its local history and pairing code, without affecting another account or the preserved records from before accounts.

Unowned legacy device records remain in their original keys. Their original owner can explicitly download a validated JSON backup through the web app's **Your data → Previous device data** when using the same browser storage, review ownership privately and import through reviewed restore. Nothing is assigned, uploaded or deleted automatically. Native WKWebView storage is separate from Safari storage; Safari cannot read an old native installation's records. Native recovery access needs the native-authentication follow-up.

**Encrypted file export** in the web app uses AES-256-GCM, a random 16-byte salt and 12-byte nonce, and PBKDF2-SHA256 with 310,000 iterations. The passphrase must have at least 12 characters. Import unlocks the file locally and presents a replacement review. The implemented native share bridge passes ciphertext to the system share sheet, but that flow is currently inaccessible behind the native account gate.

**Encrypted device transfer** in the web app requires an explicit action, a verified Clerk session and the account's 256-bit pairing code. The Vercel `/api/sync` endpoint stores ciphertext in private Blob storage under SHA-256 hashes of the verified user ID and pairing code. A pairing code alone no longer grants access. Sign into the same account on the other device and copy the code privately; the passphrase is never persisted or sent to the server. Each upload creates an immutable version up to 3 MB. Unlocking a remote version previews a replacement without automatic merging. Older capability-only cloud collections remain untouched in their old namespace, without automatic migration or account ownership claims. Native requests cannot pass authentication until native sign-in is implemented; a public production endpoint does not remove that requirement.

There is no automatic cloud upload, synchronization, merge or iCloud integration. Forgetting a pairing code locally does not delete remote versions; the web app's **Delete cloud versions** removes the current account and pairing collection. Keep the pairing code and passphrase securely: neither is recoverable by Trainkit.

The bundled app does not proxy arbitrary external training-plan URLs through the loopback server. Web-only `/api/expl` import needs the website's deployed backend. The app includes current bundled source and plan-version notes; those are static snapshots and do not update dynamically when a publisher changes a plan.

## Direct Apple Calendar integration

This implemented EventKit bridge is also inaccessible until native authentication is supported. Its intended **Your data → Apple Calendar connection** flow uses `NSCalendarsFullAccessUsageDescription`, because it reads chosen calendars and creates reviewed events. No access is requested on launch. Connect lists calendar names; the user chooses individual sources and up to 366 days (31 days initially). Only **Read selected busy time** reads event intervals. EventKit expands recurrences and resolves timezones. Free/cancelled events and the companion's own training exports are excluded. Raw event titles are never returned to React or saved; only hashed instance IDs, dates, and busy intervals enter planning state. Busy imports replace prior native blocks inside that range; existing .ics blocks and dates outside it remain.

For writing, select a writable destination and preview the exact planned dates, names, and times before **Confirm add to Apple Calendar**. Export includes complete source prescriptions, saved personal fueling notes, and planned strength prescriptions. A session without a confirmed time or known duration becomes an all-day placeholder. Exports are limited to 500 events per action. This is deliberate add-only export: events are identified by a stable `trainkit://calendar/session?id=…` URL and a protected local EventKit-identifier registry. Matching events in the destination's bounded date window or the device registry are skipped; existing events are never edited, moved, or deleted, including events created by Trainkit. An app reschedule therefore requires manually updating an already exported Calendar event. After reinstalling or changing destination calendars, review existing Calendar events before exporting again; local identifiers may no longer be available.

Calendar event notes become part of the destination calendar. Apple Calendar may sync that calendar through its configured account, so the user must choose an appropriate private calendar. There is no background calendar synchronization, Google OAuth connection, or direct Google Calendar API integration. Browser/Google interoperability remains the existing .ics file exchange. No calendar read or write was executed during automated QA: tests used synthetic mapping fixtures and unsigned compilation only. Before release, test permission refusal/revocation, multiple/read-only calendars, all-day/recurring/DST events, explicit preview, repeat-export deduplication, moved-event handling, and add-only behavior with an account-owned physical-device build.

Apple's [Accessing the event store](https://developer.apple.com/documentation/eventkit/accessing-the-event-store) and [Accessing Calendar using EventKit and EventKitUI](https://developer.apple.com/documentation/eventkit/accessing-calendar-using-eventkit-and-eventkitui) describe iOS 17+ access levels and usage descriptions. Full access is needed here to read selected calendars and deduplicate the app's prior exports; write-only access would not support those reads.

## Verification and remaining device checks

See [current verification notes](../docs/VERIFICATION.md) for dated evidence. Earlier unsigned Simulator compilation and a rendered training interface predate the email-account gate; they do not establish working native login, HealthKit access or offline account use today.

Before distribution, implement secure native account authentication, then configure signing/capabilities and verify on a physical iPhone: verified-email login, sign-out/account switching, storage isolation, full/partial/denied Health permissions, no samples, known workouts, source-separated sleep/RHR/SDNN, foreground refresh, repeat-read annotations, encrypted file share/import, account-scoped device transfer, and deletion/revocation. Check installation/upgrade persistence and recovery of old native records without automatic ownership assignment. App icon/store assets, privacy/support disclosures, signing, TestFlight and App Store review remain release work. No archive, signing, upload or publication is supplied by this project.

Official Apple references:

- [Authorizing access to health data](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data): permission per type; read denial is intentionally indistinguishable from no readable samples.
- [HealthKit data types](https://developer.apple.com/documentation/healthkit/data-types): supported workout/category/quantity types, including RHR and SDNN.
- [Resting heart rate](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/restingheartrate): estimates may be replaced as the day progresses.
- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research): health-data use and iCloud restrictions.
