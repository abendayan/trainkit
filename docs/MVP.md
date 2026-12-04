# Trainkit product scope

Trainkit helps working adults plan running, cycling and swimming around a real week, log completed activity and review it with recovery and personal context. It is an iPhone-friendly React/TypeScript web app with a native iPhone companion. It is not a workout execution system.

## Implemented scope

- A ready-to-start library of 27 attributed plans and courses, including running, swimming, cycling and a complete 12-week sprint triathlon schedule; previews preserve source details and disclose unknowns.
- Calendar enrollment, source-preserving edits, separate activity logs, manual recovery check-ins, and user-reviewed multi-sport availability and time-cap proposals.
- Same-sport alternatives selected from complete embedded source workouts, busy-week preview/undo, recent plan-fit comparisons, planned/actual matching with partial substitution, and analysis exclusions that preserve raw activity history.
- Sport-specific insights including running splits, cycling power/FTP and swimming measures where recorded; recovery review without a readiness score.
- Athlete toolkit for A/B/C races, taper/checklists and ultra aid details, NHS strength foundations with simple drawings, fueling tolerance notes, equipment tracking, personal context and weekly review.
- Apple Health XML/ZIP import on the web and optional native read-only HealthKit foreground refresh. No background HealthKit delivery.
- Calendar `.ics` file import/export for supported data; there is no live OAuth calendar connection. Unsupported recurrences and named time zones are warned about.
- Local IndexedDB storage, automatic local recovery snapshots, JSON backup, encrypted backup file, and optional explicit encrypted Vercel ciphertext transfer. Remote versions are reviewed replacements; there is no auto-sync or merge.

## Remaining proof and boundaries

The native app has an unsigned Simulator build. Physical iPhone signing, HealthKit capability configuration and real-device permission/sample verification are still required. A server-offline reload, bundled-plan browsing and offline enrollment persistence passed in macOS Safari. Physical-iPhone offline behavior still needs verification; the in-app browser failed this check. Static bundled source and plan-version metadata does not imply dynamic prescription updates. Optional device transfer is not live synchronization. Workout execution/control is out of scope. Summaries and proposals are descriptive tools, not medical advice, injury prediction or personalized coaching. See [feature status](FEATURE_STATUS.md) for the implementation matrix and [verification log](VERIFICATION.md) for recorded checks.

## Architecture / ownership

- `src/data/`: bundled attributed plan snapshots and complete source-plan schedules.
- `src/features/planning/`: availability, combined review, calendar exchange, alternatives and schedule proposals.
- `src/features/athlete/`: races, fueling, strength, equipment, context and weekly review.
- `src/features/insights/`: comparisons, matching and analysis controls.
- `src/features/connections/` and `ios/Trainkit/`: local backup/recovery, encrypted transfer and native HealthKit bridge.
- `research/`: evidence and source boundaries; product copy should preserve them.
