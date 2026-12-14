# Native Apple Health sync

`HealthSync.shared.start()` is called synchronously from app launch. It restores
HealthKit observers independently of WebKit. Native Clerk refreshes and verifies
the account before every authenticated request to `https://trainkit.dev/api/health`.
An account change or sign-out stops observers, cancels work and removes the local
account's consent, pending sample payload and anchors.

Apple's read permission and Trainkit's cloud-sharing consent are separate. Only
the explicit `enableHealthSync` action creates cloud consent. New connections read
all accessible running/cycling/swimming workout history and the previous 365 days
of sleep, resting heart rate and HRV. Each type retains its predicate while anchored
queries follow additions and deletions. Optional workout statistics come from
HealthKit's workout statistics, with associated-sample queries for older recordings
that lack cached statistics. When a metric group is completely missing, the reader
also checks fully contained samples from the workout's own source, provided there
is no overlapping workout from that source. Discrete measurements can also use
an exact local HealthKit device identifier if the workout is isolated on that
device and exactly one source contributes. It never guesses a device from its
model or combines sources for this fallback. Loose samples do not change distance.
Supported values include heart-rate average/minimum/maximum, running/cycling
average and maximum power, recorded speed, active and resting energy, steps,
cycling cadence, running stride length/ground contact time/vertical oscillation,
distance and swim stroke count. Recorded metadata supplies climbing, descent and
pool length. Running cadence is steps divided by active workout minutes. Missing
or unshared values stay absent; averages are not converted into FTP, CSS,
interval records or fitness estimates. Permission-limited and empty associated
queries retain the other measurements; transient errors retry the whole page
without advancing its checkpoint. Cancellation and account changes discard
unfinished enrichment before any upload or anchor commit.

XML/ZIP imports read the same supported statistics and metadata. Standalone
measurement Records are matched only to the same source name and a fully
contained workout time window; duplicate samples are ignored, discrete values
are weighted by sample duration, and explicit workout statistics take priority.
Reimporting an existing workout enriches its measurements and preserves notes,
intent, RPE and benchmark labels. Original sample series and GPS routes are not retained by that XML/ZIP import or the automatic aggregate cloud feed. In the native app, edit an individual synced workout and choose **Read original Apple Health samples** to review and locally save associated quantity series, including condensed samples expanded to individual time intervals. Optionally select its exact GPS route. Standalone discrete readings require an isolated source/device window; ambiguous multi-source series and multiple routes are withheld. Native raw tracks are not uploaded by the background Health sync. The initial raw-track storage and point limits apply; oversized tracks are rejected rather than silently shortened. The analysis displays every supported metric with coverage, totals or
duration-weighted workout averages, and ranges. Duplicate exclusions apply.

Older connections keep their existing read/upload scope until the explicit
**Update Health access & measurements** action. It reviews Apple read permissions,
enables workout statistics and backfills accessible older workouts. An already
queued payload is replayed unchanged before its workout anchor is restarted.
Only the workout checkpoint is reset; consent, recovery anchors, annotations and
existing records are retained. Reader version 2 also schedules this backfill
once for connections already opted into workout metrics. Older connections without
metric consent still require the explicit Update Health access action. The backend permits filling previously missing
distance and enriching optional statistics on the same immutable sample UUID,
while rejecting changes to known base contents and conflicting known distance.
Unsupported or malformed/out-of-range samples are omitted and counted in the
native status's `skippedSamples`; their values are never logged.

Each query reads at most 200 objects (20 for workouts, whose metrics may require additional queries). A tentative anchor, tombstones, sequence and
batch ID are written atomically before upload. Only a matching server
acknowledgement commits the anchor. A crash/offline failure therefore replays the
same idempotent batch. Server generation and consent checks prevent pending
batches from recreating data after cloud deletion or consent revocation.

