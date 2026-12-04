import type { PlanDefinition, PlanTemplate } from "../types";

const swimathon =
  "https://static1.squarespace.com/static/616460a14335755190c95f3b/t/678f6c1e9e08211137951832/1737452582587/10-week-400m%2B2025.pdf";
const swimjim = "https://www.swimjim.com/blog/swim-workouts-for-beginners";
const hermida = "https://rouvy.com/workouts/jose-hermidas-plan";
const hour =
  "https://www.trainingpeaks.com/training-plans/cycling/tp-542738/the-1-hour-indoor-cycling-training-plan-3-sessions-week";
const push = "https://rouvy.com/workouts/push-harder";

const swimathonTargets = [75, 100, 125, 150, 175, 200, 250, 300, 350, 400];
const swimJimSets = [100, 100, 150, 150, 200, 200, 250, 250];

function rides(
  id: string,
  url: string,
  minutes: number[][],
  names?: string[][],
): PlanTemplate[] {
  return minutes.flatMap((week, wi) =>
    week.map((durationMin, si) => ({
      id: `${id}-w${wi + 1}-s${si + 1}`,
      week: wi + 1,
      sequence: si + 1,
      title: names?.[wi]?.[si]
        ? `Week ${wi + 1} · ${names[wi][si]}`
        : `Week ${wi + 1} · Indoor ride ${si + 1}`,
      durationMin,
      detail:
        "Indoor trainer session. Open the publisher's guide for the complete workout and effort instructions.",
      sourceUrl: url,
    })),
  );
}

const trainerNote =
  "Calendar weekday placement is your choice. Execute workouts in the publisher's service; TrainKit does not control the trainer.";

export const additionalPlans: PlanDefinition[] = [
  {
    id: "swimathon-400",
    sport: "swim",
    title: "10-week 400 m plan",
    provider: "Swimathon",
    weeks: 10,
    sessionsPerWeek: 2,
    summary:
      "A gentle pool progression from a 75 m target to 400 m. The publisher allows one or two sessions per week; this calendar uses two.",
    prerequisite:
      "You should already be able to swim 25 m. Swim where professional safety staff are present; this is not a learn-to-swim course.",
    sourceUrl: swimathon,
    mode: "guide",
    sourceNote:
      "Publisher targets shown. Two sessions per week and weekday placement are this app's arrangement. Open the PDF for the complete sessions and safety guidance. In weeks 8 and 9, printed components add up to 250 m and 325 m respectively, although the targets are 300 m and 350 m.",
    sessions: swimathonTargets.flatMap((metres, wi) =>
      [1, 2].map((sequence) => ({
        id: `swimathon-400-w${wi + 1}-s${sequence}`,
        week: wi + 1,
        sequence,
        title: `Week ${wi + 1} · Publisher target ${metres} m`,
        distanceKm: metres / 1000,
        detail: `Publisher target: ${metres} m. ${wi === 0 ? "The session starts with 3 × 25 m. " : ""}${wi === 7 || wi === 8 ? `The printed components add up to ${wi === 7 ? 250 : 325} m, less than the stated target. ` : ""}Open the publisher PDF for the full workout.`,
        sourceUrl: `${swimathon}#page=3`,
      })),
    ),
  },
  {
    id: "swimjim-beginner",
    sport: "swim",
    title: "Beginner swim workouts",
    provider: "SwimJim",
    weeks: 8,
    sessionsPerWeek: 3,
    summary:
      "Eight weeks of pool workouts, three times per week. Published main sets progress from 100 m to 250 m; complete session distances are longer.",
    prerequisite:
      "Requires swimming beyond a single 25 m length, including the warm-up. Consult the guide before starting.",
    sourceUrl: swimjim,
    mode: "guide",
    sourceNote:
      "The numbers are main-set distances, not full workout totals. The guide also specifies a 100–200 m warm-up, four lengths with a kickboard, and a cooldown of unspecified distance. Weekday placement is your choice; open the publisher's guide for the complete workout.",
    sessions: swimJimSets.flatMap((metres, wi) =>
      [1, 2, 3].map((sequence) => ({
        id: `swimjim-beginner-w${wi + 1}-s${sequence}`,
        week: wi + 1,
        sequence,
        title: `Week ${wi + 1} · Main set ${metres} m + warm-up/cooldown`,
        detail: `Main set: ${metres} m. The complete session also includes warm-up, kickboard work and cooldown; its total distance is not specified. Open the publisher's guide for full instructions.`,
        sourceUrl: swimjim,
      })),
    ),
  },
  {
    id: "rouvy-hermida",
    sport: "bike",
    title: "José Hermida's plan",
    provider: "ROUVY",
    weeks: 6,
    sessionsPerWeek: 2,
    summary:
      "Indoor trainer plan with two rides weekly, progressing to longer and harder sessions.",
    prerequisite:
      "You should already be comfortable riding; later workouts include HIIT and a 90-minute ride. Check ROUVY's trainer compatibility, account and subscription requirements.",
    sourceUrl: hermida,
    mode: "guide",
    sourceNote: trainerNote,
    sessions: rides(
      "rouvy-hermida",
      hermida,
      [
        [58, 28],
        [34, 35],
        [28, 56],
        [42, 36],
        [90, 50],
        [69, 33],
      ],
      [
        ["Aerobic endurance", "Pyramidal"],
        ["Sprint", "Strength"],
        ["HIIT lactate shuttling", "Tempo"],
        ["Cadence", "Contrast"],
        ["Endurance + tempo", "HIIT"],
        ["Tempo 2", "HIIT over-under"],
      ],
    ),
  },
  {
    id: "hycys-indoor-hour",
    sport: "bike",
    title: "The 1 Hour Indoor Cycling Training Plan",
    provider: "HYCYS / Bjoern Geesmann",
    weeks: 4,
    sessionsPerWeek: 3,
    summary: "Indoor trainer plan with three one-hour rides each week.",
    prerequisite:
      "You should already be comfortable cycling. Check the publisher's effort instructions and trainer, power and heart-rate equipment requirements. The free plan requires a TrainingPeaks account.",
    sourceUrl: hour,
    mode: "guide",
    sourceNote: `${trainerNote} Full effort structure is available on TrainingPeaks.`,
    sessions: rides(
      "hycys-indoor-hour",
      hour,
      Array.from({ length: 4 }, () => [60, 60, 60]),
    ),
  },
  {
    id: "rouvy-push-harder",
    sport: "bike",
    title: "Push Harder",
    provider: "ROUVY",
    weeks: 6,
    sessionsPerWeek: 3,
    summary:
      "Indoor trainer plan with three rides weekly and higher-intensity training.",
    prerequisite:
      "For riders ready for higher-intensity work, including rides up to 100 minutes. Check ROUVY's trainer compatibility, account and subscription requirements.",
    sourceUrl: push,
    mode: "guide",
    sourceNote: trainerNote,
    sessions: rides("rouvy-push-harder", push, [
      [50, 60, 85],
      [56, 55, 50],
      [50, 70, 50],
      [54, 66, 90],
      [64, 60, 100],
      [60, 50, 70],
    ]),
  },
];
