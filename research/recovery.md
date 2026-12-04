# Recovery tracking: evidence and implementation

Checked 4 December 2026. This feature supports observation and self-reflection; it does not prescribe training or compute a recovery/readiness score.

- [Athlete sleep consensus](https://bjsm.bmj.com/content/55/7/356): sleep diaries and subjective sleep can inform monitoring. Wearables estimate sleep; individual needs and recording conditions vary. The app shows sleep duration and optional perceived quality, with missing nights absent and no sleep-stage verdict.
- [IOC load and injury consensus](https://doi.org/10.1136/BJSPORTS-2016-096572): monitoring should consider training and life stress, wellness, illness and injury. The daily diary records fatigue, stress and soreness separately, with optional mood, motivation, pain/location and illness. These scales are product diary fields, not a validated diagnostic questionnaire.
- [IOC load and illness consensus](https://bjsm.bmj.com/content/50/17/1030): actual duration × session RPE provides internal training-load context. The app sums only workouts with reported RPE, uses arbitrary units, shows coverage, and excludes planned sessions. Mixed-device duplicates can inflate totals, so a source selector is provided. It does not compute acute:chronic injury-risk ratios.
- [Apple HRV SDNN](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/heartratevariabilitysdnn): SDNN is the recorded index; RMSSD is a different measure. Imported values are normalized to milliseconds and aggregated per source and date. Manual SDNN is explicitly separate. Daily sample conditions may vary, so a change is not attributed to recovery or fitness.
- [Apple sleep categories](https://developer.apple.com/documentation/healthkit/hkcategoryvaluesleepanalysis): asleep categories and legacy unspecified sleep may overlap. The importer unions asleep intervals within each source, excludes in-bed/awake categories, and does not pool sources. For calendar attribution it joins segments separated by at most 90 minutes into an end-date session, without counting gaps. Naps on the same date are included. That grouping is a documented app convention, not Apple's reconciliation algorithm or a claim of sleep accuracy.

## Personal comparison convention

For each selected metric/source, use the latest observation on or before today and compare it with the median of its preceding 28 calendar days, excluding the latest date. Require at least seven distinct observed days. Show the sample count and latest date; do not color an increase/decrease as good/bad. The 28-day window and seven-day minimum are conservative display choices, not a scientifically validated readiness threshold. Do not fill absent days with zero or compare different metric types or sources.

The diary compares means of observed days across the last seven and prior seven days, with separate counts for every field. Higher fatigue/stress/soreness and higher mood/motivation/quality have opposite meanings; the scale directions stay explicit and are never collapsed into a composite score.

## Verification boundaries

Unit tests cover missing values, source/type separation, baseline exclusions and minimum coverage, incomplete RPE, old backup compatibility, and new recovery data validation. Import tests cover HRV units, exact deduplication, sleep overlap, interrupted nights, naps, local end dates, DST, malformed intervals, record bounds and persistence shape. Browser verification uses synthetic fixtures only; no physical wearable or medical validation is claimed. Live HealthKit access still requires a native app integration.
