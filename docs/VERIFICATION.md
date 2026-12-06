# MVP verification

Checked 4 December 2026. All fixture health data is synthetic; no personal health export is committed.

## Self-contained plan release

- All 244 tests across 35 suites, TypeScript and the production build pass. The library now offers 34 embedded plans/courses. No selectable workout requires an external guide, plan import or unresolved source expression.
- Six Higdon schedules now include local instructions for every category. Cross-training transparently selects cycling; original day offsets, template IDs and distance facts remain intact. Tempo times include easy opening/ending phases. Source flexibility is retained for unspecified targets.
- Sofa to 50km includes all 25 local ride recipes and retains the existing four-available-day placement rule. Its two inconsistent hill totals are disclosed without inventing a corrected duration.
- Ten MEE transcriptions remain incomplete and excluded from selection; verified terminology and explicit source blockers are retained with the legacy data. No missing warm-up, cooldown or special-block recovery was fabricated.
- Tests verify local recipes reach calendar sessions, running-plan cross-training becomes cycling, incomplete entries remain excluded, and saved calendars retain identities and records. Planning/alternative flows retain full local prescriptions and collapse source links into optional references.
- Browser checking remains blocked at the email account gate on this computer: cached DNS sends the Clerk script request to the previous Vercel destination (404). The application account boundary remains enforced; authenticated library interaction is not claimed as browser-verified for this release. Earlier browser checks below describe earlier releases.

## Email-account release

This release supersedes earlier account-free and offline-access checks below. Clerk email accounts now gate private UI and local persistence. Sign-in and session revalidation require a network connection. The unsigned native companion locks with a web handoff until a native authentication flow is implemented; earlier native simulator builds do not prove authenticated native use.

- Typecheck, production build and all 221 tests across 31 suites pass.
- Account tests cover isolated state, recovery history, pairing codes, deferred writes, logout, switches during storage operations and preservation of unowned legacy records.
- API tests cover session-only bearer authentication, authoritative verified primary email, allowed origins, missing/forged/expired credentials, and separate cloud namespaces for two accounts sharing the same pairing code. Unauthorized requests do not access Blob storage.
- Client tests cover account changes during encryption and token retrieval. Provider tokens are bound to the actual captured Clerk session, with active identity checks before and after token retrieval.
- Legacy recovery reads only after explicit ownership confirmation and never assigns or deletes old data automatically.
- The dependency audit reports two moderate advisories in the transitive `standardwebhooks` / `@stablelib/ed25519` chain. Trainkit does not use webhook verification; no high or critical advisories were reported. The SDK version is retained rather than introducing an incompatible transitive major-version override.

The email-account code was deployed and promoted on Vercel. Both public domains returned the new artifact without a Vercel sign-in redirect; private endpoints returned no-store 401 responses for missing tokens, forged tokens and pairing-only requests. The browser's old-address visit now reaches `trainkit.dev`; its explicit `?recover-device=1` exception shows only the legacy confirmation/download page, with download disabled until confirmed. No private user data was downloaded during this check.

All five production CNAME records were added from Clerk's actual domain configuration. Authoritative Vercel DNS and public resolvers 1.1.1.1/8.8.8.8 return the new Clerk destinations. The local recursive resolver retains the previous wildcard Vercel A records temporarily. An HTTPS probe using the current public Clerk destination, with normal hostname/certificate validation, returned 200 for the production environment (email on, phone and username off) and the resolved Clerk JS asset. The current computer's browser remains affected by cached DNS, so a real account signup/sign-in/sign-out walkthrough is not yet verified. No credentials or health data were placed in build diagnostics; diagnostics log only public CNAME destinations.

Changing Vercel authentication protection was denied 403 by the connector; the existing public-domain access already meets the public-app requirement, so protection remains unchanged. Generated deployment URLs and previews retain their existing protection. The earlier live pairing-only API roundtrip below describes the previous release.

## Automated checks

