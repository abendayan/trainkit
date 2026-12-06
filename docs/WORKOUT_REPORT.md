# Deterministic post-workout reports (version 1)

## Product behavior

Open **Today → View workout report**, select the report icon next to a recorded activity on **Progress**, or use **View complete workout report** inside Workout details & plan matches. A newly saved manual activity opens its report. Saving an explicitly imported native recording, workout feedback or reviewed block labels from the activity editor reopens the report with the current evidence.

Reports are derived from saved records on demand; they are not cached as a historical conclusion, do not require a server or LLM, and never mutate the workout, plan, or accepted match. They are refreshed when their inputs change. The local worker is terminated on close or input change; account-scope fences prevent an old response from displaying in a different account. If the worker is unavailable, the user can explicitly request a basic local report without GPS history search. No report data or coordinates are sent to a service by this feature. There is no claim of an exact-time background report or automatic raw HealthKit capture.

## Evidence and decision boundaries

| Evidence | Meaning |
| --- | --- |
| Recorded | Saved activity totals, device-recorded laps, sample counts, and saved context labels |
| Athlete | Structured feedback, perceived effort, notes, reviewed block labels, and linked actual fuel entries |
| Saved plan | The currently resolvable accepted session and effective source prescription; planned fuel is separate |
| Calculated | Reproducible descriptive results derived from the inputs, with explicit method/coverage |
| Limit / uncertainty | Missing inputs, unsupported inference, disagreement, and scope limits |

The accepted match is not an immutable prescription snapshot. Rescheduled/edited current plan totals are identified as current, not as the targets definitely in force at the time. Missing, skipped or continuation-excluded links require review; conflicting match outcome and reported execution are retained separately. Cross-sport replacements and skills lessons do not receive original target-volume comparisons. Full athlete-reported completion does not establish the intended stimulus. Excluded workouts retain descriptive records but are not used for progress comparisons or plan conclusions.

### Measurement conventions

- Recorded totals and pace/speed (running sec/km, cycling km/h, swimming sec/100 m) are displayed without silently replacing the device result. The display tolerance for volume is the larger of 5% or 100 m / 60 s. It is not a physiological cutoff.
- Standard derived distance splits are 1 km running, 5 km cycling and 100 m swimming. Boundaries are estimated inside usable recorded-distance intervals. No stitching across missing time, a reset or a recording segment. Distance counts restart at each continuous section. Incomplete tails and row caps are disclosed. Device lap timer totals are separate.
- Reviewed blocks are bound to the source track signature. Suggested windows are not credited as executed blocks. Quality-window count is not verified repetitions. A quality-distance comparison requires at least 99% time coverage and no athlete-reported suspect GPS; comparison tolerance is the larger of 30 m or 5%. Source quality duration and reviewed elapsed time are not assumed equivalent active time.
- Screened HR excludes quality flags and conflicting timestamps. HR and power series keep explicit sample intervals; instantaneous readings use a left-hold estimate only to the next eligible sample within ten seconds, in the same recording segment. Overlapping intervals and conflicting same-time values are not double counted. No unsupported time is filled. Sample means and supported-time means are distinguished. These conventions estimate recording support, not true continuous measurement.
- An explicit numeric HR or power target can be summarized for a single source quality block with a matching number of reviewed windows, no athlete-reported distrust of that sensor, and at least 90% supported time in each window. The report shows percentage within range of supported time, not a pass/fail physiological judgment. Symbolic race pace, effort, mixed or unaligned targets, unknown zones and insufficient data do not yield target occupancy.
- Sustained 100 m terrain windows and ±2% descriptive grade bands reuse terrain analysis, with complete windows attributed to reviewed blocks. Missing terrain is not flat. GPS-based slopes and route comparisons are withheld when the athlete reports suspect GPS. No grade-adjusted pace, weather correction, threshold estimate or fatigue diagnosis is invented.
- Running-form sample averages keep original units; raw cadence is not converted into steps/min without an explicit unit. No ideal technique target is asserted. Device energy expenditure is not a nutrition target.
- Actual fuel entries must be linked to the selected workout. Plans are never consumed totals. Partial totals are marked; rates per recorded workout hour require all linked entries to supply that quantity. Reported low energy or GI issues prompt review, not a diagnosis of underfueling.
- Previous seven calendar days exclude the workout date and later data; no same-day check-in is presumed pre-workout. Session-RPE load includes only rated recordings. Unexcluded overlapping recordings can double count; missing records do not establish rest.
- Historical similarity is based on volume and context rather than outcome. Shared GPS search is bounded by route policy (30 eligible earlier recordings, 500 m minimum matching section). Same-direction alignment, elapsed pace, sample coverage, different/unknown context and ambiguity are disclosed; a geometric match is not evidence of equal effort. Reports contain summarized comparisons, not copied raw routes.
- At most 100 distance splits, 100 laps, 80 reviewed block rows and three historical comparisons per type are rendered. The report explicitly discloses truncation where applicable. This keeps the UI manageable; raw data remains available.

All numerical conventions are versioned in the domain modules. Evidence-based adaptation, athlete-specific zones/thresholds, workout-level physiological classifications, confidence intervals, injury and readiness assessments remain separate work. Existing monitoring references in [AnalysisMethods](../src/features/insights/AnalysisMethods.tsx) explain why both external work and athlete response matter; they do not validate these particular engineering thresholds.

## Regression and release checks

The unit suite covers synthetic 16 km / 8 km quality work with a sustained climb and headwind, accepted vs contradictory execution, stale plan links, cross-sport substitutions, missing raw data, unresolved candidate blocks, suspect sensors, future and excluded history, partial fueling entries, multisport pace units, a single-point recording, distance gaps and overlapping or sparse sensor intervals. Synthetic fixtures are not athlete data.

Manual web/iPhone smoke checks:

1. Open Today and Progress after a native summary import, then attach a TCX/FIT recording or explicitly read the original native samples. Open the report and compare its recorded totals against the activity.
2. Check a hilly quality session, a short easy run, an incomplete workout, a ride and a swim. Review block boundaries and save feedback; the report should update without a second workout.
3. Mark the HR or GPS sensor suspect and check that dependent comparisons are withheld. Preserve the original raw measurements.
4. Open a repeated route; compare shared sections and ambiguous alignments. Switch to a different workout while the report runs, close the modal, or sign out; no stale report should appear.
5. Try a summary-only activity and a missing/changed plan link. Verify descriptive uncertainty and no invented intensity. Review in a narrow mobile viewport; tables scroll and controls remain usable.
6. Verify worker loading inside the signed native bundle, retry/fallback behavior, and physical-device sample availability. CI compilation does not establish this.
