import type { PlanDefinition, PlanTemplate } from "../types";

const TWHEELS = "https://twheels.ch/en/pages/training-indoorbike";
const BODYBIKE =
  "https://body-bike.com/wp-content/uploads/2024/12/Good-advice-training-sections-with-watt.pdf";
const BODYBIKE_FAQ = "https://body-bike.com/support/faq/";

interface TimedPhase {
  name: "Warm-up" | "Main set" | "Recovery" | "Cool-down";
  minutes: number;
  instruction: string;
}

// Phase totals are also printed in the workout: the user can follow every ride
// without opening a publisher page. Optional extra work is never added to totals.
function workout(phases: TimedPhase[]) {
  return {
    durationMin: phases.reduce((total, phase) => total + phase.minutes, 0),
    detail: phases
      .map((phase) => `${phase.name} (${phase.minutes} min): ${phase.instruction}`)
      .join("\n\n"),
  };
}

function repeatSessions(
  id: string,
  title: string,
  weeks: number,
  sessionsPerWeek: number,
  sourceUrl: string,
  phases: TimedPhase[],
): PlanTemplate[] {
  const ride = workout(phases);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: sessionsPerWeek }, (_, sequence) => ({
      id: `${id}-w${week + 1}-s${sequence + 1}`,
      week: week + 1,
      sequence: sequence + 1,
      title: `Week ${week + 1} · ${title} ${sequence + 1}`,
      ...ride,
      sourceUrl,
    })),
  ).flat();
}

const starterPhases: TimedPhase[] = [
  {
    name: "Warm-up",
    minutes: 4,
    instruction:
      "Pedal lightly at 70–80 rpm; keep conversation comfortable. On the publisher’s 32-level bike, use resistance 4–8.",
  },
  {
    name: "Main set",
    minutes: 8,
    instruction:
      "Ride steadily at 80–90 rpm with slightly more resistance (8–12 on the publisher’s bike). Keep your torso still and your grip relaxed. This baseline version omits the source’s optional accelerations; there are no intervals or between-set recoveries.",
  },
  {
    name: "Cool-down",
    minutes: 3,
    instruction:
      "Use minimal resistance and pedal gently as your heart rate settles.",
  },
];

const basePhases: TimedPhase[] = [
  {
    name: "Warm-up",
    minutes: 5,
    instruction:
      "Pedal at 80–85 rpm with light resistance (6–10 on the publisher’s 32-level bike).",
  },
  {
    name: "Main set",
    minutes: 15,
    instruction:
      "Hold 80–90 rpm at moderate resistance (10–14 on the publisher’s bike). The source gives effort 6/10 with full-sentence conversation. Keep power steady; every five minutes relax your shoulders and elbows and check smooth pedalling. This is continuous riding; no interval recovery is prescribed.",
  },
  {
    name: "Cool-down",
    minutes: 5,
    instruction: "Reduce resistance and spin easily.",
  },
];

const ftpPhases: TimedPhase[] = [
  {
    name: "Warm-up",
    minutes: 10,
    instruction:
      "Warm up with brief accelerations reaching FTP (functional threshold power). The publisher leaves their number and length open within these ten minutes.",
  },
  {
    name: "Main set",
    minutes: 20,
    instruction:
      "Ride in the upper part of your sweet-spot zone. BODY BIKE defines the whole sweet-spot range as 85–95% of FTP (approximately 62–69% of its calibrated maximum-watt level); aim toward the upper end, as the programme prescribes.",
  },
  {
    name: "Recovery",
    minutes: 4,
    instruction:
      "Pedal at approximately 50% of your calibrated maximum-watt level. The source uses maximum watts here, not 50% of FTP.",
  },
  {
    name: "Main set",
    minutes: 20,
    instruction: "Repeat the upper sweet-spot effort from the first block.",
  },
  {
    name: "Cool-down",
    minutes: 6,
    instruction: "Cool down at 100 rpm.",
  },
];

