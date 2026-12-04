import type { PlanDefinition, PlanTemplate } from "../types";

const SOURCE = "https://www.andrewmillercoaching.com/uploads/b/88b71a40-26ec-11ec-8121-71ecb42e84ba/3c13ecf0-970a-11ee-bf6b-91354db3f64e.pdf";
const ID = "andrew-miller-100-mile";
type Intervals = readonly [repeats: number, hard: number, recovery: number, rpe: string];
type Week = readonly [optionalMonday: number, tuesday: number | Intervals, wednesday: number, friday: number, saturday: number, sunday: number];

// Source hours:minutes become minutes. Tuples retain the last interval recovery.
const weeks: readonly Week[] = [
  [30,60,40,30,120,60], [30,60,45,30,140,75],
  [30,60,50,30,160,90], [30,45,45,30,105,60],
  [40,[3,4,4,"8"],45,30,165,90], [40,[2,6,3,"7–8"],50,35,180,90],
  [40,[3,5,5,"8"],55,35,200,105], [40,50,45,35,150,90],
  [45,[2,8,4,"7–8"],60,40,210,105], [45,[4,4,4,"8"],60,40,225,105],
  [45,[2,10,5,"7–8"],60,40,240,120], [45,60,45,40,165,100],
  [45,[4,4,4,"8"],60,45,240,120], [45,[2,12,6,"7–8"],65,45,260,120],
  [45,[4,5,5,"8"],60,45,280,120], [45,60,45,45,180,105],
  [45,[2,12,6,"7–8"],65,45,280,120], [45,[4,5,5,"8"],65,45,300,120],
  [45,[2,12,6,"7–8"],70,45,320,120], [45,60,45,45,210,105],
  [45,[4,5,5,"8"],60,45,320,120], [45,[2,12,6,"7–8"],60,45,330,120],
  [45,[5,4,4,"8"],60,45,340,120],
];

function sourcePage(week: number) {
  return `${SOURCE}#page=${week <= 4 ? 1 : Math.floor((week - 5) / 2) + 2}`;
}

function easy(week: number, dayOffset: number, minutes: number, extra = "", optional = false): PlanTemplate {
  return {
    id: `${ID}-w${week}-d${dayOffset + 1}`, week, sequence: dayOffset + 1, dayOffset,
    title: `${optional ? "Optional · " : ""}${dayOffset === 5 && week < 24 ? "Long trail run" : dayOffset === 6 && hikingWeeks.has(week) ? "Easy run / hiking practice" : "Easy run"}`,
    durationMin: minutes,
    detail: `${optional ? "Optional session: take a rest day instead if you do not choose this run. " : ""}Run ${minutes} min at a conversational effort. Walk steep hills when needed to keep that effort. ${extra} The source prescribes continuous easy running, with no separately timed warm-up, cooldown or interval recoveries.`,
    sourceUrl: sourcePage(week),
  };
}

function interval(week: number, dayOffset: number, prescription: Intervals): PlanTemplate {
  const [repeats, hard, recovery, effort] = prescription;
  return {
    id: `${ID}-w${week}-d${dayOffset + 1}`, week, sequence: dayOffset + 1, dayOffset,
    title: `${repeats} × ${hard} min intervals`, durationMin: 40 + repeats * (hard + recovery),
    detail: `Warm-up: run 20 min at conversational effort.\n\nMain set: ${repeats} × (${hard} min hard at RPE ${effort}/10, then ${recovery} min very easy). Complete every recovery, including after the last hard repetition; go as slowly as needed.\n\nCooldown: run 20 min at conversational effort.${week === 18 ? "\n\nSource clarification: the week’s table says 5 × 4, but its complete workout instructions specify 4 × 5 with 5-minute recoveries; this session follows those detailed instructions." : ""}`,
    sourceUrl: sourcePage(week),
  };
}

