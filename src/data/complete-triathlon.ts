import type { PlanDefinition, PlanTemplate, Sport } from "../types";

const sourceUrl =
  "https://www.californiatriathlon.org/training-plans/12-week-sprint-triathlon/";
const sessions: PlanTemplate[] = [];
function add(
  week: number,
  dayOffset: number,
  sport: Sport,
  title: string,
  detail: string,
  durationMin?: number,
  distanceKm?: number,
) {
  const sequence = sessions.filter((s) => s.week === week).length + 1;
  sessions.push({
    id: `caltri-sprint-w${week}-s${sequence}`,
    week,
    sequence,
    dayOffset,
    sport,
    title,
    detail,
    sourceUrl,
    ...(durationMin === undefined ? {} : { durationMin }),
    ...(distanceKm === undefined ? {} : { distanceKm }),
  });
}
function swim(w: number, d: number, m: number) {
  add(
    w,
    d,
    "swim",
    "Comfortable swim",
    `${m} min swimming at a comfortable effort; pause when needed.`,
    m,
  );
}
function bike(w: number, d: number, m: number, effort = "easy") {
  add(w, d, "bike", "Steady ride", `Ride ${m} min at ${effort} effort.`, m);
}
function run(w: number, d: number, m: number, cool = 5, effort = "easy") {
  add(
    w,
    d,
    "run",
    "Steady run",
    `Preparation: 10 min brisk walking. Running: ${m} min at ${effort} effort.${cool ? ` Finish: ${cool} min cooling down.` : " The table does not specify an additional cool-down."}`,
    10 + m + cool,
  );
}
function ride(w: number, d: number, m: number, cool = 5, effort = "medium") {
  add(
    w,
    d,
    "bike",
    "Ride with preparation & finish",
    `Preparation: 10 min gentle pedalling. Main ride: ${m} min at ${effort} effort. Finish: ${cool} min cooling down.`,
    10 + m + cool,
  );
}
function swimIntervals(w: number, d: number, m: number, effort: string) {
  add(
    w,
    d,
    "swim",
    "Swim repetitions",
    `Preparation: 5 min swimming. Main set: 4 repetitions of ${m} min at ${effort} effort; 1 min recovery between repetitions. Finish: 5 min comfortable swimming. Recovery placement is retained from the source; Trainkit does not assign a total duration.`,
  );
}
function brick(w: number, main: number, cool: number) {
  add(
    w,
    5,
    "bike",
    `Week ${w} brick · bike then run`,
    `Linked brick, leg 1 of 2: 10 min gentle pedalling, ${main} min moderate pedalling, then ${cool} min cooling down. Change into running shoes immediately afterward and continue with the linked 10-minute run.`,
    10 + main + cool,
  );
  add(
    w,
    5,
    "run",
    `Week ${w} brick · run after bike`,
    "Linked brick, leg 2 of 2: run 10 min at an easy effort directly after this day's bike leg, with minimal transition time.",
    10,
  );
}
// Monday = 0. Rest/optional-strength cells are deliberately not endurance entries.
// Week 1
swim(1, 1, 20);
bike(1, 2, 40);
run(1, 3, 20);
swim(1, 4, 20);
ride(1, 5, 30);
run(1, 6, 25, 0);
// Week 2
swim(2, 1, 25);
bike(2, 2, 40);
run(2, 3, 20);
swim(2, 4, 20);
ride(2, 5, 40);
run(2, 6, 30, 0);
// Week 3
swim(3, 1, 30);
bike(3, 2, 40);
run(3, 3, 20);
swim(3, 4, 20);
ride(3, 5, 45);
run(3, 6, 30, 0);
// Week 4: Wednesday, Friday and Sunday also rest / optional strength.
swimIntervals(4, 1, 3, "hard");
ride(4, 3, 40, 5, "easy");
run(4, 5, 30, 5, "easy to medium");
// Week 5
swimIntervals(5, 1, 4, "medium");
bike(5, 2, 45);
run(5, 3, 15);
swim(5, 4, 20);
ride(5, 5, 35);
run(5, 6, 30, 0);
// Week 6
swimIntervals(6, 1, 5, "medium");
bike(6, 2, 45);
run(6, 3, 20);
swim(6, 4, 20);
ride(6, 5, 40);
run(6, 6, 40, 0);
// Week 7: the publisher does not say whether the hard five minutes is within the forty.
swimIntervals(7, 1, 4, "hard");
bike(7, 2, 45);
run(7, 3, 20);
swim(7, 4, 20);
add(
  7,
  5,
  "bike",
  "Ride with a hard segment",
  "Preparation: 10 min gentle pedalling. Main instruction: 40 min at medium effort with 5 min at hard effort. Finish: 5 min cooling down. The source does not resolve whether those 5 hard minutes are included in the 40; total duration remains unspecified.",
);
run(7, 6, 40, 0);
// Week 8: Wednesday, Friday and Sunday also rest / optional strength.
add(
  8,
  1,
  "swim",
  "Continuous swim",
  "Preparation: 5 min swimming. Main set: 15 min steady medium-hard swimming. Finish: 5 min cooling down.",
  25,
);
run(8, 3, 20);
ride(8, 5, 45, 10, "sustained hard");
// Weeks 9–11: Saturday is a linked bike-to-run brick, with both legs on the same date.
swimIntervals(9, 1, 5, "medium-hard");
bike(9, 2, 45);
run(9, 3, 25);
swim(9, 4, 20);
brick(9, 40, 5);
run(9, 6, 30, 0);
swimIntervals(10, 1, 5, "medium-hard");
bike(10, 2, 40);
run(10, 3, 30);
swim(10, 4, 20);
brick(10, 45, 10);
run(10, 6, 40, 0);
swimIntervals(11, 1, 4, "medium");
bike(11, 2, 30, "medium");
run(11, 3, 20);
swim(11, 4, 20);
brick(11, 40, 5);
run(11, 6, 30, 0);
// Week 12: Friday off, Saturday three-sport rehearsal, Sunday race.
run(12, 1, 15);
bike(12, 2, 45);
swimIntervals(12, 3, 3, "easy");
add(
  12,
  5,
  "swim",
  "Race-week brick · swim first",
  "Three-sport brick, leg 1 of 3: swim 10 min at an easy effort; then continue with the linked cycling and running legs.",
  10,
);
add(
  12,
  5,
  "bike",
  "Race-week brick · bike second",
  "Three-sport brick, leg 2 of 3: cycle 15 min at an easy effort after the swim; then continue with the linked run.",
  15,
);
add(
  12,
  5,
  "run",
  "Race-week brick · run third",
  "Three-sport brick, leg 3 of 3: run 10 min at an easy effort after the bike.",
  10,
);
add(
  12,
  6,
  "swim",
  "Sprint race · swim leg",
  "Goal day: the sprint race begins with its 750 m swim. Check your event's course, safety arrangements and start instructions. Race duration is unspecified.",
  undefined,
  0.75,
);
add(
  12,
  6,
  "bike",
  "Sprint race · bike leg",
  "Goal day: the sprint race continues with its 20 km bike leg. Check your event's course and rules. Race duration is unspecified.",
  undefined,
  20,
);
add(
  12,
  6,
  "run",
  "Sprint race · run leg",
  "Goal day: the sprint race finishes with its 5 km run. Check your event's course and finish instructions. Race duration is unspecified.",
  undefined,
  5,
);

