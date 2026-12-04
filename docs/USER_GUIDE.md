# Trainkit user guide

Trainkit helps place a published endurance plan into a usable calendar and keep a record of what you actually do. Calendar sessions and recorded activities are separate: checking off or moving a plan session does not create a workout log.

## Set up your calendar

Open **Plan library** to browse 25 ready-to-start global calendars: NHS Couch to 5K; 18 locally bundled EXPL.SPACE running plans (13 Pfitzinger and five Hansons); Swimathon 400 m and SwimJim beginner swimming; three indoor cycling plans (two repeatable TWHEELS weeks and BODY BIKE's six-week programme); and Andrew Miller Coaching's 25-week 100-mile plan. The EXPL snapshot contains 34 plans total; ten MEE and six Higdon entries are guide-only and hidden from the main library because complete prescriptions or cross-training details are not verified. Use the sport filters and search to find an in-app plan. Starting the bundled plans does not require a plan import or a live EXPL request.

Expand **Books and external references** to browse 41 curated running guide and book links; these are references, not ready-to-start schedules. Other older guide-only programmes are also hidden from the main library but remain available to existing enrollments. Personal schedules you add are stored separately and are not listed in the main global catalog.

Choose **Preview & start** on a plan card to read its sessions before enrolling. The preview shows all weeks using a week selector, with the public workout instructions included in the app and line breaks preserved. Expand **Source & plan notes** for provenance and the publisher link. After enrolling, open any calendar session to see its workout. The main library contains global plans only; personal plans you add with the optional CSV importer do not appear in that catalog. The calendar shows planned sessions and flags budget conflicts. You can move, shorten, mark done or skip a scheduled session. Missed sessions are not automatically stacked. Marking a session done changes the plan calendar; use **Log activity** separately to record the workout you actually did.

For fixed-calendar plans, choose how to anchor its dates: **Goal race**, **Start date**, or **Final day**. EXPL plans default to Goal race. When a source goal day is detected, that day lands on the selected date and any post-race recovery days remain afterward. For plans without a detected goal day, the selected date anchors the final source day. Choose Final day when you want the selected date to include all post-race recovery. These choices retain original daily offsets and rest days. The 34 EXPL schedules are bundled snapshots, so the in-app catalogue is available locally; the EXPL updater is a repository maintenance tool.

For weekday-based calendars, choose available training weekdays and a start date. The weekly time budget helps flag conflicts; it does not change the source prescription automatically. Combining plans is your choice and may exceed your available time. Check each plan's prerequisites and source instructions before starting.

The two swimming plans include complete in-app workout instructions. **Swimathon 400 m** starts with three separate 25 m swims and schedules two sessions per week. You should already be able to swim 25 m safely; otherwise start with adult lessons in a supervised pool. **SwimJim beginner** includes a warm-up, kickboard work, main set and cooldown; the source does not specify the cooldown distance, so whole-session totals remain unknown. Follow the source for context and safety guidance.

Indoor cycling options include two repeatable TWHEELS sessions (a 15-minute starter week and a 25-minute base week) and **BODY BIKE FTP improvement**, a 60-minute ride repeated three times weekly for six weeks. Full timed phases and workout instructions are shown in the app. TWHEELS resistance numbers apply only to its 32-level bike; use effort and cadence when riding another trainer. BODY BIKE's plan is a demanding next step and requires an established FTP and suitable power measurement. Trainkit schedules and records rides but does not connect to or control a trainer.

The **100-mile trail ultra** plan is for established trail runners, not new runners. It spans 25 weeks (175 calendar days), with 149 scheduled entries including 24 optional Monday runs and 16 fully specified interval workouts. Its race starts on the selected goal date (day offset 173) and may continue the following day, as the source describes. Full daily prescriptions and interval recovery details are shown in Trainkit. The source does not prescribe a numeric warm-up or cooldown for continuous easy runs, so none is added. In EXPL plans, common terms such as general aerobic, recovery, lactate threshold, strides, VO2max, marathon pace and half-marathon pace have short explanatory notes. Mile conversions are shown in kilometres rounded to at least one decimal (1 mile = 1.6 km). Corrections are disclosed, including the 18-mile conversion (28.97 km; the source says 34 km) and a Hansons 10-mile long-run distance missing from the source's numeric field. Consult the linked source for broader training method and context; its book is optional for following the daily text shown here.

To rearrange weekdays, open **My plan → Your programmes → Change weekly days**. Choose **Move a recovery day**, select the current and new recovery weekdays, then choose an apply-from date and either **This week only** or **Remaining plan**. The workout on the new recovery day moves to the old recovery day. **Swap training days** exchanges all sessions on two weekdays instead. Review the before/after calendar and dated changes before saving: plans with varying weeks may have workouts on both selected days. Only the selected programme changes. You can still move individual sessions by opening them in the calendar.

Past dates and completed/skipped sessions stay in place. With **Keep named race dates fixed** selected, explicit race/goal-event titles also stay in place. A week is left unchanged if one side of its swap is protected. Warnings flag newly consecutive running days and overlap with another programme; check the source plan's recovery guidance before applying. Source workout details and existing time blocks are preserved.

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

Trainkit does not read Health automatically. To import a snapshot on iPhone, open Apple Health, tap your profile picture, choose **Export All Health Data**, and save the ZIP in Files. In Trainkit's **Your data** area, choose the ZIP, or an extracted `export.xml`. Processing happens in a browser worker. Supported records are running, cycling and swimming workouts, resting heart rate, asleep duration and HRV SDNN. Imported workouts are deduplicated; resting heart rate and HRV are averaged by day and source. Unsupported or invalid values may be skipped with an import note.

Sleep excludes in-bed/awake categories and combines overlapping asleep records within each source. Segments separated by at most 90 minutes form one session without counting the gaps; the source-local end date labels that session. Naps on the same end date are included. This attribution rule and device estimates can differ from Apple Health's own reconciliation. More than 24-hour sessions or source-day totals are omitted. Reimporting replaces the supplied daily aggregates rather than adding them again, and preserves other previously imported metric fields absent from the new snapshot. No individual sleep stages or HRV samples are stored after processing. The sleep-record limit is 200,000.

This is a snapshot. Export and import again whenever you want to refresh it. The raw XML/ZIP is not retained by Trainkit; normalized supported records and import metadata are saved in this browser. Inputs are limited to 250 MB, expanded XML to 500 MB, and two million source records. Keep the original export in Files if you may need it again.

## Back up, restore or delete data

In **Your data**, download a JSON backup to keep a portable copy of your plans, logs, check-ins and imported records. Store it somewhere private: it contains health and training information. To restore, select the JSON file and confirm replacement. Restore replaces the current personal data in this browser; download a current backup first if you need to keep it.

You can delete the Apple Health import while keeping manual logs and plans, or delete all personal Trainkit data from this browser. Deletion cannot be undone unless you have a backup.

## Install on iPhone

Open Trainkit in Safari and use **Share → Add to Home Screen** to add it to your Home Screen. Personal data remains in that browser on that device; there is no account sync. Back up regularly. Offline behavior is not a supported or verified promise.