`npm run build` passes TypeScript and the Vite production build. `npm test` passes 188 tests across 27 suites. `npm audit` reports zero known vulnerabilities. Coverage includes availability, source substitutions and undo history, calendar exchange/native mapping, planned/actual links, sport metrics, encrypted transport, recovery snapshots, and source plan structure, calendar validation and rest gaps, fixed daily calendars, post-race recovery date anchors, CSV schedule validation, XML/ZIP Health import, units, duplicate imports, per-source resting HR, malformed data, backup validation, date/time-zone boundaries and the fixed-origin plan proxy. Weekday-swap coverage includes single/future weeks, Sunday/Monday and DST, existing overrides, completed/skipped/race protection, race-preparation guidance, consecutive-run and cross-programme warnings, and backup round trips.

All 34 EXPL catalog files are bundled with source hashes and retrieval metadata: 3,675 source days and 3,185 non-rest entries after normalizing rest/cross-training alternatives. No unresolved Angular expressions were found. The ready library includes 18 of those schedules; ten MEE and six Higdon calendars remain guide-only. Tests preserve day offsets, goal events before subsequent recovery, explicit rest gaps, interval duration sums, source corrections and stable swim template IDs with saved completion/date overrides. The updater and proxy tolerate a source UTF-8 BOM.

## Expanded athlete features — integration verification

Checked 4 December 2026 using synthetic fixtures and local app records only.

- The library has 27 complete plans/courses. The new California Triathlon 12-week sprint schedule preserves 72 individual sport entries, same-day brick legs, rest gaps and three race legs. Week-nine brick instructions were previewed inside the app at 320 px. Unknown source swim totals remain unspecified.
- Plan enrollment shows publisher prerequisites, first and peak known weekly demands, recent recorded volume, equipment prompts and availability arithmetic. Enrollment returns to the calendar. Source notes show a deterministic Trainkit content identifier, distinct from a publisher edition.
- At 390 px, saved a 45-minute Monday budget and preferred start. Navigating to the next week displayed the combined sports and a 20-minute strength booking. A 60-minute cap preview explicitly warned that primary/protected and unknown-duration work still prevented a guaranteed fit. Accepting skipped four supporting rides; undo restored all four.
- A 30-minute window offered actual bundled cycling workouts. Selecting the published 25-minute base ride showed its full warm-up, continuous main set and cooldown before acceptance. Original prescriptions remained separate. Tests cover completion/skipping retaining accepted source details, stale acceptance rejection, protected multisport/skill/race sessions, and undo preserving later changes.
- Saved a synthetic A-priority triathlon event, pacing notes and race checklist; a strength booking and movement schematic; planned fueling (45 g over 90 minutes displayed as 30 g/hour with fluid missing); equipment baseline/maintenance; travel context and a weekly review preference. Records survived reload. Equipment service confirmation reset the due flag.
- Logged a synthetic 28.5-minute run. Progress suggested the same-day C25K session; accepting the match showed 28.5 prescribed versus 28.5 recorded minutes without changing calendar status. RPE save, analysis exclusion and restoration passed. Raw records stayed retained.
- Progress, planning, data and the triathlon preview fit 320 px with document scroll width equal to viewport width. The 390 px workflow also passed. The browser reported no console errors in these checks.
- Your data correctly says HealthKit is unavailable in a normal browser. Local recovery points were visibly present. Encrypted file/cloud flows have fixture tests for valid round trips, tampering, wrong passphrases, scoped storage access, malformed inputs, size bounds and remote errors.
- The private Vercel Blob store is connected to the intended Trainkit project; its storage environment variable is present. Endpoint tests use an injected storage adapter. A live production test then uploaded an empty synthetic state encrypted locally: upload201, list200, download200, successful local decryption, another pairing code404, and cleanup200. No personal health records were uploaded. The production HTML returned200 with the expected app title and built script. Native-to-cloud transfer still needs physical-device verification; no deployment protection settings were changed.
- Native Calendar bridge/model fixtures cover selected busy ranges, DST, recurring-instance identity, scoped replacement, stable export IDs and full instructions. No actual calendars were read or written during QA. Native Debug and Release simulator builds passed, and the bundled React app launched on an iPhone simulator. This proves compilation and shell startup, not real HealthKit grants or device measurements. See `ios/README.md` for signing and physical-device checks.
- The service worker keeps installed HTML paired with its own cached asset manifest. A production preview loaded and reloaded online, but stopping the server and reloading in the in-app browser produced cached HTML with an empty React root. No browser console error or supported service-worker inspection explained the missing script execution. This in-app-browser check failed. A separate macOS Safari check then passed with the production server stopped: reload, bundled-plan search/preview, C25K enrollment, another reload preserving that calendar, and in-app workout instructions. Physical iPhone/Home Screen verification remains.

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

