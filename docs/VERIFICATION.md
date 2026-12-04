# MVP verification

Checked 4 December 2026. All fixture health data is synthetic; no personal health export is committed.

## Automated checks

`npm run build` passes TypeScript and the Vite production build. `npm test` passes 98 tests across 19 suites. Coverage includes source plan structure, calendar validation and rest gaps, fixed daily calendars, post-race recovery date anchors, CSV schedule validation, XML/ZIP Health import, units, duplicate imports, per-source resting HR, malformed data, backup validation, date/time-zone boundaries and the fixed-origin plan proxy. Weekday-swap coverage includes single/future weeks, Sunday/Monday and DST, existing overrides, completed/skipped/race protection, race-preparation guidance, consecutive-run and cross-programme warnings, and backup round trips.

All 34 EXPL catalog files are bundled with source hashes and retrieval metadata: 3,675 source days and 3,185 non-rest entries after normalizing rest/cross-training alternatives. No unresolved Angular expressions were found. The ready library includes 18 of those schedules; ten MEE and six Higdon calendars remain guide-only. Tests preserve day offsets, goal events before subsequent recovery, explicit rest gaps, interval duration sums, source corrections and stable swim template IDs with saved completion/date overrides. The updater and proxy tolerate a source UTF-8 BOM.

## Learn-to-swim course verification

- The ready library now contains 26 plans/courses; Swimming shows three entries with the learn-to-swim course first. Its card says nine skill lessons and at-your-pace, without a nine-week claim.
- All nine lesson texts can be previewed, including freestyle breathing. No duration or distance target is fabricated.
- Starting the course books only its first skill. Rebooking lesson one to 14 December preserves that skill. Trying to advance without the instructor-confirmation checkbox produces an error and leaves it active.
- After synthetic instructor-reviewed completion, lesson two is provisionally booked for 21 December. Pausing it and reloading preserves both that current skill and the earlier completed record. Other existing plans remain present.
- The course form fits 390 px and 320 px widths; the 320 px form measures 254 px client and scroll width with no horizontal overflow. Progress buttons and instructor confirmation remain readable.
- Automated progression tests cover only-current-stage scheduling, repeat/pause behavior, advancement after rebooking, retained later completion when reopening an earlier skill, backup restoration, DST, completion after nine skills, and the next booking after the latest reviewed lesson date.
- This uses synthetic course progress; it is a software workflow check, not a practical assessment of a person's swimming ability. In-water teaching and competency assessment remain with a qualified instructor.

## Browser walkthrough

Earlier built-in-workout flow (25 plans before adding the course):

- Main library offers 25 complete global plans, with search and sport filters. Guide-only entries and personal imported schedules are excluded from that picker. EXPL import is no longer a required UI step.
- Swimathon previews show every week's warm-up, skill work, main set and cooldown. An existing saved Swimathon calendar now opens its complete 75 m workout while preserving its dates.
- TWHEELS starter preview and calendar workout show all 15 minutes of timed phases inside Trainkit. A new enrollment was saved and survived reload.
- Pfitzinger 5K can be previewed and started directly. LT, general aerobic, endurance and stride explanations are included with the prescription. The schedule retains its goal-date anchor; existing personal plans remain intact.
- Andrew Miller 100-mile plan week-five preview and scheduled workout show 20-minute warm-up, 3 × (4 minutes hard + 4 minutes recovery), and 20-minute cooldown: 64 minutes total. Switching start → final → race anchors preserved a 7 December 2026 start, with final day 30 May and race day 29 May 2027.
- Source attribution stays collapsed in the workout view. Screenshots capture complete in-app swim and running instructions. The library was checked at 390 × 844 and 320 × 740 without horizontal overflow; workout text contrast was increased.
- Existing guide-only calendar entries identify their missing instructions and offer **Choose a complete plan**, which opens the matching sport in the library without deleting the older calendar. The final picker count is 25, and the verification tab reported no browser console errors.

Earlier milestone checks (some library/import controls below have since been replaced):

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

Production is hosted on Vercel at https://trainkit-gamma.vercel.app/ and builds from the requested GitHub repository. Production is protected by the connected workspace's Vercel Authentication settings. The connector was denied permission (403) to create a temporary production access link, so authenticated remote UI/API smoke testing remains unverified; local UI/API checks above passed. Protection was preserved. Deployment status and build logs are checked through the Vercel connector after pushing the changes.

The generated offline-shell precache was checked against all output asset paths. A server-offline reload in the in-app browser did not render successfully, and that browser's service-worker install state could not be inspected through its supported interface. Offline use remains unverified on Safari/iPhone; the installed app should be tested on the intended device before relying on offline availability.
