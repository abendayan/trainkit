# Scheduling and complete sprint plan evidence

Checked 4 December 2026.

The availability time caps, user effort labels, adjacent-hard-day flags, equipment prompts and optional skip proposals are Trainkit planning rules. They do not claim medical validation, clearance, injury prediction or a universal recovery threshold.

The complete multisport schedule is transcribed from [California Triathlon's current 12-week sprint training table](https://www.californiatriathlon.org/training-plans/12-week-sprint-triathlon/). It has 12 dated weeks, Monday rest/optional strength, reduced-day weeks 4 and 8, bike/run bricks in weeks 9–11, a three-sport rehearsal on the final Saturday and a final Sunday race. Each brick/race leg is stored separately by sport on the same day. Optional strength and rest cells do not become endurance workouts.

Source inconsistencies are exposed in `sourceNote`: the introduction promises two rest days weekly while most table rows show one; the table takes precedence. The week-7 Saturday ride leaves its five hard minutes' inclusion ambiguous. Swimming intervals retain work/recovery instructions with unspecified total duration. Normal warm-up + main + cool-down sums are app arithmetic; no cool-down is appended to Sunday runs that omit one. The source provides target race distances, but no race duration.

Calendar export is a one-time iCalendar file exchange. It uses all-day placeholders for unknown starts and floating local times for confirmed starts. User-requested weekly-review reminders are suggested for Sunday 18:00 local and remain editable in the receiving calendar. Session descriptions include complete local workout prescriptions, source URLs and any saved fueling plan linked to the session. There is no OAuth, background sync or closed-browser notification promise.

A short-window substitution selects a complete same-sport workout from an embedded source plan whose stated duration plus configured setup and travel fits the user's time window. Trainkit does not invent intervals or shorten a publisher prescription. It excludes standalone extraction of multisport legs, instructional skills, linked bricks, races and completed sessions. Source IDs are persisted separately from the original plan. Selection is a personal scheduling decision, not a claim that two workouts are equivalent or that a workload is appropriate. History restores a prior substitution only while the accepted reference remains unchanged; status undo touches only its own status field.
