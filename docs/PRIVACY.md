# Privacy and data handling

Trainkit keeps personal training data in local app storage by default. There is no user account and no automatic cross-device synchronization. Browser and native installations use their own IndexedDB. Automatic local recovery points keep the latest saved state and up to nine older hourly versions; these are ordinary device storage, not encrypted against someone with access to the device, and do not protect against clearing storage or device loss.

## Health data

The website can import a user-selected Apple Health XML/ZIP snapshot locally in a worker. It stores supported normalized workouts and daily aggregates, not the source export or individual sleep/HRV samples. The native iPhone app also has an optional, read-only HealthKit connection for workouts, sleep, resting heart rate and HRV SDNN. After the user enables it, the app refreshes the last 365 days on open or foreground return; background delivery is not enabled. HealthKit reads and normalization occur on device. A browser visit cannot read HealthKit automatically.

HealthKit workout UUIDs are used for repeat-read identity while manual annotations are preserved. Daily heart metrics and sleep remain separated by source; missing readings remain missing. Apple does not tell an app whether read access was denied, so an empty result can mean denied/limited access or no samples. Previously read records remain until deleted. Stopping refresh does not revoke permission or erase imported records; review permissions in Apple Health settings. Deleting imported Health data removes imported workouts and metrics while preserving manual logs and plans.

Manual recovery observations may include fatigue, stress, soreness, sleep, mood, motivation, pain/location, illness, resting heart rate, HRV SDNN and notes. Race, fueling, equipment and personal-context records are also personal data. They remain local unless the user explicitly exports or transfers a backup.

## Backups and transfer

JSON backup and restore run locally. Optional encrypted file export encrypts the complete personal state with AES-256-GCM and a key derived locally using PBKDF2-SHA256. The passphrase is not stored or transmitted; losing it makes the backup unreadable. An encrypted file can be shared through the system share sheet, which receives ciphertext only. Restore presents a replacement review.

Optional encrypted device transfer is user-triggered: the user enters a pairing code, encrypts locally, and explicitly uploads or reads a version. The Vercel `/api/sync` endpoint stores ciphertext in private Blob storage. A random pairing code grants access to that ciphertext collection; keep it private and separate from the passphrase. The server does not receive the passphrase or plaintext. Uploads create immutable versions; a remote restore is reviewed as a replacement and changes from devices are not merged. This is not live sync. Users can explicitly delete cloud versions. Cloud versions are limited to 3 MB; encrypted file export supports larger backups.

Local recovery points are not passphrase encrypted. Clearing local data also clears local recovery history and pairing information, but does not delete remote encrypted versions; use **Delete cloud versions** for that. Browser backups stored in another service are then subject to that service's policies.

## Native calendars

Optional Apple Calendar access is requested explicitly through EventKit. The user chooses calendars and a date range. Imported availability retains busy dates/times without event titles. Reviewed exports add training descriptions, source links and linked fueling notes to the selected calendar; that calendar account may sync through its provider. The app does not modify or delete pre-existing events. Calendar export identifiers are stored locally to avoid repeats; reinstalling or losing that registry can affect deduplication. Google Calendar access uses file exchange, not an OAuth connection.

## Other network activity

The app must be downloaded from its host, and ordinary hosting/network metadata may be visible to the provider. Bundled plans and the local library do not require fetching their prescriptions. The web app's optional EXPL importer and the encrypted transfer endpoint make network requests only when the user invokes those features. The plan snapshot updater is a maintainer-side repository task. No analytics service is configured.

## Limits

Trainkit is not a medical device and does not diagnose, assess recovery, predict race performance or provide individualized medical advice. It displays recorded observations and scheduling proposals; it does not establish fitness, health outcomes, equivalence of workouts, or causation. Calendar `.ics` exchange is a file import/export flow, not live calendar access. Device transfer is explicit and encrypted, not automatic synchronization.