This is browser and synthetic-file verification, not validation against the user's own multi-year Health export or a physical iPhone. Direct HealthKit is implemented only in the unsigned native companion; native signing, permissions and physical-device automatic-refresh checks remain release work. Only the public plan proxy contacts a source server; Health parsing and record persistence run in the browser. Automatic training prescriptions or medical readiness claims are not implemented.

Production is hosted on Vercel at https://trainkit-gamma.vercel.app/ and builds from the requested GitHub repository. An earlier connector request to create a temporary access link was denied403. On this release, direct production HTML returned200 and the encrypted-transfer API passed the synthetic live roundtrip recorded above. No protection settings were changed. Deployment readiness and exact Git commit are checked through the Vercel connector; mobile UI flows were exercised locally.

The generated offline-shell precache was checked against all output asset paths. A server-offline reload in the in-app browser did not render successfully, and that browser's service-worker install state could not be inspected through its supported interface. A later macOS Safari server-offline walkthrough passed, including enrollment and persistence. Physical iPhone/Home Screen offline use remains unverified.

## Sunday weeks and plan continuation — 5 December 2026

`npm test` passes 301 tests across 44 suites; TypeScript, production build and native asset preparation pass. Regression coverage includes Sunday/Monday calendar boundaries across year and DST changes, weekly summaries/reviews, recovery-day swaps, calendar exports, legacy backup compatibility and preference/continuation backup validation. Continuation tests cover fixed and flexible schedules, an exact Monday week-three anchor, existing completion/date overrides, source-order history, multisport ordering, instructor-led skill restrictions, explicit full/partial Health matches, one-to-one linking, exclusions and stale/deleted activity rejection.

Synthetic browser verification used a separate disposable local account scope: changed to Sunday, reloaded, joined NHS Couch to 5K at week 3/run 1 on 7 December, confirmed an earlier full workout and a separate partial workout, and verified both links after reload. Missing recordings stayed unconfirmed and outside actionable weekly time. At a 390 × 844 viewport, Sunday-first calendar and earlier-activity review remained usable; browser error log was empty. Temporary QA entry points were removed before production/native builds. Physical HealthKit delivery is not established by these synthetic checks.

Feature commit `d260bae129f062df3e0e7a96e694b749f50c5bab` deployed to Vercel production as `dpl_5fjL3zzxkxu1wiQj1LteGLxXTpRy` (`READY`). Public `https://trainkit.dev/` returns 200, its JavaScript includes the new continuation and week-start controls, and unsigned `/api/health` still returns 401 with `Cache-Control: no-store`.

The final activity-source label correction is commit `096ee21371d3b326ee31b1edf3811074b138ecb5`, Vercel production deployment `dpl_GYHNuHDBuNY67LrgqcpLT6tuxEM9` (`READY`). The public asset `/assets/index-C_Os8F89.js` includes the corrected manual/demo labels. The 301-test suite passed again, and native build 3's signed archive matches the prepared HTML.

## 5 December 2026 — mobile UX / build 5

