# Trainkit

Trainkit is an iPhone-friendly training planner and log for running, cycling and swimming. It combines published plan calendars, weekly availability, workout logging, recovery review and athlete planning tools. The website supports Apple Health export snapshots and account-scoped native Health uploads. The native companion uses Clerk's native email authentication and a read-only HealthKit bridge with separate upload consent; physical-device sign-in and background-delivery checks remain required.

Deployed on Vercel: [trainkit.dev](https://trainkit.dev/). The previous `trainkit-gamma.vercel.app` address redirects to this owned domain for production email authentication. Public production access uses a Trainkit email account through Clerk; a Vercel account is not required. Deployment protection applies to previews. On iPhone, open the app in Safari, sign in and verify your email, then use Share → Add to Home Screen. Start in **Plan library → Preview & start**, or explore the separate demo after signing in.

## Try it locally

Requires Node.js, npm and a configured Clerk application. Vercel injects deployment values; for local development, pull the linked project's development environment into ignored `.env.local`. See [`.env.example`](.env.example) for variable names; both Clerk keys must use the same Clerk instance. Local authentication stays locked until valid development values are available. Sign-in and server session verification require a network connection.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To create a production build, run `npm run build`; to run the project checks, run `npm test`. The app can also be served locally with `npm run preview` after building.

## Built-in plans

The main library has 27 ready-to-start plans and courses: NHS Couch to 5K; 18 locally bundled EXPL.SPACE schedules (13 Pfitzinger and five Hansons); adult learn-to-swim foundations, Swimathon 400 m and SwimJim beginner swimming; three indoor cycling plans (two repeatable TWHEELS weeks and BODY BIKE's six-week plan); Andrew Miller Coaching's 25-week 100-mile plan; and California Triathlon's complete 12-week sprint schedule. Preview every week or skill and open source notes before starting. Where a publisher leaves a measurement unspecified, Trainkit does not fill it in with a guess.

The learn-to-swim course follows U.S. Masters Swimming’s nine-skill teaching progression, with all lesson instructions in the app. It starts without a swimming-distance prerequisite and requires a qualified adult swim instructor in the water. Only the current skill is booked; learners can repeat or pause it, and advance after confirming instructor agreement. These are skill stages, not a nine-week programme. Breath-holding challenges are omitted as a disclosed safety adaptation.

All 34 EXPL snapshots remain bundled for provenance and legacy use; the remaining ten MEE and six Higdon schedules are source-guide entries hidden from the ready-to-start list because their complete prescriptions or cross-training details are not verified. EXPL schedule descriptions and additional running terminology guidance are available in the app. The original books offer optional method and training context; they are not needed to read the daily prescriptions displayed by Trainkit. Source filenames and SHA-256 hashes accompany the bundled snapshots, and the repository updater retrieves source JSON to regenerate them.

On fixed-calendar plans such as EXPL and Andrew Miller's ultra plan, choose the applicable start, goal-race or final-source date. A detected race day anchors to the goal date by default and keeps any post-race continuation or recovery days afterward. Source day offsets and rest days remain in place. Other plans let you choose training weekdays.

The 41-item running directory is a separate, collapsed collection of external guide and book references, not ready-to-start schedules. Other source-linked entries remain available for existing enrollments. The main library contains global plans; personal CSV schedules are added through the optional advanced importer. Import only schedules you have the right to use.

Trainkit also supports combined availability planning, reviewed schedule adjustments and source-plan alternatives, recent plan-fit comparisons, planned/actual matching, sport-specific insight (including FTP and running splits), duplicate exclusion from analysis while retaining raw history, recovery review, race checklists, NHS strength foundations, fueling tolerance logs, equipment tracking and weekly personal review. Calendar integration is `.ics` file exchange for a supported subset, not live OAuth synchronization. See [the user guide](docs/USER_GUIDE.md), [feature status](docs/FEATURE_STATUS.md) and [privacy notes](docs/PRIVACY.md).

## Project

Source code: [github.com/abendayan/trainkit](https://github.com/abendayan/trainkit)

Plans link to their publishers and include source notes. NHS Couch to 5K is available at [the NHS plan page](https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/); Trainkit is not endorsed by the NHS. For licensing, attribution and permitted reuse, consult each source's current terms. A source link or user-provided import does not grant redistribution rights or imply publisher endorsement.

## Scope and limits

Records saved on the previous Vercel address remain on that browser origin. Use [previous-device recovery](https://trainkit-gamma.vercel.app/?recover-device=1) in the original browser to explicitly download them, then review and restore the backup in your email account at `trainkit.dev`. This recovery page only accesses unowned records saved before accounts; it never opens account storage.

Trainkit verifies a Clerk session and its primary email before opening account data. Training state, local recovery history and pairing codes are separated by account within each browser profile. Local storage and ordinary JSON backups are not encrypted; encrypted file export and explicit encrypted Vercel device transfer are available. Cloud access requires the verified account plus its pairing code, stores ciphertext under hashed account and pairing namespaces, and does not automatically upload, sync or merge devices.

Records saved before accounts remain separate and are never automatically assigned. Their original device owner can explicitly download them in **Your data → Previous device data**, review ownership privately, then import a backup into their account. Older capability-only cloud collections remain in their old namespace without an automatic ownership claim. Signing in or revalidating a session requires connectivity; earlier offline checks do not establish offline access through the account gate. The native companion needs secure native authentication and signed physical-device verification before its HealthKit flow is available. The running reference directory is curated and not exhaustive. Use each plan's prerequisites and safety guidance. Trainkit does not execute or control workouts.
