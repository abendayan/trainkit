import type { PlanDefinition } from "../types";

const swimathonUrl = "https://static1.squarespace.com/static/616460a14335755190c95f3b/t/678f6c1e9e08211137951832/1737452582587/10-week-400m%2B2025.pdf";
const swimjimUrl = "https://www.swimjim.com/blog/swim-workouts-for-beginners";

const swimathonWeeks = [
  { total: 75, skill: "", main: "25 m continuous swimming." },
  { total: 100, skill: "", main: "50 m continuous swimming. If needed, split into 2 × 25 m." },
  { total: 125, skill: "25 m swimming inspired by an aquatic animal's movement.", main: "50 m faster continuous swimming." },
  { total: 150, skill: "25 m, gradually increasing from slow to faster swimming.", main: "75 m faster continuous swimming." },
  { total: 175, skill: "25 m alignment swimming: lengthen your back and neck and engage your abdomen.", main: "100 m faster continuous swimming." },
  { total: 200, skill: "2 × 25 m slow swimming with fast transitions. In a 25 m pool, start halfway from the wall.", main: "100 m faster swimming with fast transitions.", tip: "Transition: touch the wall, bring your feet under you and push off. Try a tumble turn only if a professional has taught you." },
  { total: 250, skill: "2 × 25 m, counting strokes; swim the second 25 m faster.", main: "150 m faster continuous swimming with long strokes and faster transitions." },
  { total: 250, target: 300, skill: "2 × 25 m, counting strokes; swim the second 25 m faster.", main: "150 m faster continuous swimming with long strokes and faster transitions.", tip: "If you know another stroke, you may include it." },
  { total: 325, target: 350, skill: "25 m faster swimming while maintaining good technique.", main: "250 m faster continuous swimming with long strokes and fast transitions; change strokes if you wish." },
  { total: 400, skill: "2 × 25 m practising skills of your choice.", main: "300 m faster continuous swimming using the skills practised in earlier weeks." },
];

const swimjimWeeks = [
  { total: 100, main: "4 × 25 m freestyle; aim for 20 breaths or fewer between lengths." },
  { total: 100, main: "4 × 25 m freestyle; aim for 15 breaths or fewer between lengths." },
  { total: 150, main: "6 × 25 m freestyle; aim for 20 breaths or fewer between lengths." },
  { total: 150, main: "6 × 25 m freestyle; aim for 15 breaths or fewer between lengths." },
  { total: 200, main: "8 × 25 m freestyle; aim for 15 breaths or fewer between lengths." },
  { total: 200, main: "50 m freestyle, then aim for 20 breaths or fewer of rest; 6 × 25 m freestyle, aiming for 15 breaths or fewer between lengths." },
  { total: 250, main: "50 m freestyle, then aim for 20 breaths or fewer of rest; 8 × 25 m freestyle, aiming for 15 breaths or fewer between lengths." },
  { total: 250, main: "50 m freestyle, then aim for 15 breaths or fewer of rest; 8 × 25 m freestyle, aiming for 15 breaths or fewer between lengths." },
];

export const completeSwimmingPlans: PlanDefinition[] = [
  {
    id: "swimathon-400", sport: "swim", title: "10-week 400 m plan", provider: "Swimathon", weeks: 10, sessionsPerWeek: 2,
    summary: "A pool progression toward 400 m. Swimathon suggests one or two sessions a week; this calendar uses two.",
    prerequisite: "Be able to swim at least 25 m. Train under qualified professional supervision and attempt only activities within your ability.",
    sourceUrl: swimathonUrl, sourceNote: "Based on Swimathon's 400 m training plan. Weekday placement is your choice. Weeks 8 and 9 list components shorter than their printed distance targets; the distances here reflect the components.", mode: "embedded", attribution: "Swimathon, 400 m 10 Week Training Plan",
    sessions: swimathonWeeks.flatMap((workout, index) => [1, 2].map((sequence) => ({
      id: `swimathon-400-w${index + 1}-s${sequence}`, week: index + 1, sequence,
      title: `Week ${index + 1} · ${workout.total} m`, distanceKm: workout.total / 1000,
      detail: ["Warm-up: 25 m slow swimming.", workout.skill && `Skill: ${workout.skill}`, `Main: ${workout.main}`, "Cool-down: 25 m slow swimming.", workout.tip && `Technique tip: ${workout.tip}`, workout.target && `Source discrepancy: the printed target is ${workout.target} m, but these printed components total ${workout.total} m.`].filter(Boolean).join("\n"),
      sourceUrl: `${swimathonUrl}#page=3`,
    }))),
  },
  {
    id: "swimjim-beginner", sport: "swim", title: "Beginner swim workouts", provider: "SwimJim", weeks: 8, sessionsPerWeek: 3,
    summary: "Eight weeks of pool workouts, three times per week, with main sets from 100 m to 250 m.",
    prerequisite: "Be comfortable swimming 25 m lengths and completing a 100–200 m warm-up. Swim with appropriate supervision.",
    sourceUrl: swimjimUrl, sourceNote: "Main-set distances exclude warm-up, kicking and cool-down. The publisher leaves cool-down distance unspecified; weekday placement is your choice.", mode: "embedded", attribution: "SwimJim, Low Impact Swimming Exercises for Beginners",
    sessions: swimjimWeeks.flatMap((workout, index) => [1, 2, 3].map((sequence) => ({
      id: `swimjim-beginner-w${index + 1}-s${sequence}`, week: index + 1, sequence,
      title: `Week ${index + 1} · Main set ${workout.total} m + warm-up/cool-down`,
      detail: [`Warm-up: Swim 100–200 m gentle freestyle. Then kick 4 pool lengths holding a kickboard, or kick while holding the poolside.`, `Main: ${workout.main}`, "Rest as long as you need; if lightheaded or dizzy, stop and rest until ready. Do not force the breath count.", "Cool-down: Swim easily; gentle backstroke is an option. The source does not specify a distance."].join("\n"),
      sourceUrl: swimjimUrl,
    }))),
  },
];