- Four main phone destinations, profile/settings access, compact Today, full-label mobile agenda and chart-first Progress. Sport selection also filters matching and measurement views.
- Planning split into current week, availability, adjustments and calendar; toolkit uses dedicated sections and compact add forms. Connections precede optional file imports.
- Browser QA at 320×740 and 393×852 uses an external temporary harness with a synthetic account scope and built-in demo only; no harness is included in the native/production entry point. Main screens have document width equal to viewport width.
- Exercised activity save, keep-editing discard guard with value retained, partial scheduled recording without completion, equipment-type-specific fields, profile links and connection sections. Native Health/Calendar access and real-account sign-in were not simulated as passed.
- Full combined suite: 331 tests, 47 files. TypeScript, production build, Release Simulator build and signed device archive succeed. Build 5 archive HTML matches prepared assets exactly and excludes the service worker. Health history/measurement tests include prior-format journal replay, fair scan progress, permission backfill, snapshot stability and enrichment.
- Physical TestFlight installation, permission upgrade and live Health/Calendar verification remain separate from simulator/synthetic QA.

## 6 December 2026 — screen-by-screen UX / build 6

UX acceptance criteria were based on Apple's [design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [button guidance](https://developer.apple.com/design/human-interface-guidelines/buttons), and [WCAG 2.2](https://www.w3.org/TR/WCAG22/): clear tasks/navigation, complete labels and instructions, visible feedback, error prevention/recovery, readable text/contrast, touch access, keyboard focus, and responsive reflow. This is a focused engineering audit, not a claim of comprehensive WCAG certification or a substitute for usability research with athletes.

The Safari walkthrough uses an external temporary Vite entry point, a separate synthetic account scope, and only invented training records. The production AccountGate and native authentication remain intact; no QA entry point, fixture account, or token is packaged. A local iframe supplies actual 320×740, 393×852, 768×1024 and 1440×900 CSS viewports. The in-app browser could not open this local preview; Safari was used instead.

| Screen / flow | Evidence and result |
| --- | --- |
| Today, empty and populated | First-plan discovery, demo entry, next session, day selector, weekly budget and recovery/progress shortcuts inspected. Recorded activity and check-in appear after save/reload. |
| Plan library / enrollment | Search reduces the 34-plan library to Couch to 5K; local workout preview and enrollment work. Enrollment now opens the first scheduled workout's week rather than a potentially empty start-date week. |
| My plan / workout detail | Full workout instructions, weekday selection, completion and program history inspected. Recording a synthetic full workout links it and updates completion once. Calendar date navigation works. |
| Continuation / editing | Defaults preserve completed history. Cancel, close and route-changing shortcuts use the shared draft guard; source-week navigation counts as an edit. Keep editing/Escape preserve the draft, and the rest of the dialog is inert while a discard choice is pending. |
| Fit my week | Availability, combined review, adjustments and calendar exchange inspected. The selected week is shared with My plan. Both review and adjustments show editable dates and week navigation. A zero-cap preview correctly protects primary/completed workouts and disables acceptance when there are no eligible changes. |
| Progress | Recorded-time chart, sport/source filters, empty comparison guidance, measurements disclosure and activity edit/delete controls inspected. One synthetic 28-minute record appears in the correct week. |
| Recovery | Empty measurement guidance, source selection, check-in ratings, save, trend table and history inspected. Synthetic fatigue/stress/soreness save and reappear in Today and Recovery. |
| Profile / settings | Hours/minutes, week start, available days, account identity and data/library shortcuts inspected. Reproduced an unsaved name being discarded by a shortcut; fixed and verified the discard prompt, preservation on Escape, and explicit save. |
| Athlete toolkit | All six detail screens inspected. Synthetic event, strength booking, fueling record, equipment and personal context save. Weekly review fields inspected. Each detail view now has a page heading; successful fueling saves clear freeform fields to reduce accidental duplicates. Unsaved personal-context navigation prompts and preserves the draft when cancelled. |
| Connections / data | Health, Calendar, Backups and Device transfer inspected. Browser-native unavailability is explicit. Passphrase/pairing requirements disable unavailable operations. The deliberately tokenless fixture produces an honest expired-session state; it does not establish live account upload success. Destructive production controls were not executed. |
| Responsive / accessibility | Main screens fit 320 and 393 px without horizontal document overflow. iPad and desktop library layouts inspected; sidebar caption now wraps within its column. A 150% text stress check at 320 px exposed fixed-height header clipping; header now grows/wraps and navigation labels stay within their targets. Native Dynamic Type and VoiceOver are separate hardware checks. |
| Contrast / typography | A DOM text audit found Today subtitle 3.13:1, budget text 2.51:1 and next-date 2.60:1. Secondary foreground colors were darkened and sub-12 px text raised to 12 px. The audit then found no visible text contrast failures on Today, Progress, Recovery, Connections, library and settings. Desktop account text was corrected after a 4.34:1 finding. This checker uses computed foreground/ancestor backgrounds, excludes non-rendered text, and does not certify gradients, image text or every interaction state. |

