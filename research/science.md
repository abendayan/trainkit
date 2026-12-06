# Endurance training evidence for Trainkit

Researched 2026-12-04. Scope: a useful logging, planning and reflection app for working adults who run, cycle and swim. These findings support understandable monitoring and cautious decisions; they do not establish an individualized training prescription. Product choices below are explicitly distinguished from study findings.

## Claim-to-source map

| ID | Supported finding and strength | Implementation implication / limits |
| --- | --- | --- |
| S1 | A randomized study of 30 recreational runners compared 10 weeks of polarized and between-thresholds training. Both groups improved 10-km performance; the between-group difference in the full assigned groups was **not significant**, despite a favorable polarized subgroup analysis. [Muñoz et al., 2014, original RCT](https://pubmed.ncbi.nlm.nih.gov/23752040/) | Allow easy, moderate and hard intent labels and explain their purpose. Do not claim a universal 80/20 split is proven best, or extrapolate this running intervention into a swim/bike/run prescription. Three research intensity domains are not interchangeable with commercial five-zone labels. |
| S2 | A 2025 individual-participant network meta-analysis included 13 studies and 348 endurance athletes, mostly men. It found no significant overall difference in VO2max or time-trial performance between polarized and pyramidal distributions. Subgroup results suggested performance level matters. [Rosenblat et al., 2025](https://pubmed.ncbi.nlm.nih.gov/39888556/) | Present intensity distribution descriptively. Avoid an “optimal split” score or an automatic correction to 80/20. The evidence population does not fully represent all busy adults or beginners. |
| S3 | In 16 healthy volunteers, comfortable-speech stages of a talk test were related to ventilatory threshold during treadmill and cycling tests. Speech becoming uncomfortable indicated higher intensity. [Persinger et al., 2004, original validation study](https://pubmed.ncbi.nlm.nih.gov/15354048/) | Plain-language easy-effort guidance can include comfortable conversation for running/cycling. This is an approximate aid, not a measured threshold, an HR-zone calculation or a swimming instruction. |
| S4 | Session rating of perceived exertion was consistently related to HR-derived load during cycling and basketball. It offers a practical way to summarize perceived session demand. [Foster et al., 2001, original validation study](https://pubmed.ncbi.nlm.nih.gov/11708692/) RPE has also been examined directly in swimming. [Validity of ratings of perceived exertion as an index of exercise intensity in swimming training, original study](https://pubmed.ncbi.nlm.nih.gov/1642725/) | Capture duration and whole-session RPE (0–10). If displayed, `durationMinutes × sessionRPE` is an **estimated internal load in arbitrary units**, not calories, fitness, injury probability or a substitute for sport-specific volume. A shared logging method does not make equal scores physiologically equivalent across sports. |
| S5 | A systematic review of 56 original studies found established subjective well-being measures responsive to acute and chronic training changes, often more sensitive and consistent than commonly used objective measures. [Saw et al., 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4789708/) | A short check-in about fatigue, soreness, stress and perceived recovery is useful without a wearable. A newly invented four-question composite is **not itself a validated readiness score**; retain the separate answers and context. |
| S6 | IOC consensus defines load to include sport and non-sport physiological, psychological and mechanical stressors; monitoring should consider the individual response and recovery. [Soligard et al., 2016, IOC consensus](https://bjsm.bmj.com/content/50/17/1030) | Capture available time, work/life stress, pain or illness and recovery notes alongside training. Let users shorten, move or skip sessions without treating a missed workout as debt. This scheduling behavior is a product interpretation, not a trial-tested coaching algorithm. |
| S7 | An RCT of novice runners did not find fewer injuries with a more gradual 13-week program based on the weekly 10% rule versus an 8-week standard program. [Buist et al., 2008, original RCT](https://journals.sagepub.com/doi/10.1177/0363546507307505) | Do not label a fixed 10%-per-week progression “safe” or scientifically guaranteed to prevent injury. This negative result does not prove arbitrary rapid increases are safe. |
| S8 | A 2025 prospective cohort followed 5,205 adult runners and 588,071 sessions. A run exceeding the longest run in the previous 30 days by >10% was associated with higher overuse-injury rates; weekly ratio approaches did not show the expected positive relationship. [How much running is too much?, 2025, original cohort](https://bjsm.bmj.com/content/early/2025/07/07/bjsports-2024-109380) | If sufficient recorded history exists, show a factual comparison to the recent longest run, with a cautious “larger than recent runs” note. Observational association does not prove a causal cutoff or yield an individual's injury probability. Do not apply this running finding to cycling/swimming or treat ≤10% as a safety guarantee. Missing sessions make the comparison incomplete. |
| S9 | A methodological meta-analysis found HRV-guided training improved vagal HRV, but effects on aerobic fitness and endurance performance were small and not statistically significant; optimal measurement and baseline methods remain uncertain. [Manresa-Rocamora et al., 2021](https://pubmed.ncbi.nlm.nih.gov/34639599/) HR measures cannot capture every aspect of fatigue, wellness and performance. [Buchheit, 2014, methodological review](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2014.00073/full) | HRV is optional context. Do not convert a single low value into “unrecovered” or a high value into clearance for hard exercise. Preserve source, metric, unit, time and measurement method; compare like-with-like within the person. Do not invent baseline thresholds or merge vendor readiness scores as equivalents. |
| S10 | Athlete sleep consensus favors individual consideration and notes limitations of consumer sleep monitoring and possible anxiety from feedback. [Walsh et al., 2021, expert consensus](https://bjsm.bmj.com/content/55/7/356) | Ask about sleep quality/opportunity and let users note unusual nights. Avoid false precision about sleep stages or exact recovery hours. A schedule should account for sleep opportunity, not reward squeezing in training at any cost. |
| S11 | Repeated measurements contain random within-person variation and systematic effects; reliability governs how confidently changes can be interpreted. [Hopkins, 2000, measurement methodology](https://pubmed.ncbi.nlm.nih.gov/10907753/) | Distinguish an observed change from evidence of improved fitness. Show the actual paired results, dates and context. Do not assert significance or a precise fitness gain without an applicable reliability model. |
| S12 | In 32 national-level swimmers, repeated 200-m and 400-m trials and derived critical speed had good reliability, while the derived supra-critical distance-capacity estimate was much less reliable. [Stroke-Specific Swimming Critical Speed Testing, original study](https://pubmed.ncbi.nlm.nih.gov/38380294/) | Swim comparisons need matching stroke, pool length and protocol. An optional benchmark can store a swimmer's existing repeatable test, but these results do not validate maximal testing for novices or arbitrary performance-change cutoffs in the app. |

## Implementation-ready day-one behavior

1. **Log all three sports with honest missing data.** Required common fields: sport, date, duration, session type/intent, completion state. Optional fields: distance, whole-session effort, notes and recovery context. Running pace and swimming pace have different units; cycling distance/speed is not power. Use `null`, not zero, for unknown metrics. These are product/data-design decisions informed by S4 and S11.
2. **Separate intention from observation.** Planned easy/moderate/hard labels describe intended effort. Completed effort is the user's observation. Without time-series measurements, do not manufacture “time in zones” from an average HR, whole-session RPE or session label. S1 describes a measured three-domain system, not permission to infer zone minutes.
3. **Show useful descriptive trends.** Display weekly minutes, sessions, sport-specific distances and optional perceived-load totals. State “recorded” where history may be incomplete. More volume, a streak or higher estimated load does not by itself demonstrate improved fitness (S4, S11).
4. **Compare like with like.** Benchmark records should store protocol/distance, sport, elapsed versus moving time, effort, route/elevation or indoor setup, and conditions. For swimming also record pool length, stroke, rest inclusion and aids; for cycling record power-device/setup changes when relevant. Label unmatched comparisons clearly. These matching fields are practical inference-control choices based on S11–S12, not a validated improvement classifier.
5. **Use restrained insight copy.** Appropriate: “Your recorded 5-km time was 40 seconds faster than the previous test; conditions differed.” “You logged more cycling minutes this week.” “Your last three sessions felt harder than you expected.” Avoid: “Fitness improved 8%,” “This plan caused your improvement,” “Injury risk is 23%,” or “Readiness 92 means fully recovered.”
6. **Explain adjustments instead of inventing coaching certainty.** Offer user-controlled move/shorten/skip actions and explain the actual input: time available, recent recorded work, fatigue or soreness. A future personalized plan engine requires separate review and validated sport-specific prescriptions. The cited evidence does not establish a single universal session frequency, recovery interval, weekly progression percentage, or day-one plan for every adult.

## Claim boundaries for product copy

- Support: “Track effort and recovery alongside your training.” “See comparable results over time.” “Fit your existing training into the time you have.”
- Do not imply: clinically validated readiness, diagnosis/prevention of overtraining or injury, causal attribution from observational logs, an optimal multisport program, or precise HRV-based clearance.
- A mixed-sport total is useful for time budgeting and perceived-demand awareness. Keep sport-specific progress views, since no cited study establishes a universal conversion between running, cycling and swimming adaptation.

## Performance estimates and plan-end forecasts — investigation, 2026-12-05

Status: research and proposed implementation contract, **not an implemented prediction feature**. Separate current capability, prescribed training targets, observed improvement and future adaptation. The following methods are published; the product admission/UX rules are engineering recommendations, not newly validated scientific algorithms.

### Evidence and model choice

| Reference | Finding | Proposed use and boundary |
| --- | --- | --- |
| P1 — [Vickers & Vertosick, 2016](https://doi.org/10.1186/s13102-016-0052-y) | Survey of 2,303 recreational runners; separate development/validation sets. Riegel equivalents were reasonably calibrated for 10 km and half-marathon, but marathon estimates were at least ten minutes optimistic for approximately half. Published marathon alternatives incorporate prior races and weekly mileage. | A recent credible race/time trial can anchor shorter-distance running equivalents. Implement the exact published marathon alternative, including its units and inputs, before calling a marathon output validated. Observational mileage associations do not establish the causal benefit of completing a future plan. No ultra extrapolation. |
| P2 — [Smyth & Muniz-Pumares, 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7664951/) | Training records from over 25,000 marathon runners supplied time, distance and elevation every 100 m. Critical speed was fitted from fastest segments at multiple distances. Their separate marathon regression, evaluated with leave-one-out predictions, reported 7.67% mean error for the best distance combination. | Candidate for passive current-capability updates after implementing the paper's segment extraction, grade treatment and prediction procedure. Critical speed alone is not marathon pace. The reported mean error is not a personal confidence interval, and distance/model selection may make reported performance optimistic for a new population. |
| P3 — [Sangan et al., 2021](https://pubmed.ncbi.nlm.nih.gov/34140417/) | A standardized three-stage submaximal running test in 40 trained runners examined velocity, exercise HR and RPE; reliability was assessed in a subset. | Supports repeatable fitness monitoring. Compare workload/velocity and HR under the same protocol and conditions. This is not an equation converting a lower easy-run HR into seconds gained in a race. |
| P4 — [Heaps et al., 1994](https://pubmed.ncbi.nlm.nih.gov/8157372/) | Controlled cycling experiment in nine subjects showed cardiovascular drift with hypohydration. | HR changes can reflect hydration/thermal strain, not only adaptation. Do not automatically lower a fitness estimate after one higher-HR workout. Record conditions and missingness. |
| P5 — [Nimmerichter et al., 2020](https://pubmed.ncbi.nlm.nih.gov/32040941/) | In ten male cyclists, suitable maximal power-duration trials predicted 20-minute time-trial mean power; trial selection affected accuracy. | Trainer cycling should track power-duration capacity/critical power when power data are available. Virtual distance or HR alone does not identify an outdoor finish time. Keep applicability within the tested duration domain. |
| P6 — [Scott et al., 2024](https://pubmed.ncbi.nlm.nih.gov/38380294/) | Repeated 200/400-m tests in 32 national-level swimmers gave more reliable critical speed than supra-critical distance capacity. | Stroke/pool-specific CSS can inform repeated monitoring for competent swimmers. This short-test protocol can overestimate physiological CS; reliability does not establish valid training zones. It does not validate maximal testing for learn-to-swim participants or arbitrary-distance race forecasts. |
| P7 — [Marchal et al., 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC11779798/) | Bayesian diagnosis and cross-validation on two independent datasets exposed poor parameter identifiability and overfitting in the fitness-fatigue model. Extra fatigue parameters did not improve prediction. | Banister's published model is a research candidate, not a default end-of-plan promise. An apparently excellent historical fit is insufficient evidence of future skill. |
| P8 — [Busso & Chalencon, 2023](https://pubmed.ncbi.nlm.nih.gov/36791017/) | Eleven swimmers supplied 61 weeks of training and frequent performance tests. Models fitted on the first 20 weeks forecast the following eight weeks and following season. Authors judged the future predictions unsatisfactory for individual training planning. | Even substantial history does not guarantee dependable personal improvement forecasts. These short-swim results cannot validate running, cycling or 100-mile outcomes. |
| P9 — [Smyth et al., 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9388405/) | Analysis of 82,303 marathon runners used HR-to-speed decoupling and reported lower marathon estimation error when adding durability measures. However, the inputs include the target race's 35–40-km segment and decoupling onset during that same race. | Useful evidence for analyzing race durability. It does not validate forecasting a future race from training HR available before the start; transferring it would require a different prospective validation. |
| P10 — [Hunter & Muniz-Pumares, 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12547624/) | Eighteen runners completed laboratory testing and a marathon; 17 supplied HR data. HR-to-speed decoupling was not associated with marathon performance or laboratory durability measures in this smaller study. | Evidence is mixed; this does not conclusively refute the larger observational study. Show decoupling as a contextual observation rather than a validated personal endurance score or a direct finish-time correction. |

### Established equations and their meaning

- Riegel: `T2 = T1 * (D2 / D1)^k`, with common time/distance units. P1 used `k = 1.07`; this is a published population setting, not a newly fitted universal personal constant. The output is performance equivalence, not the benefit of training for another twelve weeks.
- Critical speed: `distanceMetres = CS * timeSeconds + Dprime`. CS is m/s; Dprime is metres. Critical power: `workJoules = CP * timeSeconds + Wprime`, with CP in watts and Wprime in joules. Use suitable high-effort observations within the model's validity domain. Two observations determine a line exactly and cannot by themselves quantify fitting uncertainty.
- Two-distance swimming CSS: `CS = (400 - 200) / (t400 - t200)`, with seconds as input; `100 / CS` gives seconds per 100 m. Its convenient arithmetic does not remove P6's population/protocol limits.
- Banister fitness-fatigue: `performance(t) = baseline + k1 * sum_{i<t}(load(i) * exp(-(t-i)/tau1)) - k2 * sum_{i<t}(load(i) * exp(-(t-i)/tau2))`. Days must be consistent. The performance outcome must be calibrated against repeated comparable measurements, with larger meaning better (for example speed or power). Parameters cannot be learned from workout HR alone. A fixed-distance speed prediction can be converted to time by `distance / speed`; arbitrary load scores cannot.

HR-derived TRIMP measures internal training dose, not race improvement. Individualized weighting requires additional calibration; it is not equivalent to using an age-estimated maximum HR. [Manzi et al., 2009](https://pubmed.ncbi.nlm.nih.gov/19812506/) studied individualized TRIMP in eight runners. Conventional session-average HR weighting and time-integrated nonlinear weighting are different calculations and must not be silently interchanged. The classical weighting is reproduced in [Iwasaki et al., 2003](https://journals.physiology.org/doi/full/10.1152/japplphysiol.00482.2003).

### HealthKit implementation gap

At this investigation's code revision, `HealthReader.readTypes` requests workouts, sleep, resting HR and SDNN only. Workout serialization carries duration and total distance. `NativeSample`, `HealthSyncRecord` and the server validator do not carry exercise HR or aligned pace/power series. `Workout.avgHeartRate` exists in the web model but native sync does not populate it. Existing HR-conditioned comparisons therefore cannot satisfy this feature through native data alone.

Proposed prerequisite: request exercise HR explicitly, read workout-associated timestamped quantities with source/coverage information, and obtain aligned distance/speed or trainer power where available. Preserve active versus elapsed time and pause events. Swimming needs stroke, pool length, lengths/rests. Missing HR, ambiguous source associations, sensor gaps and low-quality distance must remain visible. HealthKit can condense/coalesce samples; do not assume a uniform sampling interval. See [Apple's sample handling](https://developer.apple.com/documentation/healthkit/accessing-condensed-workout-samples) and [workout data collection](https://developer.apple.com/documentation/healthkit/running-workout-sessions).

Expand the explicit Health upload disclosure before collecting this additional data. Version the enrichment/storage protocol, preserve account/generation/deletion protections, and handle HR arriving after the workout without losing it behind an acknowledged workout anchor. Summary data and detailed samples require distinct size/retention decisions; the present account record limit is not a justification to silently truncate HR history.

### Proposed usable product behavior

1. Show **estimated workout duration** from a supported target pace and prescribed distance; include warm-up, recovery intervals, walking and cooldown where defined. Keep this time-budget arithmetic distinct from a race forecast. Unknown pacing/rest means an explicitly incomplete estimate.
2. Show **current distance equivalents** with method, benchmark date, conditions and model limitations. Prefer a credible current performance anchor; don't label every easy run maximal. Recalculate when eligible evidence changes, and retain prediction history.
3. Show **suggested workout targets** from a named published/coaching prescription anchored to current measured ability. Preserve the source plan's intended effort and original prescription. HR trends provide supporting context; no invented bpm-to-pace adjustment or unvalidated blended score.
4. Show **observed improvement** separately: comparable benchmark time, submaximal HR/workload trends and protocol changes. Date each change. A user-selected future time is a goal, not a prediction.
5. Admit a numerical **plan-end conditional forecast** only after chronological held-out tests at the intended horizon show useful performance against a last-observation/no-change baseline. Assess missing training, parameter instability and uncertainty coverage. These are validation requirements, not evidence that a particular amount of history is sufficient. If evidence fails, display **Not enough reliable performance history to estimate your improvement by the end of this plan**.
6. Keep sport/distance domains separate. Do not extend a road-running equivalence, a 20-minute cycling power model or swimming CSS to a 100-mile trail finish. Learn-to-swim progress can emphasize comfortable continuous distance, skill milestones and observed pace without requiring maximal tests.

Verification before implementation release: reproduce published examples/reference calculations and exact units; test missing/late/deleted Health samples and account isolation; preserve elapsed/active-time meaning; validate predictions on later observations rather than a random split of highly overlapping windows; publish the applicable validation population and measured error. Never turn a study's mean error into an invented personal 95% interval.


## Recorded workout analysis — scientific audit, 2026-12-06

This is an audit of the implemented descriptive analysis, not validation of a new
coaching or prediction model. The in-app **Methods, evidence & measurement limits**
section links the original research and distinguishes measured inputs, source
estimates, derived step rate and product display conventions.

| Evidence | Applicable finding | Implemented boundary |
| --- | --- | --- |
| [Bourdon et al., 2017, training-load consensus](https://pubmed.ncbi.nlm.nih.gov/28463642/) | Monitoring interprets internal and external load together in an individual context. | Sport and recording-source selectors; recorded source and coverage retained; comparable-run HR groups require a matching recording source, pace, route, distance, effort and conditions. Matching is an engineering control, not a validated equivalence test. A source label does not guarantee an identical sensor or calibration. |
| [Foster et al., 2001, original sRPE validation](https://pubmed.ncbi.nlm.nih.gov/11708692/) | Whole-session perceived effort can quantify training demand alongside duration. | Existing session load remains actual minutes × user-reported whole-session RPE, in arbitrary units; missing RPE is omitted with coverage. No conversion from average HR, calories or form metrics to RPE, readiness or injury probability. The original protocols and populations do not validate every device or sport. |
| [Shcherbina et al., 2017, original wearable validation](https://pmc.ncbi.nlm.nih.gov/articles/PMC5491979/) | In a laboratory sample of 60 people, heart-rate and energy-estimate accuracy differed across the seven devices tested; energy estimates had substantial error. | Energy labeled **device estimate**. No calorie-derived fueling prescription or physiological accuracy claim. Older devices and laboratory conditions cannot validate a current individual's watch or real-world run. |
| [Cerezuela-Espejo et al., 2021, original running-power device comparison](https://pubmed.ncbi.nlm.nih.gov/32212955/) | Repeatability and concurrent validity differed across five commercial running-power technologies. | Running power remains a source-provided estimate. No automatic VO2, threshold, economy or across-device fitness inference. Whole-workout maxima are not maximal sustained power records. |
| [Tanji et al., 2024, original running-economy study](https://pubmed.ncbi.nlm.nih.gov/38349337/) | A study of 17 highly trained male runners found an association between contact time and economy, rather than establishing a universal technique intervention. | Stride length, contact time and vertical oscillation stay descriptive, with no good/bad scoring, injury prediction or universal cadence target. Findings do not establish causation or generalize to every runner. |

### Exact arithmetic and conventions

- Additive measurements (distance, duration, elevation gain/descent, steps and
  source energy estimates) sum only known values from included workouts. Zero
  elevation is a valid observation; unknown values are absent.
- The summary of workout averages is `sum(value × workoutMinutes) /
  sum(workoutMinutes with that value)`. This duration-weighted description is a
  display convention and an approximation to a combined signal mean: sample
  coverage and each device's original averaging method may differ. It is not a
  validated efficiency, readiness or adaptation index.
- Minimum/maximum values describe recorded observations, not physiological HRmax,
  lab-derived thresholds, a significance test or personal confidence limits.
- Running step rate is `recordedSteps / activeWorkoutMinutes`; both its label and
  method explanation identify it as an estimate from totals, not a cadence trace.
  Cycling cadence remains the source's recorded cadence.
- Interval consistency is population SD of the supplied equal-distance repeat
  durations divided by their mean, times 100. It describes that set of repeats;
  two repetitions are not a reliability study and no significance is asserted.
- Device/source selections and duplicate exclusions apply before aggregation.
  All-source views explicitly disclose mixed recordings. No aggregate summary
  reconstructs zones, raw traces, GPS, threshold tests or unrecorded measurements.
- Recovery's preceding-28-calendar-day median and seven-observed-day minimum
  remain display conventions. SDNN stays distinct from RMSSD. Neither a low HRV
  nor any single device metric gives training clearance or a diagnosis.

Verification uses deterministic synthetic calculations, missing-value and
source-separation regressions, reimport/storage/native contracts and responsive
UI review. Passing these checks verifies software arithmetic and behavior; it
is not a prospective clinical, sports-performance or sensor validation study.

## Heart-rate zones — feasibility and evidence review, 2026-12-06

**Finding:** time in individually defined HR ranges can add a useful description
of training intensity alongside pace/power, session intent and RPE. It cannot be
reconstructed from the minimum, mean and maximum HR saved by the current import.
Zone analysis is not implemented in build 7 or in this revision. No zone minutes
or intensity classifications are being inferred from those summary statistics.

| Primary evidence | Finding and scope | Product implication |
| --- | --- | --- |
| [Iannetta et al., 2020](https://pubmed.ncbi.nlm.nih.gov/31479001/) | Testing in 100 women and men found that fixed percentages of maximal measures classified individuals into different physiological intensity domains. | Retain the exact personal boundaries and their derivation. Percentage-based device zones may be useful descriptive ranges, but must not be labeled measured lactate/ventilatory thresholds. An observed workout maximum is not physiological HRmax. |
| [Sylta, Tønnessen & Seiler, 2014](https://pubmed.ncbi.nlm.nih.gov/24408353/) | In 570 sessions from 29 elite cross-country skiers, time-in-zone and session-goal methods produced different training-intensity distributions. | Report minutes and percentage of covered time separately from session intent. Research using three physiological domains does not establish equivalence to a watch's five numbered zones or a universal target distribution. The population does not validate individual recreational-running prescriptions. |
| [Strepp et al., 2024](https://doi.org/10.1186/s40798-024-00761-1) | In a seven-day HIIT study with 29 endurance-trained participants, HR, running speed and power gave different distributions; HR recorded less high-intensity time than speed/power. | Combine HR with external work and RPE, especially for intervals. Lower high-zone time alone is not proof of easier work, recovery or improved fitness. This short intervention does not validate a personal readiness or injury score. |

### Data path and practical use

The existing native reader queries workout-associated HR summary statistics;
the XML importer reduces matched samples to summaries. Neither saved workout
model retains the timestamped HR trace, zone boundaries or time-in-zone totals.
Two workouts can have the same average HR and very different intensity patterns.

Apple now documents [completed-workout zone groups and per-zone durations](https://developer.apple.com/documentation/healthkit/accessing-workout-zone-data),
including the configuration used for that workout. Its [WWDC26 session](https://developer.apple.com/videos/play/wwdc2026/207/)
places this API in iOS/watchOS 27. This machine's `xcodebuild -showsdks` reports
iOS SDK 26.2, so this API cannot yet be compiled with the installed toolchain.
Preferred current settings must not silently replace historical configurations.

The compatible alternative is to read timestamped workout-associated HR and
calculate a distribution against explicitly supplied personal, sport-specific
boundaries. This requires a new data path and a re-read/reimport of older
workouts; it is not a calculation that existing averages can support.

A narrow implementation should provide per-workout minutes and percentages,
then weekly totals grouped by sport, recording source and identical zone
configuration. Show the boundary values, method, applicable date, covered time
and unclassified time. Use supplied interval durations or a documented bounded
interpolation rule for point samples; never bridge arbitrary gaps, count the same
interval twice or allocate missing/pause time to an easy zone. The denominator
must be labeled explicitly. Different configurations must remain separate.

These distributions can help review whether recorded intensity is consistent
with a session's stated goal and how the intensity mix changes over weeks. Any
comparison is descriptive and depends on sensor quality and context. Do not
automatically prescribe an 80/20 split, equate a device zone with a physiological
domain, replace RPE, or turn zone exposure into a fitness/readiness forecast.
Before enabling it, verify boundaries, interval allocation, gaps, pauses,
duplicate sources, historical setting changes, unit conversion, deletion and
backfill behavior with deterministic fixtures and a physical HealthKit read.
