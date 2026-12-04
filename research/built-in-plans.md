# Built-in plan library

Research and product record checked 4 December 2026. The main library has **26 ready-to-start global plans and courses**. It contains complete daily prescriptions where the public source provides them, along with source-specific notes. This is a selected library, not an exhaustive directory of every known training plan. CSV-imported personal plans are managed separately and do not appear in the main library.

## Ready-to-start plans

- **Running (20):** NHS Couch to 5K; 18 EXPL.SPACE schedules (13 Pfitzinger and five Hansons); and Andrew Miller Coaching's 25-week 100-mile trail plan.
- **Swimming (3):** adult learn-to-swim foundations, Swimathon 400 m and SwimJim beginner.
- **Cycling (3):** TWHEELS Cardio start and Base endurance repeatable weeks, and BODY BIKE's six-week FTP programme.

The NHS, swimming, cycling and Andrew Miller workouts show the published daily instructions available from their linked sources. EXPL descriptions are shown with additional plain-language explanations of common running terms. Where a source does not prescribe an exact warm-up or cooldown distance, Trainkit does not invent one. Check the prerequisites and source notes before enrolling; workout prescriptions do not replace broader training method, preparation or safety context.

### Adult learn-to-swim course

The [USMS Adult Learn-to-Swim Volunteer Teacher Swim Lesson Guide](https://www.usms.org/alts/alts_aprilvolunteerguide.pdf) supplies the nine general teaching skills (pages 2–5). Trainkit keeps that order and paraphrases the practical instructions, adding initial confidence/entry context from the same guide. The learner needs no swimming-distance prerequisite. Practice requires a qualified adult swimming instructor in the water in a supervised pool at standing depth. These are skill stages, not publisher-defined weekly lessons; readiness descriptions are qualitative prompts for the instructor’s assessment, not certification pass marks.

The app books only the current skill. Repeating, pausing or moving it never unlocks later skills. Instructor-reviewed completion reveals the next lesson, provisionally booked a week later as a movable app convenience. All course instructions and source attribution are bundled. Existing calendar/status storage also preserves course progress without a schema migration.

Safety adaptations omit the guide’s increasing breath holds and breath-hold distance challenges, and avoid forced repetitions. Learners breathe whenever needed and stop/stand when uncomfortable. These changes follow [CDC drowning prevention guidance](https://www.cdc.gov/drowning/prevention/index.html) and the [joint Red Cross/YMCA/USA Swimming hypoxic-blackout statement](https://www.redcross.org/content/dam/redcross/training-services/scientific-advisory-council/2022-Hypoxic-Blackout-Joint-Statement-Red-Cross-Y-USA-Swimming-1-10-2022.pdf). The app is a study companion to supervised teaching, not a USMS-certified course or a guarantee of swimming competence.

### EXPL snapshot and eligibility

`src/data/expl-builtins.json` retains all **34** source snapshots. In total, they contain 3,185 non-rest schedule entries; 120 explicit rest or optional cross-training entries are preserved as rest-day gaps rather than shown as running workouts. Eighteen plans have sufficient verified running workout content for the ready-to-start library: 13 Pfitzinger and five Hansons plans. The other ten MEE and six Higdon schedules are marked guide-only and hidden from the main library because their full prescriptions or cross-training representation have not been verified.

The EXPL website transcribes published books. For the 18 ready-to-start schedules, daily workout descriptions and explanatory running notes are available in Trainkit; the source books provide optional methodology and further context, not missing daily workout text needed to follow those in-app descriptions. Mile distances are converted to kilometres, with at least one decimal shown (1 mile = 1.6 km). Known corrections are identified in the app, including 18 miles converted to 28.97 km (the source says 34 km) and a Hansons 10-mile long-run distance restored where its numeric field is zero. Common terms such as general aerobic, recovery, lactate threshold, strides, VO2max and race-pace abbreviations are explained without replacing more specific source instructions. Exact warm-up or cooldown distances are not invented where the source leaves them unspecified.

The source URL for the snapshot catalog is `https://www.expl.space/resources/plans.json`. Its retrieval date and SHA-256 hash, plus the source filename and SHA-256 hash for each plan, are recorded in the JSON. `scripts/update-expl-builtins.mjs` is a maintainer-run network updater that fetches the source catalog and files, checks their expected shape, recalculates hashes, and rewrites the local snapshot. The app reads its bundled copy; using the built-in EXPL plans does not fetch a live catalog. Review data and source changes before accepting an updated snapshot.

### Other running references

The app also keeps a collapsed, curated directory of 41 running guides and books as external references. It is not a ready-to-start schedule catalogue. Separately, guide-only programme definitions from the legacy library remain available to existing enrollments while staying out of the main ready-to-start list. In particular, the six Higdon and ten MEE EXPL entries above are not presented as complete in-app plans.

## Plan previews and calendars

Plan cards open **Preview & start**. The preview can display every week and the full multiline workout text. The source and provenance notes are collapsed until opened. Calendar session views show the workout prescription with line breaks intact.

Fixed calendars preserve source day offsets and rest days. Enrollment can anchor a schedule to its start, a detected goal date, or its final source day where available. EXPL plans with a detected goal day place that event on the selected race date by default; any later recovery entries stay afterward. Choosing final source day places the last day on the selected date. The Andrew Miller plan is 25 weeks / 175 calendar days, with 149 entries: 24 optional Monday runs and 16 interval recipes. Its goal race begins on day offset 173 and the source indicates that the same race may continue the following day. The race is one event, not two separate races.

## Source notes and reuse limits

- [NHS Couch to 5K](https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/)
- [Swimathon 400 m plan](https://static1.squarespace.com/static/616460a14335755190c95f3b/t/678f6c1e9e08211137951832/1737452582587/10-week-400m%2B2025.pdf) and [SwimJim beginner workouts](https://www.swimjim.com/blog/swim-workouts-for-beginners)
- [TWHEELS indoor-bike training](https://twheels.ch/en/pages/training-indoorbike) and [BODY BIKE training sections](https://body-bike.com/wp-content/uploads/2024/12/Good-advice-training-sections-with-watt.pdf)
- [Andrew Miller Coaching 100-mile plan](https://www.andrewmillercoaching.com/uploads/b/88b71a40-26ec-11ec-8121-71ecb42e84ba/3c13ecf0-970a-11ee-bf6b-91354db3f64e.pdf)
- EXPL.SPACE catalog and resource files linked through the bundled snapshot.
- Running terminology: [Pfitzinger's Human Kinetics webinar slides](https://www.humankinetics.com/AcuCustom/Sitename/DAM/091/Marathon_Training_webinar_2013.pdf), [Faster Road Racing](https://us.humankinetics.com/products/faster-road-racing), [Hansons marathon strength-workout definitions](https://lukehumphreyrunning.com/marathon-strength-workouts/) and the [Hansons beginner half-marathon key](https://s3.us-central-1.wasabisys.com/hansons/Beginner_Half_Marathon_-_3.15.pdf).

Trainkit links to the original sources, records provenance and does not claim author or publisher endorsement. This research record does not grant a licence to redistribute plans, books or protected material. Consult each source's current terms before reuse. A source link or user-supplied CSV does not grant redistribution rights.

See also [published plan research](published-plans.md) and [indoor and beginner plan research](indoor-and-beginner-plans.md).
