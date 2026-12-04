# Trainkit MVP

Trainkit helps an adult with a full-time job fit published endurance training into a real week and review recorded progress. It is an iPhone-friendly, installable React/TypeScript web app hosted on Vercel. The GitHub source is abendayan/trainkit. Health records stay in browser IndexedDB; no backend, analytics or health-data upload is required.

## Acceptance

- Running, cycling and swimming each have at least one real, attributed plan. NHS Couch to 5K can use OGL content; restricted programmes use original factual metadata and official guide links. Clearly distinguish a source-prescribed workout from a user time block or scheduling adaptation.
- Running additionally has a searchable directory of major published systems including Pfitzinger, covering C25K through 100-mile ultras. Book and paid plans link to official sources. Personal CSV schedule import lets athletes use plans they already own without presenting invented or unauthorized copied schedules as original authors' work. This is a broad, expandable directory, not a claim to exhaust every running plan ever published.
- User chooses start date, training days and weekly time budget. Calendar shows sessions, original guidance and source links; moving, shortening, skipping and completing a session persists. Budget conflicts are visible. Missed sessions are never automatically stacked. Running schedule preserves rest days at enrolment.
- Manually log all three sports with optional distance, RPE and repeatable benchmark label; never fill missing values with zero. Record separate fatigue/stress/soreness answers without an invented readiness score.
- Apple Health XML and ZIP import works locally in a worker with progress/cancel, validated units, supported workouts and resting-HR aggregation, deduplication, limits and actionable errors. Label imported snapshot; explain manual refresh and browser storage. No raw export retained. No live HealthKit claim.
- Progress shows actual weekly recorded time, within-sport distance/pace and repeated benchmark results. It distinguishes observed changes from fitness or causation claims. Meaningful empty states; optional explicitly labeled demo data can be entered and exited without mixing it with personal data.
- JSON backup/restore and deletion; iPhone layout and large controls; accessible forms and dialogs. App shell works offline after first visit. Build and focused tests pass; main workflow verified in browser.

## Explicit limits

No native HealthKit bridge, automatic wearable sync, account sync, diagnosis, AI-generated coaching, race prediction, proprietary plan reproduction or readiness percentage. Direct automatic Health reads require a signed iOS app in a later phase. The PWA is usable immediately using manual logging/imports.

## Architecture / ownership

- `src/types.ts`: shared contracts.
- `src/data/plans.ts`, `src/lib/planner.ts`: attributed plan metadata and deterministic local calendar.
- `src/lib/health*.ts`, import worker, `src/lib/analytics.ts`, `src/lib/storage.ts`: import/normalization, charts and persistence.
- `src/App.tsx`, `src/components/`, `src/styles.css`: product UI and workflow state.
- `research/`: source evidence and limitations; product copy must respect those limits.

Stop when these flows pass. Add no paid services or server credentials to meet this slice.
