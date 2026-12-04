# Privacy and data handling

Trainkit uses Clerk email accounts and verifies the session and primary email on the server before opening a training space. Clerk handles sign-in and account/session information; session verification sends an authenticated request to Trainkit's backend. Sign-in and revalidation require connectivity. Public production access does not require a Vercel account; previews may retain deployment protection.

Personal training state, local recovery history and saved pairing codes use separate IndexedDB keys for each account in a browser profile. Signing out locks access without deleting records. This separation is not encryption against someone with access to device/browser storage. Automatic local recovery keeps the latest saved state and up to nine older hourly versions and does not protect against clearing storage or device loss. No automatic cross-device synchronization is enabled.

Records saved before accounts have no verified account owner. They remain untouched in their old local keys and are never automatically assigned or uploaded. **Your data → Previous device data** reads the old training state only after an explicit prior-use confirmation and download action, producing a plain JSON backup. On shared devices, verify that those records are yours before downloading or importing them. Import requires the normal reviewed restore action; the export leaves the original records in place.

## Health data

The website can import a user-selected Apple Health XML/ZIP snapshot locally in a worker. It stores supported normalized workouts and daily aggregates, not the source export or individual sleep/HRV samples. A browser visit cannot read HealthKit automatically. The native companion contains a read-only HealthKit bridge, but its current bundled WKWebView cannot complete Clerk sign-in and keeps the training space locked. Native authentication and signed-device verification are required before enabling that flow.

The implemented HealthKit bridge uses workout UUIDs for repeat-read identity while preserving manual annotations. It is designed to refresh the last 365 days on open or foreground return, with no background delivery. Reads and normalization occur on device. Daily heart metrics and sleep remain separated by source; missing readings remain missing. Apple does not tell an app whether read access was denied, so an empty result can mean denied/limited access or no samples. Stopping refresh does not revoke system permissions or erase imported records. In the web app, deleting imported Health data removes imported workouts and metrics while preserving manual logs and plans.

Manual recovery observations may include fatigue, stress, soreness, sleep, mood, motivation, pain/location, illness, resting heart rate, HRV SDNN and notes. Race, fueling, equipment and personal-context records are also personal data. They remain local unless the user explicitly exports or transfers a backup.

## Backups and transfer

JSON backup and restore run locally. Optional encrypted file export encrypts the complete personal state with AES-256-GCM and a key derived locally using PBKDF2-SHA256. The passphrase is not stored or transmitted; losing it makes the backup unreadable. An encrypted file can be shared through the system share sheet, which receives ciphertext only. Restore presents a replacement review.

Optional encrypted device transfer is user-triggered: the user signs in with a verified email, supplies a pairing code, encrypts locally, and explicitly uploads or reads a version. The Vercel `/api/sync` endpoint requires the verified account session and pairing code, and stores ciphertext in private Blob storage under SHA-256 hashes of the user ID and pairing code. Knowing another account's pairing code does not grant access through your account. Keep the code private and separate from the passphrase. The server receives account identity and transfer metadata but not the passphrase or plaintext. Uploads create immutable versions; a remote restore is reviewed as a replacement and changes from devices are not merged. Users can explicitly delete versions within their account and pairing collection. Cloud versions are limited to 3 MB; encrypted file export supports larger backups.

Older cloud collections used a capability-only pairing namespace. They remain in that old namespace without automatic migration or an ownership claim by any new account; the current account API does not retrieve them.

Local recovery points and ordinary JSON backups are not passphrase encrypted. Clearing the current account's local data also clears its recovery history and pairing information in this browser. It does not erase another account's records, old unowned device records or remote encrypted versions; use **Delete cloud versions** separately for the current account's cloud collection. Exported backups stored in another service are subject to that service's policies.

## Native calendars

The native EventKit bridge is currently unavailable behind the locked native account gate. Its implemented flow requests access explicitly, selects calendars and a date range, and retains imported busy dates/times without event titles. Reviewed exports add training descriptions, source links and linked fueling notes to the selected calendar; that calendar account may sync through its provider. The bridge does not modify or delete pre-existing events. Local export identifiers avoid repeats; reinstalling or losing that registry can affect deduplication. Browser Apple/Google Calendar interoperability uses file exchange, not an OAuth connection.

## Other network activity

The app must be downloaded from its host, and ordinary hosting/network metadata may be visible to the provider. Clerk authentication and Trainkit session verification require network requests, including when the app revalidates a session. Bundled plans do not require fetching their prescriptions after account access is granted. The optional EXPL importer and encrypted transfer endpoint make feature requests when invoked. The plan snapshot updater is a maintainer-side repository task. No analytics service is configured.

## Limits

Trainkit is not a medical device and does not diagnose, assess recovery, predict race performance or provide individualized medical advice. It displays recorded observations and scheduling proposals; it does not establish fitness, health outcomes, equivalence of workouts, or causation. Calendar `.ics` exchange is a file import/export flow, not live calendar access. Device transfer is explicit and encrypted, not automatic synchronization.