The journal lives in Application Support/HealthSync, with backup exclusion on
both directory and file, and `NSFileProtectionCompleteUntilFirstUserAuthentication`.
It can be accessed after the first device unlock, including later locked periods;
HealthKit itself may still deny access while locked. An unreadable/corrupt journal
fails closed instead of resetting an anchor. Tokens are obtained from native
Clerk's device-only Keychain credentials and are not stored in this journal.

A separate recent-workout lane starts at the later of the existing consented history boundary and seven days before its first use. Its date predicate remains fixed and its own anchor follows new changes. Each automatic wake and foreground resume prioritizes that lane ahead of the historic round-robin cursor; an already persisted unacknowledged payload must replay first. Workout pages are enriched newest-first within the page, not by assuming that HealthKit orders anchored results by workout date. The server deduplicates immutable UUIDs and gives tombstones precedence. Existing consent, historic checkpoints and queued batches survive upgrades.

A durable round-robin scan records unfinished types and the next type cursor.
Completion is committed with the acknowledged anchor, including skipped/empty
pages. One owned task drains successive slices while the app is foregrounded;
the background watchdog starts counting only after it leaves the foreground.
Errors preserve the queue and use backoff rather than immediately restarting.
Native progress distinguishes history completion from a single batch's upload.

Sync uses bounded native URLSession requests within iOS background execution time.
Observer completion handlers are drained on success, error, cancellation, logout,
expiration and a watchdog. Pending work retries on connectivity changes, unlock,
the next HealthKit delivery and foreground launch. A suspended/force-quit app has
no continuous timer or exact-delivery guarantee. Turning sharing off stops local
work immediately; offline server revocation/deletion remains queued for the same
account. Deleting cloud Health does not delete Apple Health data or the training
plan.

The web interface uses one account-fenced snapshot reader shared by manual and
automatic refresh. Native status polling and a completion event refresh analysis automatically when the recent lane is acknowledged, even if historical backfill continues. On older native builds, downloads still wait for the existing import-completion signal. Racing or failed
downloads retry with delays while retaining prior records. Sequence-only and
no-op batch acknowledgements save durable sender checkpoints without changing the
record snapshot revision, so they cannot starve pagination. Real record changes
still invalidate stale pages. Sport measurements display actual recorded values,
source names, coverage, and explicit missing states with 20-row pagination.

## Validation

Run the portable checkpoint checks:

```sh
swiftc ios/Trainkit/HealthSyncJournal.swift ios/Tests/HealthSyncJournalChecks.swift -o /tmp/trainkit-health-journal-checks
/tmp/trainkit-health-journal-checks
```

The simulator build verifies compilation, not HealthKit background delivery.
Before TestFlight release, validate on a signed physical iPhone:

1. Sign in, enable cloud sharing, grant some/all Health read types, and confirm the
   same source samples arrive in the cloud and another signed-in device.
2. Compare a third-party running workout (including one with standalone quantity
   samples) against Apple Health for heart rate, power, cadence, energy and form.
   Confirm previously synced workouts are enriched in place after an upgrade;
   overlapping workouts, ambiguous sources, or denied permissions do not invent
   measurements. Use Update Health access to retry after changing permissions.
3. Deny one/all types and confirm the UI reports unknown read access or empty
   data, without claiming Apple permission was granted.
4. Add/delete a workout, sleep interval and recovery reading in Health while
   Trainkit is backgrounded. Confirm updates/tombstones after iOS delivery. With an unfinished history import, record a new workout, reopen Trainkit without tapping Sync now, and verify it appears before the old history finishes. Test a second workout during backfill and a failed background registration followed by foreground resume.
5. Go offline, add data, terminate/relaunch, reconnect and verify durable replay
   without duplicate totals. Lock/unlock and confirm catch-up after unavailable
   Health data becomes readable.
6. Disable sharing or sign out while a batch is in flight. Sign in to another
   account and verify no previous account's samples upload to it.
