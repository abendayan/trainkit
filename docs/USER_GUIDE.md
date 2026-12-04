# Trainkit user guide

Trainkit helps place a published endurance plan into a usable calendar and keep a record of what you actually do. Calendar sessions and recorded activities are separate: checking off or moving a plan session does not create a workout log.

## Set up your calendar

Open **Plans** to browse running, cycling and swimming programmes. The library includes 34 dynamic running plans loaded from EXPL.SPACE, source-based programmes such as NHS Couch to 5K, and a curated directory of 41 running guides. Many directory entries are links to a guide, paid programme or book rather than a complete in-app schedule. Follow the linked source for instructions, progression, prerequisites and safety context.

Choose a plan and provide its start date, available training days and weekly time budget. The calendar shows the planned sessions and flags budget conflicts. You can move, shorten, mark done or skip a scheduled session. The calendar is a planning aid; it does not automatically stack missed workouts. For an EXPL plan, choose either **Goal race** or **Final source day** as the date anchor. Goal race is the default: when the source contains a goal marker, Trainkit places that day on your selected date and keeps any recovery days afterward. For plans without a goal marker, the selected date anchors the final source day. Choose Final source day when you want the date to include all post-race recovery. Both options preserve source day offsets and rest days. EXPL content is fetched when requested, so plan import needs a network connection.

You can combine plans, but the combined schedule is your choice and may exceed your available time. Check each plan's prerequisite and source instructions before starting.

Use the sport buttons in **Plan library** to find cycling or swimming plans. For very beginner swimming, **Swimathon 400 m** starts at 75 m in three 25 m swims, with two sessions scheduled weekly. You should already be able to swim 25 m safely; otherwise start with adult lessons in a supervised pool. The later **SwimJim beginner** progression labels main-set distances, which exclude warm-up, kickboard work and cooldown; whole-session totals are intentionally left unknown. Open each source for the complete instructions.

Indoor cycling options include **José Hermida** (two rides weekly), **HYCYS one-hour indoor plan** (three one-hour rides weekly), and the more demanding **Push Harder** progression. They are intended for a trainer, with workouts followed through the linked publisher. ROUVY requires a compatible setup and provider access; check its current subscription terms. Trainkit schedules these sessions and tracks your recorded rides, but does not connect to or control the trainer.

To rearrange weekdays, open **My plan → Your programmes → Change weekly days**. Choose **Move a recovery day**, select the current and new recovery weekdays, then choose an apply-from date and either **This week only** or **Remaining plan**. The workout on the new recovery day moves to the old recovery day. **Swap training days** exchanges all sessions on two weekdays instead. Review the before/after calendar and dated changes before saving: plans with varying weeks may have workouts on both selected days. Only the selected programme changes. You can still move individual sessions by opening them in the calendar.

Past dates and completed/skipped sessions stay in place. With **Keep named race dates fixed** selected, explicit race/goal-event titles also stay in place. A week is left unchanged if one side of its swap is protected. Warnings flag newly consecutive running days and overlap with another programme; check the source plan's recovery guidance before applying. Source workout details and existing time blocks are preserved.

## Import a plan you already own

In the plan library, choose **Import a schedule**, download the CSV template, and replace its example rows with your own schedule. Use one row per workout, one sport per imported plan, and keep the template's column names and order. Enter the week, session number, sport (`run`, `bike`, or `swim`), title, duration in minutes and/or distance in kilometres, and optional notes. Commas or line breaks inside a field should be enclosed in double quotes. An optional source URL must use HTTPS.

Importing creates a calendar plan from the data you provide; Trainkit does not verify it against the publisher's version. Schedule the plan by choosing its start date and training days. Only import workout text you have the right to use. The importer accepts CSV files up to 2 MB and up to 1,500 sessions.

## Log activities and check-ins

Use **Log activity** to record a run, ride or swim. Duration is required; distance, effort (RPE), notes and a benchmark label are optional. Leave unknown values blank instead of estimating them. Use the same benchmark label for repeat efforts you want to compare, and keep distance, route, conditions and effort as consistent as practical.

Check-ins record fatigue, stress and soreness separately. They are reflections, not a readiness score or medical assessment. Progress summaries describe recorded time, distance, pace and matching benchmark entries; they cannot establish fitness improvement or explain why a result changed.

## Import an Apple Health snapshot

Trainkit does not read Health automatically. To import a snapshot on iPhone, open Apple Health, tap your profile picture, choose **Export All Health Data**, and save the ZIP in Files. In Trainkit's **Your data** area, choose the ZIP, or an extracted `export.xml`. Processing happens in a browser worker. Supported records are running, cycling and swimming workouts plus resting heart-rate samples. Imported workouts are deduplicated, and resting heart rate is averaged by day and source. Unsupported or invalid values may be skipped with an import note.

This is a snapshot. Export and import again whenever you want to refresh it. The raw XML/ZIP is not retained by Trainkit; normalized supported records and import metadata are saved in this browser. Inputs are limited to 250 MB, expanded XML to 500 MB, and two million source records. Keep the original export in Files if you may need it again.

## Back up, restore or delete data

In **Your data**, download a JSON backup to keep a portable copy of your plans, logs, check-ins and imported records. Store it somewhere private: it contains health and training information. To restore, select the JSON file and confirm replacement. Restore replaces the current personal data in this browser; download a current backup first if you need to keep it.

You can delete the Apple Health import while keeping manual logs and plans, or delete all personal Trainkit data from this browser. Deletion cannot be undone unless you have a backup.

## Install on iPhone and work offline

Open Trainkit in Safari. Use **Share → Add to Home Screen** to install it. After the first successful visit, the app shell can load offline. Online access is still needed for new EXPL imports, and browser storage limits and eviction continue to apply offline. A different browser or device has separate data; there is no account sync. Back up regularly.
