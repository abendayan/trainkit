# Privacy and data handling

Trainkit is designed to keep personal training and health records in the browser where you use it. It has no account or health-data backend. Records are saved in that browser's IndexedDB; they are not synced to another device.

## Apple Health exports

Apple Health import is a manual snapshot, not a live HealthKit connection. The selected XML or ZIP is parsed locally in a Web Worker. Trainkit extracts supported running, cycling and swimming workouts, resting-heart-rate samples, asleep intervals and HRV SDNN samples, then stores normalized daily aggregates and import metadata in IndexedDB. It does not retain the raw export or individual sleep/HRV samples. Unsupported records may be skipped. The importer limits the compressed input to 250 MB, expanded XML to 500 MB, source records to two million and sleep records to 200,000.

Daily recovery check-ins may contain self-reported sleep, fatigue, stress, soreness, mood, motivation, pain/location, illness, resting heart rate, HRV SDNN and notes. These observations also stay in this browser and are included in your JSON backup. You can edit or delete individual check-ins from Recovery. Deleting the Health import removes imported sleep/HRV/RHR records and workouts while preserving manual check-ins.

Importing a file is a deliberate local action. Trainkit does not send the file or its parsed health records to its server or to EXPL.SPACE. The source XML remains under your control; keep it in Files if you need to reimport it.

## Network requests

The web app must be downloaded from its host, and a browser connection can expose ordinary network metadata to the hosting provider. The built-in EXPL schedules are bundled locally: browsing and starting them do not fetch plan JSON or transmit health data. The repository's optional maintenance updater retrieves public schedule JSON from `https://www.expl.space/resources/` to refresh the checked-in snapshot; that is a maintainer-initiated development task, not an in-app sync. No analytics service is configured in this app.

The main library contains global plan definitions. Plan enrollments, calendar changes, imported CSV schedules and workout logs are saved in the current browser's IndexedDB. The browser does not send those selections or personal schedules to plan publishers.

CSV schedule import is parsed locally in the browser. JSON backup is created locally and downloaded to your chosen location. If you put a backup in a cloud drive or share it, that storage or sharing service will handle the file under its own policies.

## Storage, backup and deletion

IndexedDB belongs to the browser profile on the current device. Clearing site data, using private browsing, browser cleanup or device storage pressure can remove it; Trainkit cannot recover deleted browser data. Use **Download JSON backup** regularly and store the file somewhere private. Backups contain your training and health records.

Restoring a backup replaces the current local Trainkit state after confirmation. The app offers controls to delete imported Health records or all personal data from this browser. You can also clear site data in browser settings. A separate backup remains until you delete it from wherever you stored it.

## Limits

Trainkit is not a medical device and does not diagnose, assess recovery or provide personalized medical advice. Its summaries show recorded data and do not establish fitness, health outcomes or causation. There is no automatic HealthKit access, wearable sync, server account, or cross-device synchronization.
