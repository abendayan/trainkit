import snapshot from "./expl-builtins.json";
import { buildExplPlan } from "../lib/expl";
import { getRunningGuidance } from "./running-guidance";
import { enrichHigdonSession, higdonSourceUrl } from "./higdon-guidance";
import { enrichMeeSession, getMeeCompletion } from "./mee-guidance";

/** Local schedules with local instructions; source URLs are provenance only. */
export const explBuiltInPlans = snapshot.plans.map(({ name, file, workouts }) => {
  const plan = buildExplPlan({ workouts }, name, file, `expl-${file.slice(0, -5)}`);
  const completion = getMeeCompletion(plan.id);
  const incomplete = completion !== undefined;
  const higdon = higdonSourceUrl(plan.id);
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
      const guidance = incomplete ? [] : getRunningGuidance(plan.id, detail);
      const enriched = {
        ...session,
        title: session.title.replace(/(?:0\s+(?:5K|SK)|@\s+SK) race pace/g, "@ 5K race pace"),
        ...(missingLongRunDistance ? { distanceKm: 16.09344 } : {}),
        detail: [detail, ...guidance].join("\n\n"),
      };
      return enrichMeeSession(plan.id, enrichHigdonSession(plan.id, enriched));
    }),
    summary: higdon
      ? "Published marathon schedule with running instructions and an easy cycling option on cross-training days."
      : "EXPL.SPACE daily training schedule.",
    sourceNote: `Schedule based on EXPL.SPACE (${file}). ${completion ? `Retained for existing calendars only; not offered as a complete plan. ${completion.blockers.map(blocker => blocker.reason).join(" ")}` : "Workout details and terminology guidance are included in Trainkit."} Distances converted from miles to kilometres.${higdon ? ` Higdon's public instructions are summarized locally; cross-training days select cycling from his permitted options. Flexible source durations and unspecified targets remain flexible. Original guidance: ${higdon}` : ""}${plan.sourceNote.includes("Some source expressions") ? " Some source expressions could not be converted and remain visible as written." : ""}`,
  };
});
