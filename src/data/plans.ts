import type { PlanDefinition, PlanTemplate } from "../types";
import { additionalPlans } from "./indoor-and-beginner";
import { explBuiltInPlans } from "./expl-builtins";
import { completeSwimmingPlans } from "./complete-swimming";
import { completeCyclingPlans } from "./complete-cycling";
import { completeUltraPlans } from "./complete-ultra";
import { learnToSwimPlan } from "./learn-to-swim";
import { completeTriathlonPlan } from "./complete-triathlon";

const NHS =
  "https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/";
const CYCLING = "https://www.macmillan.org.uk/assets/8-week-sofa-to-50km.pdf";
const SWIMMING =
  "https://www.swimming.org/members/swimming-fitness-training-plan/";

// Minutes, in source order. All running sessions also include 5-minute walks
// before and after the main set; totals below include both walks.
const runningWeeks = [
  [{ set: "7 × (run 1 min, walk 90 sec), then run 1 min.", total: 28.5 }],
  [{ set: "5 × (run 90 sec, walk 2 min), then run 90 sec.", total: 29 }],
  [
    {
      set: "Run 90 sec; walk 90 sec; run 3 min; walk 3 min; run 90 sec; walk 90 sec; run 3 min.",
      total: 25,
    },
  ],
  [
    {
      set: "Run 3 min; walk 90 sec; run 5 min; walk 150 sec; run 3 min; walk 90 sec; run 5 min.",
      total: 31.5,
    },
  ],
  [
    {
      set: "Run 5 min; walk 3 min; run 5 min; walk 3 min; run 5 min.",
      total: 31,
    },
    { set: "Run 8 min; walk 5 min; run 8 min.", total: 31 },
    { set: "Run 20 min.", total: 30 },
  ],
  [
    {
      set: "Run 5 min; walk 3 min; run 8 min; walk 3 min; run 5 min.",
      total: 34,
    },
    { set: "Run 10 min; walk 3 min; run 10 min.", total: 33 },
    { set: "Run 25 min.", total: 35 },
  ],
  [{ set: "Run 25 min.", total: 35 }],
  [{ set: "Run 28 min.", total: 38 }],
  [{ set: "Run 30 min.", total: 40 }],
];

const running: PlanTemplate[] = runningWeeks.flatMap((week, wi) =>
  Array.from({ length: 3 }, (_, si) => {
    const workout = week.length === 1 ? week[0] : week[si];
    return {
      id: `nhs-c25k-w${wi + 1}-s${si + 1}`,
      week: wi + 1,
      sequence: si + 1,
      title: `Week ${wi + 1} · Run ${si + 1}`,
      durationMin: workout.total,
      detail: `Walk 5 min to warm up. ${workout.set} Walk 5 min to cool down. Comfortable pace; keep a rest day between runs. Open the original guide for full context.`,
      sourceUrl: NHS,
    };
  }),
);

const cyclingMinutes = [
  [30, 30, 30],
  [45, 45, 60],
  [60, 60, 90],
  [60, 60, 120],
  [60, 30, 60],
  [60, 60, 150],
  [60, 60, 90],
  [30, 30, 20, undefined],
];
const cycling: PlanTemplate[] = cyclingMinutes.flatMap((week, wi) =>
  week.map((minutes, si) => ({
    id: `bc-sofa50-w${wi + 1}-s${si + 1}`,
    week: wi + 1,
    sequence: si + 1,
    title:
      wi === 7 && si === 3
        ? "Week 8 · 50 km goal ride"
        : `Week ${wi + 1} · Ride ${si + 1}`,
    ...(minutes === undefined ? { distanceKm: 50 } : { durationMin: minutes }),
    detail:
      "Calendar reference only. Open the British Cycling PDF for the prescribed effort, terrain, preparation and recovery instructions.",
    sourceUrl: `${CYCLING}#page=${wi + 1}`,
  })),
);

