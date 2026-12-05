# Privacy and data handling

Trainkit uses Clerk email accounts and verifies the session and primary email on the server before opening a training space. Clerk handles sign-in and account/session information; session verification sends an authenticated request to Trainkit's backend. Sign-in and revalidation require connectivity. Public production access does not require a Vercel account; previews may retain deployment protection.

Personal training state, local recovery history and saved pairing codes use separate IndexedDB keys for each account in a browser profile. Signing out locks access without deleting records. This separation is not encryption against someone with access to device/browser storage. Automatic local recovery keeps the latest saved state and up to nine older hourly versions and does not protect against clearing storage or device loss. No automatic cross-device synchronization is enabled.

Records saved before accounts have no verified account owner. They remain untouched in their old local keys and are never automatically assigned or uploaded. **Your data → Previous device data** reads the old training state only after an explicit prior-use confirmation and download action, producing a plain JSON backup. On shared devices, verify that those records are yours before downloading or importing them. Import requires the normal reviewed restore action; the export leaves the original records in place.

## Health data

The website can import a user-selected Apple Health XML/ZIP snapshot locally in a worker. It stores supported normalized workouts and daily aggregates, not the source export or individual sleep/HRV samples. A browser visit cannot read HealthKit automatically.

The native iPhone companion now bundles the full React training interface and uses Clerk's native sign-in SDK for the same verified-email accounts as the website. Clerk credentials stay in the device Keychain. After the user accepts a separate Health sharing checkbox and Apple permission prompt, the app reads and automatically uploads supported running, cycling and swimming workouts, asleep intervals, resting heart rate and HRV SDNN to the user's private Trainkit cloud account. HealthKit access is read-only. Initial history covers 365 days; anchored queries track additions and deletions in batches. iOS background delivery is scheduled but not guaranteed: locked Health data, force-quit, connectivity or expired sign-in can delay uploads. Pending batches retry when access returns and when the app opens. An empty result can mean denied/limited read access or no samples.

The server stores raw supported samples in private Vercel Blob storage so another signed-in device can rebuild the same Progress and Recovery views. The service uses TLS and private storage encryption, but this is not end-to-end encryption: the service handles readable health records. Website reads use a stable, paginated snapshot before updating local analysis. Cloud-owned Health records are replaced on refresh; manual annotations and unrelated imports are preserved. Stopping uploads on one device neither deletes cloud records nor revokes Apple permissions. Deleting cloud Health data invalidates all device generations and requires a fresh opt-in on each device. It does not delete Apple Health data. The separate manual encrypted backup and device-transfer flows remain encrypted; this Health sync is a distinct, server-readable feature.

Manual recovery observations may include fatigue, stress, soreness, sleep, mood, motivation, pain/location, illness, resting heart rate, HRV SDNN and notes. Race, fueling, equipment and personal-context records are also personal data. They remain local unless the user explicitly exports or transfers a backup.

## Backups and transfer

JSON backup and restore run locally. Optional encrypted file export encrypts the complete personal state with AES-256-GCM and a key derived locally using PBKDF2-SHA256. The passphrase is not stored or transmitted; losing it makes the backup unreadable. An encrypted file can be shared through the system share sheet, which receives ciphertext only. Restore presents a replacement review.

Optional encrypted device transfer is user-triggered: the user signs in with a verified email, supplies a pairing code, encrypts locally, and explicitly uploads or reads a version. The Vercel `/api/sync` endpoint requires the verified account session and pairing code, and stores ciphertext in private Blob storage under SHA-256 hashes of the user ID and pairing code. Knowing another account's pairing code does not grant access through your account. Keep the code private and separate from the passphrase. The server receives account identity and transfer metadata but not the passphrase or plaintext. Uploads create immutable versions; a remote restore is reviewed as a replacement and changes from devices are not merged. Users can explicitly delete versions within their account and pairing collection. Cloud versions are limited to 3 MB; encrypted file export supports larger backups.

Older cloud collections used a capability-only pairing namespace. They remain in that old namespace without automatic migration or an ownership claim by any new account; the current account API does not retrieve them.

Local recovery points and ordinary JSON backups are not passphrase encrypted. Clearing the current account's local data also clears its recovery history and pairing information in this browser. It does not erase another account's records, old unowned device records or remote encrypted versions; use **Delete cloud versions** separately for the current account's cloud collection. Exported backups stored in another service are subject to that service's policies.

## Native calendars

The native EventKit bridge is available after native sign-in and requests access explicitly. Its flow selects calendars and a date range, and retains imported busy dates/times without event titles. Reviewed exports add training descriptions, source links and linked fueling notes to the selected calendar; that calendar account may sync through its provider. The bridge does not modify or delete pre-existing events. Local export identifiers avoid repeats; reinstalling or losing that registry can affect deduplication. Browser Apple/Google Calendar interoperability uses file exchange, not an OAuth connection.

## Other network activity

The app must be downloaded from its host, and ordinary hosting/network metadata may be visible to the provider. Clerk authentication and Trainkit session verification require network requests, including when the app revalidates a session. Native and web sessions access the same verified-email account. Native Health sync calls the authenticated health endpoint directly and sends supported samples in batches; account/session identity is checked on every request. Bundled plans do not require fetching their prescriptions after account access is granted. The optional EXPL importer and encrypted transfer endpoint make feature requests when invoked. The plan snapshot updater is a maintainer-side repository task. No ads, analytics, tracking or SDK telemetry are configured.

## Limits

Trainkit is not a medical device and does not diagnose, assess recovery, predict race performance or provide individualized medical advice. It displays recorded observations and scheduling proposals; it does not establish fitness, health outcomes, equivalence of workouts, or causation. Calendar `.ics` exchange is a file import/export flow, not live calendar access. Device transfer is explicit and encrypted, not automatic synchronization.
