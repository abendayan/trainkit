# Published beginner plans: implementation research

Checked 4 December 2026 against original publisher material. Keep the published plan identity, external source, app scheduling choices, and any app-created advice visibly distinct. Publicly readable and free to follow do not mean free to republish. This research supports a conservative source-linked MVP; it does not establish a blanket licence to reconstruct restricted plans.

## Recommended MVP choices

| Sport | Published plan | Representation |
| --- | --- | --- |
| Running | NHS Couch to 5K | Nine weeks, 27 sessions. Factual interval data with source link; OGL reuse subject to NHS terms below. |
| Cycling | British Cycling, 8-week Sofa to 50km | Eight weeks, **25 rides**, numeric calendar metadata and external PDF guide. Week 8 has four rides. |
| Swimming | Swim England, Swimming Fitness Training Plan | 20 ordered pool sessions; distance metadata and external guide. User-selected frequency, rather than a claimed publisher-defined week count. |

Do not describe all three as triathlon plans or combine them into a publisher-approved multi-sport schedule. They are separate programmes. An app calendar that places sessions on dates is an app feature.

## Running: NHS Couch to 5K

[Official complete plan](https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/).

Nine weeks; three runs weekly; rest between runs. Every session adds a five-minute walk before and after. Goal: 30 minutes running, without a promised 5km distance. Beginners can repeat sessions/weeks. Consult a GP if worried about health.

Minutes below: R = run, W = walk; columns are session 1/2/3. Identical columns mean repeat the same session.

| Week | Session 1 | Session 2 | Session 3 |
| --- | --- | --- | --- |
| 1 | (R1 W1.5)×7 R1 | same | same |
| 2 | (R1.5 W2)×5 R1.5 | same | same |
| 3 | R1.5 W1.5 R3 W3 R1.5 W1.5 R3 | same | same |
| 4 | R3 W1.5 R5 W2.5 R3 W1.5 R5 | same | same |
| 5 | R5 W3 R5 W3 R5 | R8 W5 R8 | R20 |
| 6 | R5 W3 R8 W3 R5 | R10 W3 R10 | R25 |
| 7 | R25 | same | same |
| 8 | R28 | same | same |
| 9 | R30 | same | same |

### NHS licence implementation

