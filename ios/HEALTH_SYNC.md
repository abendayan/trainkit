# Native Apple Health sync

`HealthSync.shared.start()` is called synchronously from app launch. It restores
HealthKit observers independently of WebKit. Native Clerk refreshes and verifies
the account before every authenticated request to `https://trainkit.dev/api/health`.
An account change or sign-out stops observers, cancels work and removes the local
account's consent, pending sample payload and anchors.

Apple's read permission and Trainkit's cloud-sharing consent are separate. Only
the explicit `enableHealthSync` action creates cloud consent. The initial history
starts 365 days before that action; the fixed predicate remains unchanged while
anchored queries follow subsequent additions and deletions. Only running, cycling,
swimming, asleep intervals, resting heart rate and HRV are serialized.
Unsupported or malformed/out-of-range samples are omitted and counted in the
native status's `skippedSamples`; their values are never logged.

Each query reads at most 200 objects. A tentative anchor, tombstones, sequence and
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

Sync uses bounded native URLSession requests within iOS background execution time.
Observer completion handlers are drained on success, error, cancellation, logout,
expiration and a watchdog. Pending work retries on connectivity changes, unlock,
the next HealthKit delivery and foreground launch. A suspended/force-quit app has
no continuous timer or exact-delivery guarantee. Turning sharing off stops local
work immediately; offline server revocation/deletion remains queued for the same
account. Deleting cloud Health does not delete Apple Health data or the training
plan.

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
2. Deny one/all types and confirm the UI reports unknown read access or empty
   data, without claiming Apple permission was granted.
3. Add/delete a workout, sleep interval and recovery reading in Health while
   Trainkit is backgrounded. Confirm updates/tombstones after iOS delivery.
4. Go offline, add data, terminate/relaunch, reconnect and verify durable replay
   without duplicate totals. Lock/unlock and confirm catch-up after unavailable
   Health data becomes readable.
5. Disable sharing or sign out while a batch is in flight. Sign in to another
   account and verify no previous account's samples upload to it.
6. Delete cloud Health while another device has a queued batch. Confirm the old
   generation is rejected and sharing requires a new explicit opt-in.

Apple references: [observer lifecycle and device-only background verification](https://developer.apple.com/documentation/healthkit/executing-observer-queries),
[completion handler requirements](https://developer.apple.com/documentation/healthkit/hkobserverquerycompletionhandler),
[background-delivery entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.healthkit.background-delivery),
and [locked Health data](https://developer.apple.com/documentation/healthkit/protecting-user-privacy).
