import snapshot from "./expl-builtins.json";
import { buildExplPlan } from "../lib/expl";
import { getRunningGuidance } from "./running-guidance";

/** Local snapshot: EXPL.SPACE transcribes source books; consult them for guidance. */
export const explBuiltInPlans = snapshot.plans.map(({ name, file, workouts }) => {
  const plan = buildExplPlan({ workouts }, name, file, `expl-${file.slice(0, -5)}`);
  const incomplete = file.startsWith("expl_mee_") || file.includes("higdon");
  return {
    ...plan,
    mode: incomplete ? "guide" as const : plan.mode,
    prerequisite: "Choose a schedule appropriate to your recent running experience and mileage.",
    sessions: plan.sessions.map(session => {
      const paceTypo = /(?:0\s+(?:5K|SK)|@\s+SK) race pace/.test(session.detail);
      let detail = session.detail
        .replace("Long run 18 mi (34 km)", "Long run 18 mi (28.97 km; the source incorrectly states 34 km)")
        .replace(/(?:0\s+(?:5K|SK)|@\s+SK) race pace/g, "@ 5K race pace");
      if (paceTypo) detail += "\n\nSource transcription correction: the source’s ‘0’ / ‘SK’ notation is read as ‘at 5K race pace’, consistent with its other 800 m repetitions.";
      const missingLongRunDistance = file === "half_hansons_beginner.json" && session.distanceKm === undefined && detail === "16.1 km Long Run";
      if (missingLongRunDistance) detail += "\n\nSource correction: its numeric distance field is zero; the distance here follows the written 10-mile long-run instruction.";
      const guidance = getRunningGuidance(plan.id, detail);
      return {
        ...session,
        title: session.title.replace(/(?:0\s+(?:5K|SK)|@\s+SK) race pace/g, "@ 5K race pace"),
        ...(missingLongRunDistance ? { distanceKm: 16.09344 } : {}),
        detail: [detail, ...guidance].join("\n\n"),
      };
    }),
    summary: "EXPL.SPACE daily training schedule.",
    sourceNote: `Schedule based on EXPL.SPACE (${file}); ${incomplete ? "The source schedule needs additional instructions or cross-training support before it can be followed fully in the app." : "Workout details and terminology guidance are shown in the app."} Distances converted from miles to kilometres.${plan.sourceNote.includes("Some source expressions") ? " Some source expressions could not be converted and are shown as written; consult EXPL for details." : ""}`,
  };
});
