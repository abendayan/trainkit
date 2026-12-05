# Trainkit user guide

Trainkit helps place published endurance plans into a usable calendar, fit several sports around a real week, and keep a record of what you actually do. Calendar sessions and recorded activities are separate: checking off or moving a plan session does not create a workout log.

## Sign in to your training space

Create a Trainkit account or sign in with your email through Clerk, and verify your primary email address. The public production website does not require a Vercel account; preview deployments may have separate deployment protection. Sign-in and session revalidation require an internet connection. A missing or unverifiable session keeps the training space locked.

Each account has separate local training records, recovery points and a saved pairing code in this browser profile. Signing in on another device does not automatically bring those records across. Signing out locks access without deleting your saved records. Local records are not encrypted against someone with access to browser storage; use encrypted backup export for a protected portable copy.

## Set up your calendar

Open **Plan library** to browse 34 ready-to-start global plans and courses: NHS Couch to 5K; 24 locally bundled EXPL.SPACE running plans (13 Pfitzinger, five Hansons and six Higdon); adult learn-to-swim foundations, Swimathon 400 m and SwimJim beginner swimming; three indoor cycling plans (two repeatable TWHEELS weeks and BODY BIKE's six-week programme); British Cycling's eight-week outdoor Sofa to 50km plan; Andrew Miller Coaching's 25-week 100-mile plan; and California Triathlon's complete 12-week sprint plan. Use the sport filters and search to find an in-app plan. Starting the bundled plans does not require a plan import, a live EXPL request or an external workout guide.

The library offers complete local prescriptions. There is no external book/plan directory. Publisher links remain optional citations inside collapsed source notes. Ten MEE transcriptions omit essential instructions and are excluded, alongside older guide-only programmes. Existing reference calendars keep their dates and completion records and offer an in-app complete-plan choice. Optional personal CSV schedules can be added under **Your data** and are kept separate from the built-in catalog.

Higdon cross-training days use cycling, one of his permitted options. Fixed source times are shown where published; flexible durations and unspecified recovery amounts stay flexible rather than receiving invented targets. Sofa to 50km includes all 25 rides, effort, terrain and recovery context. Its two hill sessions have conflicting source duration totals: all written phases are included, the discrepancy is explained, and the calendar leaves total time unspecified. It is an outdoor plan; choose a trainer plan for indoor riding.

Choose **Preview & start** on a plan card to read its sessions before enrolling. The preview shows all weeks using a week selector, with the public workout instructions included in the app and line breaks preserved. Expand **Source & plan notes** for provenance and the publisher link. After enrolling, open any calendar session to see its workout. The main library contains global plans only; personal plans you add with the optional CSV importer do not appear in that catalog. The calendar shows planned sessions and flags budget conflicts. You can move, shorten, mark done or skip a scheduled session. Missed sessions are not automatically stacked. Marking a session done changes the plan calendar; use **Log activity** separately to record the workout you actually did.

For fixed-calendar plans, choose how to anchor its dates: **Goal race**, **Start date**, or **Final day**. EXPL plans default to Goal race. When a source goal day is detected, that day lands on the selected date and any post-race recovery days remain afterward. For plans without a detected goal day, the selected date anchors the final source day. Choose Final day when you want the selected date to include all post-race recovery. These choices retain original daily offsets and rest days. The 34 EXPL schedules are bundled snapshots, so the in-app catalogue is available locally; the EXPL updater is a repository maintenance tool.

For weekday-based calendars, choose available training weekdays and a start date. The weekly time budget helps flag conflicts; it does not change the source prescription automatically. Combining plans is your choice and may exceed your available time. Check each plan's prerequisites and source instructions before starting.

**Learn to swim: adult foundations** is for adults who cannot yet swim a length. Open **Swimming → Preview & start → Preview every lesson** to read all nine skills. The course follows the USMS teaching progression: bubbles and bobs, front float, standing up, back float, front glide, back glide, flutter kick, linking arms and kick, then freestyle breathing. Practise with a qualified adult swim instructor in the water, in a supervised pool where you can stand. Never practise alone or test breath-holding.

Choose your first lesson weekday and **Start course**. Only the current skill appears on the calendar. **My plan → Open current lesson** always opens it, even if its booking date has passed. Move its date to repeat or rebook, and use **Keep practising** or **Pause lesson** without advancing. Choose **Ready to advance**, confirm that your instructor agrees, then **Save lesson progress** to reveal the next skill. The app provisionally books it a week after the latest lesson; change the date to fit your actual lessons. Completed skills remain visible in calendar history and can be reopened. The course has no fixed duration, distance target or certification guarantee. Complete the skills at your own pace; it does not automatically qualify you for a 25 m fitness plan.

The two swimming fitness plans include complete in-app workout instructions. **Swimathon 400 m** starts with three separate 25 m swims and schedules two sessions per week. You should already be able to swim 25 m safely; otherwise start with the learn-to-swim course and a qualified instructor. **SwimJim beginner** includes a warm-up, kickboard work, main set and cooldown; the source does not specify the cooldown distance, so whole-session totals remain unknown. Prerequisites and safety guidance are included locally.

Indoor cycling options include two repeatable TWHEELS sessions (a 15-minute starter week and a 25-minute base week) and **BODY BIKE FTP improvement**, a 60-minute ride repeated three times weekly for six weeks. Full timed phases and workout instructions are shown in the app. TWHEELS resistance numbers apply only to its 32-level bike; use effort and cadence when riding another trainer. BODY BIKE's plan is a demanding next step and requires an established FTP and suitable power measurement. Trainkit schedules and records rides but does not connect to or control a trainer.

The **100-mile trail ultra** plan is for established trail runners, not new runners. It spans 25 weeks (175 calendar days), with 149 scheduled entries including 24 optional Monday runs and 16 fully specified interval workouts. Its race starts on the selected goal date (day offset 173) and may continue the following day, as the source describes. Full daily prescriptions and interval recovery details are shown in Trainkit. The source does not prescribe a numeric warm-up or cooldown for continuous easy runs, so none is added. In EXPL plans, common terms such as general aerobic, recovery, lactate threshold, strides, VO2max, marathon pace and half-marathon pace have short explanatory notes. Mile conversions are shown in kilometres rounded to at least one decimal (1 mile = 1.6 km). Corrections are disclosed, including the 18-mile conversion (28.97 km; the source says 34 km) and a Hansons 10-mile long-run distance missing from the source's numeric field. Consult the linked source for broader training method and context; its book is optional for following the daily text shown here.

To rearrange weekdays, open **My plan → Your programmes → Change weekly days**. Choose **Move a recovery day**, select the current and new recovery weekdays, then choose an apply-from date and either **This week only** or **Remaining plan**. The workout on the new recovery day moves to the old recovery day. **Swap training days** exchanges all sessions on two weekdays instead. Review the before/after calendar and dated changes before saving: plans with varying weeks may have workouts on both selected days. Only the selected programme changes. You can still move individual sessions by opening them in the calendar.

Past dates and completed/skipped sessions stay in place. With **Keep named race dates fixed** selected, explicit race/goal-event titles also stay in place. A week is left unchanged if one side of its swap is protected. Warnings flag newly consecutive running days and overlap with another programme; check the source plan's recovery guidance before applying. Source workout details and existing time blocks are preserved.

## Fit several sports into your week

In **My plan → Fit my week**, set a primary goal and sport, supporting sports, available minutes and preferred start time for each weekday, protected rest days, pool access, and setup/changing and round-trip travel time by sport. Add date ranges when travel or other commitments make you unavailable. These preferences support review; they do not automatically change the publisher's schedule.

The combined weekly review shows scheduled workouts alongside known setup and travel time, daily availability conflicts, and your recovery/strength context. Choose a proposal such as a weekly time cap, preview the affected sessions, then accept or decline. Proposals may suggest skips from supporting sports first; they do not rewrite a workout prescription or move a goal date. Review adjacent hard days and conflicts yourself against the source guidance.

Use the session's time-window alternative control to find a complete same-sport workout in an embedded source plan whose stated duration plus your setup/travel allowance fits. This does not shorten or invent a workout. Bricks and races, linked multisport legs, completed sessions and instructional skills are not offered as standalone alternatives. Accepted alternatives keep their source reference so the original plan prescription remains identifiable. A busy-week preview lets you review proposed changes before saving; use its history/undo controls where available. Undo only applies while the affected session still matches the saved reference/state.

Plan fit compares recent prescribed volume with recent recorded volume. Planned/actual matching lives in insights and can represent a partial substitution explicitly; a partial match is not counted as a full equivalent workout. These views depend on complete logging and describe records only.

The native companion includes an Apple Calendar bridge. Its flow explicitly selects source calendars and a date range, reads busy time, and previews add-only training exports. Native calendar permissions and physical-device behavior still need verification. Browser calendar file exchange is available below.

Calendar exchange is under **Fit my week**. Export creates an `.ics` file for supported sessions and optional weekly-review reminders; import reads supported busy periods from a calendar `.ics` file. This is user-controlled file exchange, not OAuth or live synchronization. Unsupported recurrence forms and named time zones are surfaced with warnings; review imported dates and time zones in your calendar before relying on them.

## Athlete toolkit

Open **My plan → Athlete toolkit** for race, strength, fueling, equipment, context and weekly-review tabs. Add A/B/C race events with sport, distance/elevation, taper notes and a checklist. For ultras, record aid-station details. These are planning notes, not race predictions or an automatically generated taper.

The strength tab provides a simple illustrated NHS adult strength foundation routine and lets you book, complete or skip sessions. It is source-linked guidance, not individualized strength coaching. The fueling log separates **planned** from **actual** food and drink and can record carbohydrate, fluid, session duration, tolerance (1–5) and notes. It helps you remember what you practiced; it does not prescribe intake targets. See [athlete-support evidence](../research/athlete-support.md).

Equipment records can associate selected workouts with shoes, a bike, trainer or other item. Distance and user-entered service/calibration intervals are bookkeeping reminders; unknown workout distances remain unknown. Context entries let you annotate illness, travel, menstrual cycle, return to training or another factor. They are not diagnoses and do not automatically modify sessions.

Weekly review summarizes recorded sessions, minutes, active days, logged strength and check-ins for a selected week. You can add a personal weekly endurance-minute goal and notes about what worked, what got in the way and a next step. Missing records do not mean rest days.

## Activity insights and recovery review

Insights distinguish the raw activity history from the records included in analysis. Use the analysis exclusion control to remove a duplicate or unwanted imported record from totals and comparisons; the original activity stays in history and can be included again. This does not delete it from Trainkit.

Planned/actual matching connects a calendar session with recorded activity. Where only part of a multisport workout was completed or matched, record it as a partial substitution so the display remains explicit. Sport summaries stay separate: running pace splits and comparable runs, cycling power and trainer-specific FTP history, and swimming distance/pace where available. Compare like measurement setups and review notes, conditions and source context. FTP changes, splits and matched sessions are descriptions, not proof of improved fitness or workout equivalence.

Recovery includes manual check-ins and available Health-derived metrics with source selectors. Review sleep, resting heart rate, HRV SDNN and training context separately. Missing readings remain missing, sources are not combined, and displayed comparisons are not readiness thresholds or clinical assessments.

## Optional: import a schedule you already own

In the plan library, expand **Advanced · add a custom schedule**, choose **Add custom schedule**, download the CSV template, and replace its example rows with your own schedule. Use one row per workout, one sport per imported plan, and keep the template's column names and order. Enter the week, session number, sport (`run`, `bike`, or `swim`), title, duration in minutes and/or distance in kilometres, and optional notes. Commas or line breaks inside a field should be enclosed in double quotes. An optional source URL must use HTTPS.

Importing creates a calendar plan from the data you provide; Trainkit does not verify it against the publisher's version. Schedule the plan by choosing its start date and training days. Only import workout text you have the right to use. The importer accepts CSV files up to 2 MB and up to 1,500 sessions.

## Log activities and check-ins

Use **Log activity** to record a run, ride or swim. Duration is required; distance, effort (RPE), notes and a benchmark label are optional. Leave unknown values blank instead of estimating them. Use the same benchmark label for repeat efforts you want to compare, and keep distance, route, conditions and effort as consistent as practical.

Check-ins record fatigue, stress and soreness separately. They are reflections, not a readiness score or medical assessment. Progress summaries describe recorded time, distance, pace and matching benchmark entries; they cannot establish fitness improvement or explain why a result changed.

## Track recovery

Open **Recovery** from the main navigation, or **View recovery** on Today. A quick check-in asks about fatigue, stress and soreness (1 = very little, 5 = very much). Expand **More details** for sleep hours and quality, mood, motivation, pain and location, feeling unwell, manual resting heart rate, HRV SDNN and notes. Sleep quality, mood and motivation use 1 = poor/low and 5 = good/high; pain uses 0–10. Blank optional measurements stay missing. Manual HRV accepts **SDNN in milliseconds**, not RMSSD. Use the date field to add or edit an earlier day; changing the date loads that day's saved entry or an empty form. History offers edit/delete controls.

Sleep, resting heart rate and HRV each have their own source selector and 14/28/90-day or one-year chart. Manual observations and Apple Health sources are separate. The latest observation shows its date even when stale. Comparisons use the median of the preceding 28 calendar days only after at least seven distinct observed days, excluding the latest observation. This is a display convention, not a readiness threshold or a clinical assessment. Check-in trends compare recorded daily means across consecutive seven-day periods, with coverage shown.

Training context uses actual logged activities, not planned workouts or calendar checkmarks. Session-RPE load is duration in minutes multiplied by the session's RPE, summed in arbitrary units. It is partial when activities lack RPE, and unavailable when none have it. Use the source selector if records from multiple devices overlap. A day without a log is not necessarily a rest day. Review recovery context alongside the source programme; **View plan** takes you back to adjust a session or weekly recovery day.

## Import an Apple Health snapshot

In the website/browser version, Health data is imported by a user-selected snapshot; Safari cannot access HealthKit automatically. To import a snapshot on iPhone, open Apple Health, tap your profile picture, choose **Export All Health Data**, and save the ZIP in Files. In Trainkit's **Your data** area, choose the ZIP, or an extracted `export.xml`. Processing happens in a browser worker. Supported records are running, cycling and swimming workouts, resting heart rate, asleep duration and HRV SDNN. Imported workouts are deduplicated; resting heart rate and HRV are averaged by day and source. Unsupported or invalid values may be skipped with an import note.

Sleep excludes in-bed/awake categories and combines overlapping asleep records within each source. Segments separated by at most 90 minutes form one session without counting the gaps; the source-local end date labels that session. Naps on the same end date are included. This attribution rule and device estimates can differ from Apple Health's own reconciliation. More than 24-hour sessions or source-day totals are omitted. Reimporting replaces the supplied daily aggregates rather than adding them again, and preserves other previously imported metric fields absent from the new snapshot. No individual sleep stages or HRV samples are stored after processing. The sleep-record limit is 200,000.

This is a snapshot. Export and import again whenever you want to refresh it. The raw XML/ZIP is not retained by Trainkit; normalized supported records and import metadata are saved in this browser. Inputs are limited to 250 MB, expanded XML to 500 MB, and two million source records. Keep the original export in Files if you may need it again.

## Back up, restore or delete data

If you used the earlier `trainkit-gamma.vercel.app` address, open [previous-device recovery](https://trainkit-gamma.vercel.app/?recover-device=1) in that original browser. Browser storage belongs to its address, so the new `trainkit.dev` origin cannot read the old records directly. Confirm prior use, download and privately review the backup, then sign in at the new address and review a restore. The old-origin recovery page never opens account records.

In **Your data**, download a JSON backup to keep a portable copy of your plans, logs, check-ins and imported records. Store it somewhere private: it contains health and training information. To restore, select the JSON file and confirm replacement. Restore replaces current personal data; download a current backup first if you need to keep it.

Encrypted file export protects the backup with your passphrase; keep it separately because Trainkit cannot recover it. Optional encrypted device transfer requires signing into the same verified account on both devices, privately copying its pairing code, and explicitly uploading or opening a version with the passphrase. The server stores ciphertext in a namespace derived from the account and pairing code. Restore is a reviewed replacement, without automatic upload, synchronization or merging.

If you used Trainkit on this device before accounts, open **Your data → Previous device data**, select **I used Trainkit on this device before accounts**, then choose **Download previous device backup**. These older records have no account owner and may belong to someone else on a shared device. Review the downloaded JSON privately, verify it is yours, then import it through the normal reviewed restore flow. No legacy data is read on opening this section, automatically assigned, uploaded or deleted. Older capability-only cloud collections remain separate; this account interface does not claim or retrieve them automatically.

You can delete the Apple Health import while keeping manual logs and plans, or clear the current account's local training data, recovery history and pairing code in this browser. This does not delete another account's records, the previous device records, or remote encrypted versions. Use **Delete cloud versions** separately when needed. Deletion cannot be undone unless you have a backup.

## Native iPhone HealthKit

The native iPhone app bundles the full Trainkit training interface and supports the same verified-email account through Clerk's native sign-in. Open **Your data → Apple Health**, check the separate automatic-upload consent, then choose **Connect Apple Health & sync**. Apple asks separately which Health types Trainkit may read. The app reads running, cycling and swimming workouts, asleep intervals, resting heart rate and HRV SDNN. It never writes to Apple Health. It begins with up to 365 days of history and uploads subsequent additions and deletions to your private Trainkit account, so the website and other signed-in devices can use the records too.

iOS schedules background updates, but timing depends on the operating system. Locked Health data, force-quitting the app, being offline or an expired sign-in can delay uploads; opening Trainkit retries pending work. Empty results may mean no samples or limited/denied Health access. Review access in Apple Health → profile → Apps → Trainkit. **Stop uploads on this iPhone** pauses this device and leaves already synced cloud records available. **Delete cloud Health records** removes the account's synced Health data and requires reconnecting each device; it does not erase Apple Health data. See [privacy notes](PRIVACY.md) and [iPhone build notes](../ios/README.md) for storage and sync details.

## Install on iPhone

Open Trainkit in Safari, sign in with your verified email, and use **Share → Add to Home Screen** to install the web app. The Home Screen web app uses the same account but cannot read HealthKit automatically. Login and session revalidation require connectivity. The separate native iPhone companion also uses that account and can read HealthKit after you opt in.