Additional source review corrected the date captured once at module load: Today now refreshes on foreground/visibility changes and once a minute, including current-week rollover; new forms derive the current local date when rendered. Arbitrarily browsed weeks remain anchored. No persistence schema or Health/Calendar permission scope changed.

Validation: 332 tests across 47 suites, TypeScript and production build pass. Regression coverage verifies a calendar-selected future week remains visible with navigation in the adjustment screen. Native bundle-server TCP, Health journal/replay, account identity and private-WebKit backup exclusion executables pass. Release Simulator and signed archive details are recorded in `ios/RELEASE_CHECKLIST.md`.

Physical-device limits: iPhone Mirroring requested the owner's unlock; no new live Health/Calendar permission, account-switch, background-delivery, offline replay, TestFlight installation or VoiceOver success is claimed by the synthetic walkthrough. Prior build-4/5 device evidence remains separately dated. The account owner was asked to unlock the phone while release preparation continued.

Build 6 release evidence: final signed archive and distribution IPA match all nine prepared web files byte-for-byte. Final Release Simulator opens the welcome gate and native email form; a malformed email produces accessible validation feedback. The archive also installed on the connected iPhone and its process launched, but mirroring was unavailable and no physical screen/service pass is claimed. Upload succeeded. The current production dependency audit has no high/critical advisories and the same two moderate transitive standardwebhooks/ed25519 findings already documented above.

TestFlight distribution completed on 6 December 2026: Apple processed build 6 (`3566ee68-f17e-49ae-b191-05fdeb15497f`) without a new compliance questionnaire. Build-specific testing notes saved. Existing Trainkit Internal group shows **0.1.0 (6) — Testing**, 90-day expiration, one existing tester; no new invitations. The owner explicitly elected to finish with simulator/browser QA and retain the hardware checks as unverified. TestFlight installation of build 6 is not claimed.

## 6 December 2026 — second pass: interface copy

Reviewed the interface as text people need to read and act on: headings name the task, buttons describe their result, instructions use the names visible in navigation, and confirmations state what was saved. Replaced vague slogans and technical terms such as “continuation point”, “snapshot”, “source week” and “known time” in the main flows. Examples include “Weekly training time”, “Preview changes”, “Plan week”, and “Session updated.” Corrected singular activity counts and a mobile line-break spacing issue.

The pass covers Today, plan enrollment/continuation, calendar editing, weekly planning, Progress and activity matching, Recovery/check-ins, athlete tools, account screens, Health connections, Calendar and backups/device transfer. Health instructions now distinguish device records from account sync, explain the imported history, group workout measurement details, and describe missing readings in plain language. Backup help explains which passphrase to use. The new analysis-methods explanation retains its research links and measurement limits with simpler wording. Original workout instructions, training prescriptions, calculations, permission scope and persistence behavior were not changed by this copy pass.

Browser review used the existing synthetic Safari harness. Read updated Today, Progress, matching, Recovery, My plan, settings, Health and Backups at 393 px; reviewed planning/adjustment and backup copy at 320 px. The preview reported page width equal to viewport width at both sizes, and a screenshot confirmed narrow-screen label wrapping. No live Health permission or hardware check is claimed.

