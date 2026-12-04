# MVP verification

Checked 4 December 2026. All fixture health data is synthetic; no personal health export is committed.

## Automated checks

`npm run build` passes TypeScript and the Vite production build. `npm test` passes 69 tests across eleven suites. Coverage includes source plan structure, calendar validation and rest gaps, fixed daily imported calendars, post-race recovery date anchors, CSV schedule validation, XML/ZIP Health import, units, duplicate imports, per-source resting HR, malformed data, backup validation, date/time-zone boundaries and the fixed-origin plan proxy. Weekday-swap coverage includes single/future weeks, Sunday/Monday and DST, existing overrides, completed/skipped/race protection, race-preparation guidance, consecutive-run and cross-programme warnings, and backup round trips.

All 34 live EXPL catalog files were fetched through the local API and parsed successfully: 3,305 normalized training-day entries. No unresolved Angular expressions were found in the current source files. Source programs can change or become unavailable; the app reports an error rather than inventing a replacement schedule. One source has a UTF-8 BOM; the proxy handles it.

## Browser walkthrough

- iPhone-size 390 × 844 layout: bottom navigation, legible forms, touch controls, scrollable content, no page overflow.
- EXPL catalog loads, Pfitzinger 5K imports, exact source day offsets appear in calendar.
- Session time block saved as 45 minutes and status changed to done; known-time budget updated without manufacturing missing durations.
- Manual 5-km running benchmark saved.
- Synthetic Apple Health ZIP imported one running, cycling and swimming workout plus two distinct resting-HR sources on one day.
- Imported running activity edited to add a benchmark label while retaining its Health source.
- Running view shows 59 recorded minutes, both 5-km results, observed duration change of -1 minute, and a pace timeline. All-sports view shows 144 total recorded minutes across four activities.
- State persists after reload; a separate browser tab displays saved data.
- Weekly day editor at 390 × 844: moved Thursday's workout to Friday for one week, then moved 13 Monday sessions to Tuesday across the remaining imported Pfitzinger plan. Before/after preview, apply-from date, save feedback and no horizontal page overflow checked. Both changes persisted after reload; the existing Wednesday done session and its 45-minute time block stayed intact.

- New swimming/cycling library filters show three swim and four cycling plans, with actual session counts/frequencies and known weekly time ranges. Swimathon 400 m and ROUVY José Hermida were scheduled from 7 December: two 75 m swims and 58/28-minute trainer rides appeared; known weekly time was 86 minutes with unknown swim time excluded. Both new enrolments persisted after reload. The 390 × 844 page had no horizontal overflow.
- New data tests preserve every source duration/target, flag the two Swimathon printed-total inconsistencies, leave SwimJim whole-session distances unknown, and schedule all 86 new sessions without missing or duplicate dates per programme.

- Recovery check-ins: saved a synthetic current-day entry with sleep, quality, mood, motivation, pain zero, manual RHR/SDNN and notes. Added a past-day entry with optional metrics blank. Switching dates loads the matching saved values or a blank form; date input retains focus. Both entries survived reload.
- Synthetic eight-day recovery XML imported through the browser worker: overlapping sleep/stage records plus a nap yielded 6.5 hours; another source remained 8 hours. Watch comparisons showed sleep -1 hour, RHR +4 bpm and HRV +8 ms against seven prior sampled days. Source switching kept manual/device values separate.
- RPE context showed 116 AU from one of four sessions; filtering to the three unrated imported workouts showed load unavailable, not zero. Missing diary fields were excluded from subjective averages with coverage shown.
- Recovery page fits 390 px and 320 px widths without horizontal overflow; six navigation targets remain available. Screenshot uses synthetic data only.
- Recovery import tests additionally cover invalid units/intervals, DST, local end dates, nested/overlapping records, naps, sleep bounds, source-name bounds and save/backup shape compatibility. Reimport merge tests prove no doubling and preservation of other metric types. Old backups remain valid.

## Limits of this proof

This is browser and synthetic-file verification, not validation against the user's own multi-year Health export or a physical iPhone. Direct HealthKit permissions, native signing and automatic refresh are outside this web MVP. Only the public plan proxy contacts a source server; Health parsing and record persistence run in the browser. Automatic training prescriptions or medical readiness claims are not implemented.

The Vercel production deployment of commit `444a34e` is READY at https://trainkit-gamma.vercel.app/. Its build cloned the requested GitHub repository and completed successfully. Production is protected by the connected workspace's Vercel Authentication settings. The connector was denied permission (403) to create a temporary production access link, so authenticated remote UI/API smoke testing remains unverified; local UI/API checks above passed. Protection was preserved.

The generated offline-shell precache was checked against all output asset paths. A server-offline reload in the in-app browser did not render successfully, and that browser's service-worker install state could not be inspected through its supported interface. Offline use remains unverified on Safari/iPhone; the installed app should be tested on the intended device before relying on offline availability.
