# Coaching journal

Open **Plan → Coaching journal**. Save workout-report or recovery-context observations explicitly, or write your own dated notes. Observations distinguish recorded facts, athlete reports, plan details, calculated context and limitations; they do not imply diagnosis, readiness or a recommendation.

Accepting or declining a Fit my week proposal records its rationale and a bounded evidence snapshot in the journal. Plan history remains authoritative for actual schedule changes. Undo is still performed through Fit my week and preserves the existing conflict protections; its restored/preserved counts are recorded. Older plan history is displayed without inventing missing observations. New accepted proposals default to review after the affected week (or the next day, whichever is later); dates can be changed.

Manual decisions and their review outcomes do not edit the plan. Attach observations to an accepted/declined decision, schedule a follow-up, and record helpful/mixed/not helpful/unclear outcomes. The Today screen shows due reviews. There are no automatic plan changes or push notifications. Archived observations are hidden from new evidence selection; copied evidence in decisions and reviews remains a snapshot, not a live link. The same unchanged workout/recovery snapshot is not saved twice while active.

Storage is an optional, validated version-1 coaching field in the account's existing local training state. Old backups remain valid. The journal travels with existing backup/transfer, not HealthKit cloud sync. No LLM, remote coaching service, or external data feed is used. Future deterministic coaching rules can use this audit trail, but rule recommendations are not implemented here.

## Rule-based recommendations

The journal now includes local, deterministic review recommendations. The same input state, schedule and civil date produce the same ordered results. Each rule has a version, evidence references, research links, limits and an explicit review action. Accept for review or decline; acceptance records a decision, not an applied schedule patch. Unchanged evidence already reviewed is labeled reviewed; new evidence can reopen the recommendation. Current symptom prompts remain visible even after acknowledgement. See [rule registry and decision boundaries](COACHING_RULES.md).

Adaptive calendar options are recorded as plan decisions, with typed recommendation evidence and the exact calendar patches. Accepting a coaching review alone still makes no calendar change. Review the separate before/after plan preview and explicitly accept an option. A calendar swap is an atomic decision; later changes or linked workouts can prevent an automatic undo.
