# Detailed workout storage and synchronization

## Storage architecture

The existing private Vercel Blob store and verified Clerk account are reused. The aggregate Health snapshot contains a per-workout catalog (UUID, version, SHA-256 digest, compressed and plain sizes, coverage, consent, and deletion state); raw arrays are never sent in aggregate pagination. Each recording is a separate immutable base64 gzip object below the authenticated account, Health generation, detailed-storage epoch and workout UUID. The backend checks UUID ownership, source clock bounds, track schema, integrity, size limits, and separately accepted GPS scope.

The 2.75 MB compressed / 16 MiB decompressed per-recording limit keeps JSON transfer below ordinary Vercel Function payload limits. Large or unsupported recordings remain local; no automatic downsampling. Updates require the expected digest and preserve prior measurements, source labels and lap/event identities. Exact retries are idempotent. Immutable staging followed by CAS catalog commit protects concurrent writers. Stale generations/consent IDs cannot authorize new writes. Deletion revokes references atomically and queues private object cleanup; subsequent mutations retry it. A crash between staging and catalog commit can leave an inaccessible object until generation cleanup.

## Client and migration

Enable Your data → Apple Health → Detailed recordings across devices. Native import still requires HealthKit access; route cloud sharing is separate from GPS read permission. Web and iPhone can download and analyze the same recording locally.

A foreground queue reads the catalog, prioritizes selected reports, migrates eligible originals, then hydrates recent recordings (up to 60 / 64 MiB uncompressed, last 84 days plus selected report). Account, sharing, restore and setting revisions fence delayed replies. A separate account-scoped compressed IndexedDB cache is bounded to 60 recordings / 32 MiB encoded. An exact acknowledged recording is represented by a small pointer in persisted training state; only a verified in-memory object is exempt from the 15 MB unsynced budget. Unsynced originals, conflicts and full local tracks with redacted cloud GPS stay local. Cache eviction never deletes an unsynced original.

State backups and encrypted transfers contain unsynced tracks and cloud references, not an independent copy of the cloud archive. A full cloud-data archival export remains future work. Do not delete cloud recordings assuming a normal backup contains them. The local cache is consulted after verifying the catalog; a fresh offline launch may have only summaries. Recent prefetch bounds can limit history comparisons. Open an older workout to fetch it specifically.

Scope: cloud-owned HealthKit identities with compatible clocks, including explicitly attached TCX/FIT tracks. Standalone file/manual summaries, plan links, feedback and reviewed labels remain local except existing backup/transfer. No suspended-app background guarantee. GPS opt-out stops future uploads; existing routes require deletion. Individual deletion tombstones the UUID until full detailed-storage reset. Removing a local recording suppresses automatic reimport on that device but does not erase its cloud copy.

## Verification

API tests cover authentication, ownership, consent, GPS gating, exact retries, hash/clock/schema checks, additive updates, conflicts, stale consent, individual/full Health deletion and cleanup. Actual physical-device and cross-device verification remain separate from CI.

## Unified connection and native delivery

The single Apple Health screen now configures both original reading and cloud sharing, with optional GPS and the existing recent-history choices. An explicitly configured native device may create a missing recording from the existing HealthKit observer lifecycle without the web interface. It submits bounded DEFLATE with the existing digest and both active consent identities; the backend normalizes it to the same gzip representation and never replaces an existing recording through this native path. Existing versions are enriched by the foreground additive path. Stops, deleted UUIDs, account consent changes and device revocation fence native uploads. Previously opted-in foreground connections keep their scope; enabling native background detail delivery requires saving the unified settings on the iPhone. iOS controls background execution and retries.