[NHS terms, sections 3.3–3.11](https://www.nhs.uk/our-policies/terms-and-conditions/) permit copyright/database reuse under [OGL v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/), including commercial reuse, subject to exclusions. Logos, third-party material, identifiable-person media and medical devices are excluded. Do not imply endorsement or charge specifically for NHS content.

Unchanged content needs per-instance NHS attribution linking to its article, a copied date or refresh at least every seven days, and a prominent licence statement. Adapted content uses the OGL public-sector attribution and must not be presented as NHS-attributed adapted guidance. Terms recommend daily refresh. Their rendered section 3.6(b) has a visibly incomplete list; read it before implementing an attribution policy.

The [NHS exclusions page](https://www.nhs.uk/our-policies/terms-and-conditions/content-not-licensed-for-re-use/) does not list Better Health among excluded websites; exclusions may be incomplete. Reuse plain schedule data, not app assets, audio, images or branding. For simplified app session text use “Contains public sector information licensed under the Open Government Licence v3.0.” Link the official plan separately as the original reference; never imply the app’s adaptations have NHS approval. A guide-only representation is also available.

## Cycling: British Cycling 8-week Sofa to 50km

[Official programme overview](https://www.britishcycling.org.uk/knowledge/article/izn20151216-Beginner-8-week-Sofa-to-50km-Training-Plan-0) and [weekly guidance](https://www.britishcycling.org.uk/knowledge/article/izn20151222-Beginner-Weeks-1-8-of-Sofa-to-50km-training-plan-0).

For novices, including sedentary starters; publisher recommends consulting a doctor before a structured programme. Requires a roadworthy bicycle and road handling confidence; publisher expects at least two road rides weekly. Usually three rides a week, with optional cross-training. It is an outdoor cycling programme, not a stationary-bike-only plan.

### Verified numeric calendar metadata

The [British Cycling PDF hosted by Macmillan](https://www.macmillan.org.uk/assets/8-week-sofa-to-50km.pdf) redirects to [this current document](https://www.macmillan.org.uk/dfsmedia/1a6f23537f7f4519bb0cf14c45b2a629/2213-10061/cycling-8-week-sofa-to-50km). It is eight pages, one week per page. These are ride durations in minutes, not copied coaching instructions:

| Week / PDF page | Tuesday | Thursday | Saturday | Sunday |
| --- | --- | --- | --- | --- |
| 1 | 30 | 30 | — | 30 |
| 2 | 45 | 45 | — | 60 |
| 3 | 60 | 60 | — | 90 |
| 4 | 60 | 60 | — | 120 |
| 5 | 60 | 30 | — | 60 |
| 6 | 60 | 60 | — | 150 |
| 7 | 60 | 60 | — | 90 |
| 8 | 30 | 30 | 20 | **50km; duration unspecified** |

Link each calendar item to the PDF, optionally appending `#page=<week>`; provide the overview as a fallback. The durations alone are incomplete workout guidance: tempo/hill efforts change across the programme. Label the item e.g. “Week 6 · Ride 1 · 60 min”, with “Open publisher workout” for instructions.

### Cycling reuse boundary

[British Cycling website terms, section 4](https://www.britishcycling.org.uk/staticcontent/Website-Terms-and-Conditions-0) reserve rights and prohibit copying, derivative works and commercial exploitation without a licence. Personal printing/downloading is limited permission. Macmillan hosting is evidence of publication, not a general reuse licence.

No permissive licence was found. Retain only necessary identifiers, a brief factual description, numeric metadata and links. Do not bundle the PDF, reconstruct its complete coaching content, scrape member services or imply a partnership. Numeric facts and original UI wording reduce copying but do not conclusively settle database, contractual or substantial-part questions. A strict no-permission fallback is a plan card plus external guide and user-entered calendar/logging; obtain publisher permission before distributing full workouts.

## Swimming: Swim England Swimming Fitness Training Plan

[Official 20-session hub](https://www.swimming.org/members/swimming-fitness-training-plan/) and [official session index](https://www.swimming.org/members/tag/swimming-fitness-training-plan-sessions/).

Twenty ordered sessions, not twenty prescribed weeks. Each has preparation, technique, main work and recovery. The first totals 300m; the last 2000m. The hub allows repeating sessions or starting later according to experience. Most detailed workouts require free Just Swim membership; sessions 1 and 11 are advertised as publicly accessible. This is fitness swimming for people who can already swim, not swimming instruction. Use a pool; a 25m pool underlies the published length totals.

### Verified numeric session metadata

Distances below are metres, converted from the official hub’s 25m lengths. Do not infer continuous-swim distance, workout duration or pace from these totals.

```json
[300,350,450,500,600,700,750,800,900,950,1000,1100,1200,1250,1350,1500,1550,1650,1800,2000]
```

Use `sourceSessionNumber = index + 1`. The official hub is a verified source URL for every item; users can select the corresponding session there. Verified direct links include [session 1](https://www.swimming.org/members/pool-training-session-1/) and [session 20](https://www.swimming.org/members/pool-training-session-20/). Other numbered URLs should be verified before storing them; do not invent deep links.

Session 1’s own page lists a noodle as equipment, 300m total, mild difficulty, and no fixed duration. Equipment and detailed instructions for other sessions are not verified here. Never claim the distance metadata is the complete workout.

### Swimming reuse and scheduling boundary

[Swim England terms](https://www.swimming.org/swimengland/website-terms-of-use//) state that content belongs to Swim England/licensors and copying requires express prior permission. A free membership is not a redistribution licence. Do not copy the session text, PDFs, diagrams, equipment requirements inferred from other sessions, or gated content.

Keep numeric metadata sparse and use original UI language, e.g. “Session 4 · 500m” with “Open Swim England guide · free account may be required.” No permissive licence was found. The same substantial-part/database caveat applies to republishing an entire ordered metadata collection; external references with user-entered targets are the most conservative fallback.

If the user chooses two sessions weekly, the app may place the 20 sessions across ten weeks, explicitly “Scheduled by TrainKit at your chosen frequency.” Do not call it “Swim England’s ten-week plan.” Store `publisherWeeks = null`, `sessionCount = 20`, and the user’s chosen cadence separately. Permit repeat/reschedule without changing the original session number.

## Data contract and source integrity

Recommended fields:

```text
plan.id, sport, originalTitle, publisher, sourceUrl, sourceVerifiedAt
plan.deliveryMode = licensed-data | external-guide
plan.licenceUrl, reuseStatus, attribution, publisherWeeks?, sessionCount
session.sourceWeek?, sourceWeekday?, sourceSessionNumber
session.durationMinutes?, distanceMetres?, sourceUrl, sourcePage?
calendar.scheduledDate, schedulingOrigin = app-user-choice
calendar.status = planned | completed | skipped
log.actualDurationMinutes?, actualDistanceMetres?, userNotes?
```

Use null for unknown duration/distance, not a made-up estimate. Calendar dates, reminders and completion logs belong to the app; source ordering and prescribed quantities belong to the published programme. Completing a calendar item is a user report, not verified proof that the publisher’s programme was performed exactly.

Do not label these sources “verified safe,” “clinically personalised,” or “approved for this user.” Attribute source identity in plain text without publisher logos. If a source is inaccessible, show its link plus an availability note; do not fill gaps with invented workouts. Keep editorial guidance in the app’s own voice and label it as app guidance.

For permissions beyond the above conservative approach, [UK Intellectual Property Office guidance](https://www.gov.uk/using-somebody-elses-intellectual-property/copyright) says to obtain a licence or establish an applicable exception; free publication alone is insufficient.

## Verification limits

NHS plan and terms were directly readable. British Cycling and Swim England pages were readable through current indexed publisher text, while direct fetches returned access errors/403s. The full British Cycling PDF was accessible through Macmillan and its eight-page table was examined. No gated swim workouts were accessed. Source availability and licences should be checked again at release; this file records research, not a licence grant.

## Expanded running catalogue evidence

`src/data/running-catalog.ts` is a curated discovery catalogue from beginner running through 100 miles, not an exhaustive inventory of every known plan. Only the NHS entry opens an embedded programme. Other entries link to original free guides, paid programmes or books. Buying a book or importing a personal copy does not grant permission to redistribute its schedules.

| Author/provider | Primary source and verified scope |
| --- | --- |
| Hal Higdon | [Official training collection](https://www.halhigdon.com/training/): free basic schedules, with separate paid interactive services. [5K Novice](https://www.halhigdon.com/training-programs/5k-training/novice-5k/) is 8 weeks; [10K Novice](https://www.halhigdon.com/training-programs/10k-training/novice-10k/) is 8; [Half Novice 1](https://www.halhigdon.com/training-programs/half-marathon-training/novice-1-half-marathon/) is 12; [Marathon Novice 1](https://www.halhigdon.com/training-programs/marathon-training/novice-1-marathon/) is 18. [50K](https://www.halhigdon.com/training-programs/more-training/ultramarathon-50k/) is 26 weeks, typically five runs weekly, with a five-hour longest workout; it expects established distance ability. |
| Pfitzinger & Douglas | [Advanced Marathoning, fourth edition, publisher](https://us.humankinetics.com/products/advanced-marathoning-4th-edition): 12- and 18-week marathon programmes across up-to-55, 55–70, 70–85 and over-85 miles/week tiers. These eight variants are listed as book references. Volume tiers are programme bands, not a claim that a beginner can start at that load. |
| Pfitzinger & Latter | [Faster Road Racing publisher](https://us.humankinetics.com/products/faster-road-racing) confirms 5K, 8K–10K, 15K–10mi and half-marathon programmes, primarily for intermediate/advanced runners. [Publisher excerpt](https://www.human-kinetics.co.uk/9781450470452/faster-road-racing/) confirms three 12-week 8K–10K tiers: 30–42, 45–57 and 60–76 mi/week, with existing bases 25–35, 40–50 and 55–65 respectively. Exact weeks/mileage for other distances are omitted until directly verified. |
| Pfitzinger online | [Author’s plan site](https://www.pfitzingercoaching.com/about-the-plans) and [FAQ](https://www.pfitzingercoaching.com/faq). Paid digital plans complement the books but are not the same schedules. Do not substitute one family’s durations into the other. |
| Jack Daniels | [Daniels’ Running Formula, fourth edition, publisher](https://us.humankinetics.com/products/daniels-running-formula-4th-edition): fitness plans and competitive-event chapters from 800m through ultradistance, including 5K/10K, 15K–30K and marathon. Listed as a book family; unverified specific 2Q variants are not reconstructed. |
| Hansons | [Official free downloads](https://hansons-running.com/content/training-plans) list Beginner Marathon, Advanced Marathon, Beginner Half Marathon, Advanced Half Marathon and Couch Potato 10K. Exact frequency and duration are left to the selected PDF. |
| Nike | [Official plan hub](https://www.nike.com/running/training-plans) currently lists 5K/8 weeks, 10K/8, half/14 and marathon/18. Older Nike PDF editions can differ: do not combine their schedules with current hub metadata. |
| B.A.A. | [Official marathon training](https://www.baa.org/races/boston-marathon/info-for-athletes/boston-marathon-training/) offers four levels and explicitly prohibits reproduction/repurposing without approved written consent. Catalogue link only. |
| Jeff Galloway | [Official coach’s Final Surge listing](https://www.finalsurge.com/coach/JeffGalloway) confirms paid finish-focused 10K/12 weeks and half/16. [Current official marathon page](https://www.jeffgalloway.com/training/marathon-training/) directs the 30-week finish schedule to Galloway 360. Do not describe the complete marathon schedule as currently free based on old references. |
| SWAP: David & Megan Roche | [Official training catalogue](https://swaprunning.com/training-plans) now directs plan access to Patreon and states multiple options for 50K, 50mi, 100K and 100mi. All four catalogue references are paid; no single duration or starting mileage is asserted across the options. Old articles/PDF links do not establish current free access or a reuse licence. |
| Bryon Powell | [Author’s announcement of Relentless Forward Progress](https://www.irunfar.com/relentless-forward-progress-launch-week) confirms an ultramarathon training/racing book. Listed as a book reference without exact distance tiers/weeks because those figures were not established in the primary excerpt examined. |

Descriptions are original brief catalogue wording. Detailed schedules, copyrighted prose, tables and book scans remain external. No blanket open-reuse licence was established for these additional sources. Unknown prerequisites are stated as “check the source,” rather than invented mileage thresholds. Published “beginner marathon” or “beginner ultra” labels must not be interpreted as suitable for somebody new to all running.