const twheelsSetup =
  "Beginner indoor-bike routine. Before the first ride allow a separate 5–10 minutes for bike setup: saddle near hip height, knee slightly bent at the bottom of the pedal stroke, hips steady. Resistance numbers refer only to TWHEELS’s 32-level bike; on another trainer use the described effort and cadence rather than copying level numbers. If cadence is not displayed, count one pedal’s revolutions for 15 seconds and multiply by four.";

export const completeCyclingPlans: PlanDefinition[] = [
  {
    id: "twheels-cardio-start",
    sport: "bike",
    title: "Cardio start · repeatable beginner week",
    provider: "TWHEELS · Lena Brunner",
    weeks: 1,
    sessionsPerWeek: 2,
    summary:
      "Two gentle 15-minute indoor rides. Repeat this starter week; the publisher suggests 2–3 rides weekly and adding its 25-minute base ride after 2–3 weeks.",
    prerequisite: twheelsSetup,
    sourceUrl: TWHEELS,
    mode: "embedded",
    sourceNote:
      "Checked 4 December 2026. Published Cardio start routine and 15-minute starter session, including the full timed baseline without optional accelerations. The publisher specifies 2–3 sessions per week and a transition after 2–3 weeks, not a fixed multiweek calendar; TrainKit displays its two-session option as one repeatable week. Setup time is separate from the 15-minute ride. Timing, cadence and resistance facts are reformatted in original wording; no redistribution licence or endorsement is claimed.",
    sessions: repeatSessions(
      "twheels-cardio-start",
      "Starter ride",
      1,
      2,
      TWHEELS,
      starterPhases,
    ),
  },
  {
    id: "twheels-base-endurance",
    sport: "bike",
    title: "Base endurance · repeatable next-step week",
    provider: "TWHEELS · Lena Brunner",
    weeks: 1,
    sessionsPerWeek: 2,
    summary:
      "Two 25-minute steady indoor rides. A repeatable next step after the starter routine; the publisher recommends 2–3 sessions per week.",
    prerequisite: twheelsSetup,
    sourceUrl: TWHEELS,
    mode: "embedded",
    sourceNote:
      "Checked 4 December 2026. Published Base endurance (25 minutes) routine with all three timed phases. The source suggests adding it after 2–3 weeks of Cardio start. This is its two-session weekly option, not a newly invented progression or a claim of a publisher-defined course length. Timing, cadence and resistance facts are reformatted in original wording; no redistribution licence or endorsement is claimed.",
    sessions: repeatSessions(
      "twheels-base-endurance",
      "Base ride",
      1,
      2,
      TWHEELS,
      basePhases,
    ),
  },
  {
    id: "bodybike-ftp6",
    sport: "bike",
    title: "FTP improvement · six-week indoor programme",
    provider: "BODY BIKE · Christian de Thurah",
    weeks: 6,
    sessionsPerWeek: 3,
    summary:
      "Three 60-minute indoor sessions weekly for six weeks. The publisher repeats the same two sweet-spot blocks throughout; this is a demanding next step for riders with an established base.",
    prerequisite:
      "Be comfortable riding for an hour and have suitable indoor power measurement with an established FTP and BODY BIKE maximum-watt calibration. Maximum-watt percentages and FTP percentages are different scales. This programme has 40 minutes of sweet-spot work per ride; choose the short starter routine first if you are beginning exercise.",
    sourceUrl: BODYBIKE,
    mode: "embedded",
    sourceNote:
      `Checked 4 December 2026. The public Training sections with watt PDF prescribes this complete 60-minute workout three times weekly for six weeks. No week-to-week intensity progression is added. Sweet-spot definitions are from the manufacturer’s FAQ: ${BODYBIKE_FAQ} The warm-up’s short accelerations have no published count or duration, so that choice remains within its prescribed ten minutes. The source supplies cooldown cadence but no power target. Numeric facts are reformatted in original wording; no redistribution licence, performance guarantee or endorsement is claimed.`,
    sessions: repeatSessions(
      "bodybike-ftp6",
      "Sweet-spot ride",
      6,
      3,
      `${BODYBIKE}#page=1`,
      ftpPhases,
    ),
  },
];