const hikingWeeks = new Set([1,2,3,5,6,7,9,10,11,13,14,15,16,17,19,20,21,22,23]);
const optionalFinishWeeks = new Set([13,14,17,18,21]);
const fasterFinishWeeks = new Set([15,19,22,23]);
const sessions: PlanTemplate[] = weeks.flatMap((row, index) => {
  const week = index + 1;
  const [mon, tue, wed, fri, sat, sun] = row;
  const longDetail = [
    "Use terrain resembling your race and practise your planned race food and drink.",
    optionalFinishWeeks.has(week) ? "If feeling good, increase your pace for the final 30 min." : "",
    fasterFinishWeeks.has(week) ? "Increase your pace for the final 30 min; the source gives no numerical target for that increase." : "",
  ].filter(Boolean).join(" ");
  return [
    easy(week,0,mon,"",true),
    typeof tue === "number" ? easy(week,1,tue) : interval(week,1,tue),
    easy(week,2,wed), easy(week,4,fri), easy(week,5,sat,longDetail),
    easy(week,6,sun,hikingWeeks.has(week) ? "Hike the uphills to practise efficient hiking; run the downhill sections." : ""),
  ];
});

// Wednesday becomes rest in the taper; Friday carries the week-24 intervals.
const taper = "Avoid substantial hills this week.";
sessions.push(
  easy(24,0,45,taper,true), easy(24,1,60,taper), easy(24,3,45,taper),
  interval(24,4,[2,12,6,"7–8"]), easy(24,5,45,taper), easy(24,6,60,taper),
  easy(25,0,45,taper), easy(25,1,30,taper), easy(25,3,20,taper),
  easy(25,4,10,`${taper} Have your race equipment ready at least 24 hours before starting.`),
  {
    id: `${ID}-race`, week: 25, sequence: 6, dayOffset: 5,
    title: "100-mile race · may continue the next day", distanceKm: 160.9344,
    detail: "Complete your 100-mile race (160.9344 km). The source marks the race across Saturday and Sunday; this is one event starting on your selected race date, with the following day reserved for continuing it. No finish time or race effort target is prescribed. Eat and drink throughout, divide the route into manageable sections, and arrange lights and warm layers before nightfall. If using drop bags, allow for reaching them later than your predicted pace. Keep the pre-race runs easy and avoid substantial hills.",
    sourceUrl: `${SOURCE}#page=12`,
  },
);

export const completeUltraPlans: PlanDefinition[] = [{
  id: ID, sport: "run", title: "100-mile trail ultra · 25-week plan", provider: "Andrew Miller Coaching",
  weeks: 25, sessionsPerWeek: 6,
  summary: "Five prescribed runs plus an optional sixth run most weeks, progressing to a 5 h 40 min long run, with full interval instructions and a taper toward a 100-mile race. Preserves source day order; the race can continue the following day.",
  prerequisite: "For established trail runners preparing for 100 miles. Week one already includes a two-hour long run and five hours ten minutes of required running, plus an optional 30 minutes. This is not an introduction to running. Have appropriate trail access, race equipment and a practised fuelling strategy.",
  sourceUrl: SOURCE,
  sourceNote: "Checked 4 December 2026 against the coach’s public 12-page 100M Training Plan PDF. Numeric prescriptions are reformatted in original wording. Monday runs in weeks 1–24 remain explicitly optional; Thursday is rest through week 23, then Wednesday is rest in weeks 24–25. Week 18 follows the complete 4 × 5-minute recipe despite the table’s conflicting 5 × 4 label. The final race is one 100-mile event starting Saturday and potentially continuing Sunday. Week 25 Monday is not marked optional. Continuous easy runs have a total duration and conversational effort; no extra warm-up/cooldown is invented. The coach suggests stretching/foam rolling in recovery weeks without a specific exercise prescription; those are not scheduled as running workouts. No redistribution licence or endorsement is claimed.",
  attribution: "Andrew Miller Coaching, 100M Training Plan.",
  mode: "embedded", calendarMode: "fixed", totalDays: 175, goalDayOffset: 173, sessions,
}];