Final validation: 341 tests across 48 suites, TypeScript/production build, and `git diff --check` pass. Logs: `/tmp/trainkit-copy-pass-tests.log` and `/tmp/trainkit-copy-pass-build.log`. The copy edits are in the shared source checkout alongside the separate Health-analysis work. This source QA entry does not establish that a later uploaded archive includes every final copy edit; build 6 distribution evidence remains separately recorded above.


## Scientific analysis and TestFlight build 7 — 6 December 2026

- Reviewed descriptive workout analysis against the original studies and consensus
  linked in `research/science.md` and the in-app Methods, evidence & limits panel.
  Corrected device-energy and derived-step-rate labels, added a recording-source
  selector and required source matching for comparable-run HR groups. No
  readiness, injury probability, threshold, fitness or universal-technique model
  was added. Passing tests verifies software behavior, not clinical or sensor
  validity.
- Fixed source snapshot `/tmp/trainkit-release7-source`: 341 tests in 48 suites,
  TypeScript, production build, signed device archive/export, unsigned and signed
  Release Simulator builds. Native journal/scan, account identity, private WebKit
  storage and bundle-server executables pass.
- Browser QA used only synthetic records. Selecting Watch A reduced average HR
  from 160 bpm over two sources to 140 bpm over one source; denominator and row
  list changed with it. Methods expanded to show five primary references. At
  320 px the page width remained 320 px; tables scroll within their regions.
- Signed Simulator app installed/launched on iPhone 17 Pro / iOS 26.3 and showed
  the welcome/account gate. No real account or Health readings were exercised.
- Distribution IPA `ios/build/releases/0.1.0-7/Trainkit.ipa`: correct team,
  version/build, HealthKit, distribution get-task-allow=false and existing exempt
  encryption metadata; all 9 bundled Web files match the prepared assets. No
  service worker or synthetic QA entry point is bundled.
- Backend source manifest SHA-256
  `e50a89f0dc215991d4ad81b8dc261076e6082aa65b1c0345115e3e0d44e37bf9`:
  production deployment `dpl_EBKM5TsFnPMwb3ZKndxYXCmAoFep`, READY on
  `https://trainkit.dev`. Live bundle includes methods and source controls;
  unsigned Health GET/POST/DELETE return 401 with no-store.
- Apple accepted/processed 0.1.0 (7), build
  `1e3b1e67-b601-492e-8a31-44e3a219bba7`. Testing notes saved, existing
  Trainkit Internal group attached, Testing status verified with the existing
  1 tester. No new invitations or public App Store submission. Screenshot and
  reviewed-source manifest/archive retained beside the IPA.
- Physical TestFlight build-7 installation, sensor accuracy, expanded Health read
  access and background updates remain unverified. The existing tester was still
  shown on build 6 at the distribution check.

## Health API runtime verification

`npm test` runs the direct Node ESM HTTP smoke check after Vitest. It imports both deployed Health entry points using the Node resolver, checks the native-loopback CORS preflight, rejects an unrelated origin, and verifies an unauthenticated JSON response. The shared recording validator and storage modules are plain ESM JavaScript with checked JSDoc types, so Vite and deployed Node resolve the same schema. CI does not verify physical-device consent or live authenticated data. After deployment, check `/api/workout-tracks` for an actual auth response rather than a startup exception.

Apple Health consent display derives from acknowledged account scope, native delivery consent and saved local preferences, not a transient checkbox. Existing scopes stay checked across remounts; changes require new confirmation. A save preflights cloud connectivity before modifying local or native settings, verifies returned consent, and reads back an uncertain write acknowledgement. Catalog-only CAS conflicts may retry, but a changed consent or storage generation requires review. Tests cover unchanged, modified and partial consent states and network/revision races.

Manual Sync now acknowledges the native request, retries local detailed reads, and waits for a fresh summary download and a fresh recording catalog response. It surfaces errors per stage (including timeouts) and reports the actual catalog count and check timestamps. A completed check is explicitly not a guarantee that all background or detail transfers finished. The local and cloud retry events wake their respective foreground queues immediately without expanding any saved permission or restarting the entire imported history.
