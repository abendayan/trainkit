# Trainkit

Trainkit is an iPhone-friendly training planner and log for running, cycling and swimming. It puts published plan schedules on a calendar, records completed workouts, and can review local Apple Health export snapshots. It is a web app/PWA; it does not connect directly to HealthKit.

Deployed on Vercel: [trainkit-gamma.vercel.app](https://trainkit-gamma.vercel.app/). The connected workspace currently requires Vercel sign-in. On iPhone, open the app in Safari and use Share → Add to Home Screen. Start in **Plan library → Import from EXPL.SPACE**, or explore the separate demo first.

## Try it locally

Requires Node.js and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To create a production build, run `npm run build`; to run the project checks, run `npm test`. The app can also be served locally with `npm run preview` after building.

## What it includes

- Plan library for all three sports, including NHS Couch to 5K intervals, plus a searchable directory of 41 curated running guides from C25K through 100-mile plans.
- Three indoor cycling additions (ROUVY José Hermida, HYCYS one-hour plan and ROUVY Push Harder), plus Swimathon's very beginner 400 m progression and SwimJim's beginner main-set progression. Sport filters show each plan's actual session count and frequency; full workouts remain at their published sources.
- An EXPL importer with 34 dynamic running plans. Anchor the selected date to the goal race (the default) or to the final source day; race plans can retain recovery days after the goal, with original day and rest-day offsets preserved.
- Personal plan import using the CSV template in the library.
- Preview and swap weekly training/recovery days for one week or the remaining plan, with completed sessions and named races protected.
- Manual activity logs, separate fatigue/stress/soreness check-ins, and progress summaries based on recorded sessions.
- Sport-specific pace/speed history with 8-week, 6-month, 1-year and full-history views, source filters, and repeatable benchmark comparisons.
- Recovery hub with quick daily check-ins, optional sleep/quality, mood, motivation, pain/illness, source-specific sleep/RHR/HRV trends and session-RPE training context. Historical entries can be edited; existing backups remain compatible.
- Optional Apple Health XML/ZIP import for supported running, cycling and swimming workouts, resting heart rate, asleep duration and HRV SDNN.
- JSON backup and restore, plus controls to remove imported records or all personal data.

Some library entries are guides to follow at their publisher, and some books or paid plans require the original source. Trainkit does not reproduce every plan or replace source instructions. See [the user guide](docs/USER_GUIDE.md) and [privacy notes](docs/PRIVACY.md) for details.

## Project

Source code: [github.com/abendayan/trainkit](https://github.com/abendayan/trainkit)

NHS schedule data is attributed in the app and licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The NHS plan is available at [NHS Couch to 5K](https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/); Trainkit is not endorsed by the NHS. Other plans and guide listings link to their respective publishers. A directory entry or plan import does not grant rights to redistribute copyrighted schedules.

## Scope and limits

Trainkit stores health and training data in this browser's IndexedDB. There is no account, cross-device sync, native HealthKit bridge, automatic wearable refresh, medical diagnosis, or coaching guarantee. Browser storage can be evicted; download a private backup if you need to preserve your records. The plan directory is curated and expandable, not exhaustive. Use the original plan's safety guidance and instructions.
