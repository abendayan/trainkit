# Deterministic coaching rule engine, version 1

## Where it fits

Today shows the count of new/changed recommendations and the most important review. Plan → Coaching journal is the review surface; the existing Recovery, Progress, workout reports and plan tools remain the action destinations. The journal records explicit acceptance for review or decline, exact evidence excerpts, rule ID/version and the athlete's optional reason. No schedule edits or automated training actions occur.

## Evidence and trigger policy

The registry in src/coaching/ruleCatalog.ts maps each rule to supporting literature, evidence strength and limits. The pure evaluator takes saved state, schedule and a civil date; it does not fetch data, use a clock, call an LLM, or write state. It considers only included workouts dated on or before the evaluation date. Upcoming planned sessions exclude accepted completed links, partial/substitution/review-needed links, skipped/done sessions, skills and sessions before a continuation. Uncertain plan links are not assumed to be work remaining.

| Rule | Trigger | Decision boundary |
|---|---|---|
| symptoms | Today's explicit illness or pain report | Review current symptoms, not historical symptoms or a diagnosis. The prompt stays visible after acknowledgement. |
| recovery | Next demanding session today/tomorrow and high fatigue (4/5 or more) reported today, or at least two distinct recent measures outside personal central ranges including a subjective measure | A product review threshold, not a validated readiness cutoff. Multiple readings of the same metric do not count as multiple measures. No automatic harder/easier assignment. |
| execution | Recent explicit stopped-early feedback or contradictory accepted link | Review actual workout and its link; do not treat unfinished work as debt. |
| distance | Upcoming planned run within two days is >10% longer than the longest recorded run in the last 30 calendar days as of today | Observational research supports caution about single-session increases, not a safe limit. Requires at least six recorded running days spanning 14 days, a recent run within seven days, known distances and no candidate duplicates or reported suspect GPS. No future runs are assumed completed. |
| fueling | Recent explicit energy dip, low energy or gastrointestinal tolerance issue | Review linked actual intake and reported experience; absent intake stays unknown. No nutrition diagnosis or dose prediction. |
| sensor | Recent athlete-reported suspect sensor or existing track-quality flags | Inspect raw recording; do not rewrite samples or infer sensor failure. Raw checks are limited to the two most recent available tracks in the three-day window. |
| loadCoverage | Duplicate review or missing RPE in last seven complete days | Improve input coverage; do not estimate missing RPE. |
| checkin | Next demanding session today/tomorrow and no check-in today | Optional check-in; absence is not a reason to change training. |

Demanding sessions use explicit saved hard effort, source purposes (including long and medium-long) or structured quality blocks, not inferred pace. Current symptoms take precedence over recovery/long-distance review. There is no positive "ready" rule, injury-risk score, universal HR zone, weekly percentage rule or automatic compensation. Existing fitness comparisons require a selected route/band and are not silently used as a longitudinal prescription input. Rule thresholds and bounded windows are engineering defaults. The rule engine is separate from the future adaptive proposal engine.

## Sources checked for this version

- Saw et al. (2016), systematic review: https://pubmed.ncbi.nlm.nih.gov/26423706/ — subjective monitoring can be useful alongside objective measures; this does not validate our diary scale.
- IOC load and injury consensus (2016): https://doi.org/10.1136/bjsports-2016-096581 — individualize loading, considering sport and non-sport stress and recovery.
- IOC load and illness consensus (2016): https://doi.org/10.1136/bjsports-2016-096572 — no single reliable marker predicts all adverse responses.
- Foster et al. (2001): https://pubmed.ncbi.nlm.nih.gov/11708692/ — session RPE as a practical internal-load measurement.
- How much running is too much? (2025): https://doi.org/10.1136/bjsports-2024-109380 — observational single-session running-distance association in 5,205 runners, mostly male; no individual safe-distance guarantee.
- Hopkins (2000): https://pubmed.ncbi.nlm.nih.gov/10907753/ — measurement reliability matters in interpretation; does not validate this app's artifact heuristics.

## Decision persistence

An acknowledgement uses the existing journal's optional rule metadata (ID, version, scoped key and deterministic evidence signature). Full evidence equality is checked alongside the signature. Changed evidence or a different rule version can produce a new recommendation; no automatic reuse of the old decision. Existing accepted/declined/undone planning decisions remain authoritative for actual calendar changes. Follow-ups can be closed or reviewed like other journal entries. Deleting a rule review removes that acknowledgment only. Old backups without rule metadata still load. Rule decisions remain in local training state and its backup/transfer flow, not in HealthKit sync.

Tests exercise deterministic output, prioritization, excluded/future records, lack of baseline, source duplicates, incomplete feedback, plan completion links, stale decisions, changed evidence, explicit approval/decline and backup round trips. No live personal data or clinical validation is claimed.