7. Delete cloud Health while another device has a queued batch. Confirm the old
   generation is rejected and sharing requires a new explicit opt-in.

Apple references: [observer lifecycle and device-only background verification](https://developer.apple.com/documentation/healthkit/executing-observer-queries),
[completion handler requirements](https://developer.apple.com/documentation/healthkit/hkobserverquerycompletionhandler),
[background-delivery entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.healthkit.background-delivery),
and [locked Health data](https://developer.apple.com/documentation/healthkit/protecting-user-privacy).

## Native detail reader v2

The native raw-track reader preserves actual HealthKit workout start/end, lap and segment intervals, legacy lap endpoints, markers, pause/resume events, and same-sport activity-part intervals with source statistics when available. Event-only recordings are supported. Reports and the block editor display these intervals separately from inferred/athlete-confirmed training blocks. The original event times are never apportioned from workout averages. The reader excludes single samples spanning practically the whole workout, combines compatible fields with identical time bounds without downsampling, and accepts standalone cumulative distance only in an isolated source window with nonoverlapping intervals and a total consistent with the workout. Device-window fallback remains discrete only. Recorded distance spans longer than 30 seconds are not used to reconstruct distance splits.

Native bridge authorization for detailed reads is separate from the cloud uploader. `authorizeWorkoutDetails` requests access for explicit permission setup; `readWorkoutTrack` supports a read without repeating the permission prompt. Read success does not prove every permission was granted.

## Automatic local details

Enable **Detailed workout sync** under Your data → Apple Health or directly from a HealthKit workout report. This separately requests Health read access once; optionally include precise GPS. A single foreground queue reads one recording at a time without repeating permission prompts, chooses recent synced UUIDs (7/28/84 days), and prioritizes the report currently open. It pauses during editing, hidden app state, or disabled sharing. Pending reads are fenced by account identity, sharing epoch, restore generation, and settings revision. Automatic enrichment never replaces a TCX/FIT recording or an existing native measurement stream. It adds missing series and recorded events while preserving reviewed absolute boundaries. An explicit removal suppresses future automatic imports. The 15 MB total raw-track budget is unchanged; no old tracks are evicted and recorded events can be retained separately when a full raw track does not fit. Retry after reviewing permissions or clearing space. This is local foreground ingestion, not automatic background or cloud transfer of raw data.

Device checks: enable without GPS; open an old linked report; verify actual segment intervals and raw HR/distance independently; then enable GPS and confirm missing routes enrich in place. Switch account or stop sharing mid-read, remove a track, and verify it does not reappear. Compare the source Health/Fitness app and Trainkit; CI does not prove device permission coverage.

## Unified Apple Health settings and native detailed delivery

Your data → Apple Health owns the connection. Select summaries, local-only details or cloud-synced details, optionally precise GPS and a recent-history window; acknowledge and save. Existing account and device consent is not expanded on upgrade. Saving cloud details on a capable iPhone verifies the active summary device consent and exact current detailed-account consent, requests Health read access, and persists only a small device configuration in the protected journal. Settings changes/stop/sign-out fence in-flight reads; local exclusion/removal choices suppress native creation. A web setting change that rotates detailed consent requires reviewing settings again on the affected iPhone.

The existing HealthKit observer/task drain tries missing cloud recordings after acknowledging their summaries, within its bounded background time. It requests only recent, eligible, non-deleted UUIDs from the authenticated backend, rereads source samples without permission prompts, compresses exact JSON via Foundation DEFLATE, and verifies a SHA-256 acknowledgement. The server checks the active Health device consent again and stores canonical gzip. No raw payload is journaled, and summary anchors remain independent. If interrupted, the backend catalog lists missing work on the next wake; failed reads cool down for six hours, and Sync now resets that cooldown. Native delivery creates missing recordings only; additive enrichment, local-only detail reads and existing file migration remain foreground operations. No iOS scheduling or locked-device access guarantee. Physical-device testing is mandatory for observer delivery.
