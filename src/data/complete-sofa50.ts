import type { PlanDefinition, PlanTemplate } from "../types";

const SOURCE = "https://www.macmillan.org.uk/assets/8-week-sofa-to-50km.pdf";

interface Ride {
  title: string;
  durationMin?: number;
  distanceKm?: number;
  detail: string;
}

// Original summaries of the factual prescriptions on the PDF's eight pages,
// checked against the original on 2026-12-04. Source nominal hill totals are
// retained in text, not presented as a reconciled calendar duration.
const easy = (minutes: number, extra = "", cadence = true): Ride => ({
  title: `${minutes} min easy outdoor ride`,
  durationMin: minutes,
  detail: `Ride a flat loop for ${minutes} minutes at RPE 3–4: easy enough for full conversation. Keep the effort even.${cadence ? " Use your gears to maintain about 80–90 rpm." : " Use easy gears to keep the load on your legs low."}${extra ? ` ${extra}` : ""}`,
});

const tempo = (effort: number, ending: number, extra = ""): Ride => ({
  title: `60 min outdoor ride · ${effort} min tempo`,
  durationMin: 20 + effort + ending,
  detail: `On a flat loop: 20 min easy at RPE 3–4; ${effort} min tempo at RPE 5–6; ${ending} min easy at RPE 3–4. Easy effort allows full conversation; tempo allows short sentences. Increase effort without sprinting, pace it evenly and use your gears to keep your legs spinning.${extra ? ` ${extra}` : ""}`,
});

const hill = (count: number, finish: number, extra: string): Ride => ({
  title: `${count} × 5 min outdoor hill climbs · source timing discrepancy`,
  detail: `Warm up with 10 min easy riding on flat terrain. Complete ${count} climbs of 5 min on a challenging hill; pace the start and reach RPE 7–8 toward the end (speech limited to single words). Roll downhill to recover, allowing 5 min for recovery between climbs. Finish with ${finish} min steady flat riding at RPE 3–4. ${extra}\n\nSource timing discrepancy: the source labels this ride 60 min. The stated warm-up, climbs, recoveries between climbs and finishing section add to ${10 + count * 5 + (count - 1) * 5 + finish} min before any descent after the last climb. The source does not explain that last descent or how it fits the total. Follow the stated sections; the calendar leaves total duration unspecified rather than shorten a section or invent a recovery.`,
});

const fuel = "Sip water about every 10 min and eat a small portion, such as half an energy bar or a gel, every 20–30 min.";
const rolling = (minutes: number, extra: string): Ride => ({
  title: `${minutes} min outdoor endurance ride · some climbs`,
  durationMin: minutes,
  detail: `Choose a loop with a few climbs. Ride ${minutes} min mostly at easy RPE 3–4, allowing effort to rise to tempo RPE 5–6 on climbs without attacking them. ${fuel} ${extra}`,
});

const weeks: Ride[][] = [
  [
    easy(30, "Check your bicycle's setup, kit and route before starting."),
    easy(30, "Find a sustainable pace rather than pushing harder than the previous ride."),
    easy(30, "Keep your upper body relaxed."),
  ],
  [
    easy(45, "Pay attention to controlled cornering and resolve any bicycle setup issues."),
    easy(45, "Repeat the first ride's route. Practise taking and replacing your water bottle while riding where safe."),
    easy(60, "Sip water about every 10 min."),
  ],
  [
    tempo(20, 20),
    tempo(20, 20, "Adjust the effort if you pushed too hard in the previous ride."),
    easy(90, "Sip water about every 10 min; eat a small portion such as half an energy bar after 60 min."),
  ],
  [
    tempo(20, 20, "If using the same loop, you may cover more ground in the tempo section while staying at the prescribed effort."),
    tempo(20, 20),
    easy(120, `${fuel} A halfway café stop is allowed; keep 120 min of riding.`),
  ],
  [
    tempo(20, 20),
    easy(30, "Keep this recovery spin very easy.", false),
    easy(60, "Sip water about every 10 min. Keep the ride to the prescribed hour during this recovery week."),
  ],
  [
    hill(3, 25, "Try to reach the same point on every climb; practise both seated and standing climbing."),
    tempo(25, 15),
    rolling(150, "Start eating and drinking regularly from the beginning. A café stop is allowed. Plan your 50 km route if you are not entering an organised event."),
  ],
  [
    hill(4, 20, "Pace the extra repetition. Try alternating 1 min seated and 1 min standing during the climbs."),
    tempo(30, 10),
    rolling(90, "Test the clothing, kit and fuelling you will use for the goal ride. Check the bicycle is ready for next week."),
  ],
  [
    easy(30, "Taper this week; avoid extra training."),
    easy(30, "Keep it easy and check your kit before the goal ride."),
    easy(20, "A short, easy spin before the goal ride; do not turn it into extra training."),
    {
      title: "50 km outdoor goal ride",
      distanceKm: 50,
      detail: "Complete 50 km outdoors. Use the pacing and fuelling practised in training: mostly RPE 3–4, with higher effort on climbs if necessary. Eat and drink small amounts regularly from the start. There is no prescribed finish time.",
    },
  ],
];

const sessions: PlanTemplate[] = weeks.flatMap((week, wi) => week.map((ride, si) => ({
  ...ride,
  id: `bc-sofa50-w${wi + 1}-s${si + 1}`,
  week: wi + 1,
  sequence: si + 1,
  sourceUrl: `${SOURCE}#page=${wi + 1}`,
})));

export const completeSofa50Plan: PlanDefinition = {
  id: "bc-sofa50",
  sport: "bike",
  title: "Sofa to 50km",
  provider: "British Cycling",
  weeks: 8,
  sessionsPerWeek: 3,
  summary: "Eight weeks of outdoor riding toward 50 km: three rides weekly, with four rides in the final week. Every ride includes its terrain, effort and instructions.",
  prerequisite: "A roadworthy bicycle, suitable outdoor routes and the ability to ride safely. Choose at least four available weekdays for the final week. RPE means perceived exertion: 3–4 easy/full conversation, 5–6 tempo/short sentences, 7–8 hard/single words. This plan needs outdoor flat loops and hills.",
  sourceUrl: SOURCE,
  sourceNote: "Original British Cycling schedule checked 4 December 2026; factual recipes paraphrased for TrainKit. Choose at least four available days: normal weeks use the first, second and last; week eight also uses the penultimate day. This is your flexible calendar arrangement. On other days, rest or choose 0–60 min of yoga, Pilates, strength work or swimming; the source encourages one cross-training session weekly but permits rest instead. Keep a full rest day before normal long rides; the final week instead has a 20-minute spin before the goal. The source's final-week prose names an extra Thursday rest day while its table places it Friday; the app preserves the ordered rides on your chosen days. The two hill rides disclose conflicting or ambiguous source totals; no corrected total is invented. No publisher endorsement is claimed.",
  mode: "embedded",
  sessions,
};