export const completeTriathlonPlan: PlanDefinition = {
  id: "caltri-sprint-12",
  sport: "bike",
  multiSport: true,
  title: "Cal Tri · 12-week sprint triathlon",
  provider: "California Triathlon",
  weeks: 12,
  sessionsPerWeek: 9,
  summary:
    "A complete published swim, bike and run schedule with linked bricks and a 750 m / 20 km / 5 km goal race. Up to six training days; up to nine individual sport entries in race week.",
  prerequisite:
    "The publisher describes this as a beginner-to-intermediate sprint programme. It does not publish numerical entry tests; review swim competence, equipment and the first week's demands before enrolling.",
  sourceUrl,
  sourceNote:
    "Training values and weekday positions follow the publisher's full 12-week table, checked 4 December 2026. Start on a Monday to retain the named weekdays; another start rotates them. Monday rest/optional-strength and other rest cells create no endurance session. The introduction says two rest days weekly, but the table usually shows only Monday; the table is preserved. Warm-up/main/cool-down sums are Trainkit arithmetic. Interval swim totals and the ambiguous week-7 bike total remain unknown. Bricks and race day are split into linked sport legs, with no invented durations, transition allowances or extra sessions. Optional strength is handled separately in Athlete toolkit.",
  attribution:
    "Schedule facts: California Triathlon; concise session wording and scheduling presentation: Trainkit.",
  mode: "embedded",
  calendarMode: "fixed",
  totalDays: 84,
  goalDayOffset: 83,
  sessions,
};
