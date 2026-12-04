# Trainkit

Trainkit is an iPhone-friendly training planner and log for running, cycling and swimming. It puts published plan schedules on a calendar, records completed workouts, and can review local Apple Health export snapshots. It is a web app/PWA; it does not connect directly to HealthKit.

Deployed on Vercel: [trainkit-gamma.vercel.app](https://trainkit-gamma.vercel.app/). The connected workspace currently requires Vercel sign-in. On iPhone, open the app in Safari and use Share → Add to Home Screen. Start in **Plan library → Preview & start**, or explore the separate demo first.

## Try it locally

Requires Node.js and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To create a production build, run `npm run build`; to run the project checks, run `npm test`. The app can also be served locally with `npm run preview` after building.

## Built-in plans

The main library has 26 ready-to-start plans and courses: NHS Couch to 5K; 18 of the locally bundled EXPL.SPACE schedules (13 Pfitzinger and five Hansons); adult learn-to-swim foundations, Swimathon 400 m and SwimJim beginner swimming; three indoor cycling plans (two repeatable TWHEELS weeks and BODY BIKE's six-week plan); and Andrew Miller Coaching's 25-week 100-mile plan. These plans include the available daily workout prescriptions in the app, so no plan import is required. Preview every week or skill and open source notes before starting. Where a publisher leaves a measurement unspecified, Trainkit does not fill it in with a guess.

The learn-to-swim course follows U.S. Masters Swimming’s nine-skill teaching progression, with all lesson instructions in the app. It starts without a swimming-distance prerequisite and requires a qualified adult swim instructor in the water. Only the current skill is booked; learners can repeat or pause it, and advance after confirming instructor agreement. These are skill stages, not a nine-week programme. Breath-holding challenges are omitted as a disclosed safety adaptation.

All 34 EXPL snapshots remain bundled for provenance and legacy use; the remaining ten MEE and six Higdon schedules are source-guide entries hidden from the ready-to-start list because their complete prescriptions or cross-training details are not verified. EXPL schedule descriptions and additional running terminology guidance are available in the app. The original books offer optional method and training context; they are not needed to read the daily prescriptions displayed by Trainkit. Source filenames and SHA-256 hashes accompany the bundled snapshots, and the repository updater retrieves source JSON to regenerate them.

On fixed-calendar plans such as EXPL and Andrew Miller's ultra plan, choose the applicable start, goal-race or final-source date. A detected race day anchors to the goal date by default and keeps any post-race continuation or recovery days afterward. Source day offsets and rest days remain in place. Other plans let you choose training weekdays.

The 41-item running directory is a separate, collapsed collection of external guide and book references, not ready-to-start schedules. Other source-linked entries remain available for existing enrollments. The main library contains global plans; personal CSV schedules are added through the optional advanced importer. Import only schedules you have the right to use.

Trainkit also supports manual activity logs, recovery check-ins and trends, optional Apple Health XML/ZIP snapshots, and JSON backup/restore. See [the user guide](docs/USER_GUIDE.md) and [privacy notes](docs/PRIVACY.md) for usage and data handling. The app does not connect directly to HealthKit.

## Project

Source code: [github.com/abendayan/trainkit](https://github.com/abendayan/trainkit)

Plans link to their publishers and include source notes. NHS Couch to 5K is available at [the NHS plan page](https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/); Trainkit is not endorsed by the NHS. For licensing, attribution and permitted reuse, consult each source's current terms. A source link or user-provided import does not grant redistribution rights or imply publisher endorsement.

## Scope and limits

Trainkit stores health and training data in this browser's IndexedDB. There is no account, cross-device sync, native HealthKit bridge, automatic wearable refresh, medical diagnosis, or coaching guarantee. Browser storage can be evicted; download a private backup if you need to preserve your records. The running reference directory is curated and not exhaustive. Use each plan's prerequisites and safety guidance. Offline operation is not currently documented as a supported feature.