const swimMetres = [
  300, 350, 450, 500, 600, 700, 750, 800, 900, 950, 1000, 1100, 1200, 1250,
  1350, 1500, 1550, 1650, 1800, 2000,
];
const swimming: PlanTemplate[] = swimMetres.map((metres, i) => ({
  id: `se-fitness-s${i + 1}`,
  week: Math.floor(i / 2) + 1,
  sequence: (i % 2) + 1,
  title: `Pool session ${i + 1}`,
  distanceKm: metres / 1000,
  detail: `Published total: ${metres} m. Open session ${i + 1} in the Swim England guide for the full set and equipment. Free membership may be required. Calendar weeks reflect your two-session arrangement.`,
  sourceUrl:
    i === 0 || i === 19
      ? `https://www.swimming.org/members/pool-training-session-${i + 1}/`
      : SWIMMING,
}));

const sourcePlans: PlanDefinition[] = [
  {
    id: "nhs-c25k",
    sport: "run",
    title: "Couch to 5K",
    provider: "NHS",
    weeks: 9,
    sessionsPerWeek: 3,
    summary:
      "Build toward 30 minutes of running across nine weeks. Three sessions each week, with rest between runs.",
    prerequisite:
      "For beginners. Start at a comfortable pace; repeat a session or week when needed. Speak to a GP first if you are worried about your health.",
    sourceUrl: NHS,
    mode: "embedded",
    sourceNote:
      "Original reference checked 4 December 2026. Numeric schedule reformatted for TrainKit. The goal is 30 minutes running; distance varies. This app is not endorsed by the NHS.",
    attribution:
      "Contains public sector information licensed under the Open Government Licence v3.0. https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    sessions: running,
  },
  {
    id: "bc-sofa50",
    sport: "bike",
    title: "Sofa to 50km",
    provider: "British Cycling",
    weeks: 8,
    sessionsPerWeek: 3,
    summary:
      "Outdoor road-riding plan toward 50 km. Three rides in most weeks; four rides in the final week.",
    prerequisite:
      "A roadworthy bicycle and ability to ride safely. At least four available weekdays are needed for the final week. The publisher recommends consulting your doctor before starting.",
    sourceUrl: CYCLING,
    mode: "guide",
    sourceNote:
      "Factual duration references only; full workouts remain in the publisher PDF hosted by Macmillan. Choose at least four available days: normal weeks use the first, second and last; week eight adds the penultimate day. Calendar placement is your arrangement. No republication licence or endorsement is claimed.",
    sessions: cycling,
  },
  {
    id: "se-fitness",
    sport: "swim",
    title: "Swimming Fitness Training Plan",
    provider: "Swim England",
    weeks: 10,
    sessionsPerWeek: 2,
    summary:
      "20 ordered pool sessions, from 300 m to 2,000 m. TrainKit arranges them at your chosen two sessions per week.",
    prerequisite:
      "You must already be able to swim; this is not a learn-to-swim course. Published length totals assume a 25 m pool. A free Swim England account is needed for most full sessions.",
    sourceUrl: SWIMMING,
    mode: "guide",
    sourceNote:
      "The publisher specifies 20 sessions, not a ten-week programme. Ten weeks is this app’s two-per-week calendar arrangement. Distances are factual totals, not continuous-swim prescriptions. Open the guide for instructions; no workout redistribution licence or endorsement is claimed.",
    sessions: swimming,
  },
  ...additionalPlans,
  ...explBuiltInPlans,
];

// Preserve IDs and template IDs so existing calendars gain the complete sets
// without losing their dates, completion records or weekday adjustments.
const completeReplacements = new Map(
  completeSwimmingPlans.map((plan) => [plan.id, plan]),
);
export const plans: PlanDefinition[] = [
  ...sourcePlans.map((plan) => completeReplacements.get(plan.id) ?? plan),
  ...completeCyclingPlans,
  ...completeUltraPlans,
  learnToSwimPlan,
  completeTriathlonPlan,
];
