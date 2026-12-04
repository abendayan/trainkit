import type { PlanTemplate } from "../types";

/** Original summaries of Higdon's public instructions, checked 2026-12-04.
 * Schedule distances/counts/days remain those of the bundled EXPL snapshot.
 * Novice pages establish easy running, optional walking and cross-training;
 * intermediate pages establish the 30–60-minute cross-training range;
 * advanced pages establish hills, 800 m recoveries and progressive tempos.
 */
const sources: Record<string, string> = Object.fromEntries(
  ["novice_1", "novice_2", "intermediate_1", "intermediate_2", "advanced_1", "advanced_2"].map(level => [
    `expl-marathon_higdon_${level}`,
    `https://www.halhigdon.com/training-programs/marathon-training/${level.replaceAll("_", "-")}-marathon/`,
  ]),
);

export function higdonSourceUrl(planId: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(sources, planId) ? sources[planId] : undefined;
}

const easy = "Run the scheduled distance at a comfortable, conversational effort. Walking breaks are allowed, including at water stops.";
const long = "Long run: cover the scheduled distance at conversational effort. If you know your marathon pace, aim about 30–90 seconds per mile slower (about 19–56 seconds per kilometre), or slower as needed. Walking breaks are allowed, including at water stops.";

/** Expand every workout category in the six bundled Higdon marathon plans.
 * Flexible source prescriptions stay flexible: no fabricated total distance,
 * warm-up duration, cross-training midpoint or exact 400 m pace is added.
 */
export function enrichHigdonSession(planId: string, session: PlanTemplate): PlanTemplate {
  if (!higdonSourceUrl(planId)) return session;
  const instruction = session.detail.split("\n")[0].trim();
  const add = (title: string, guidance: string, extra: Partial<PlanTemplate> = {}): PlanTemplate => ({
    ...session,
    title,
    detail: `${session.detail}\n\n${guidance}`,
    ...extra,
  });

  if (instruction === "Cross") {
    const timing = planId.endsWith("novice_2")
      ? "Continue for 60 minutes."
      : planId.includes("intermediate")
        ? "Choose a duration of 30–60 minutes."
        : "Choose a comfortable duration; this source schedule gives no fixed time.";
    return add("Cross-training · cycling option", `Cycle easily as aerobic recovery from the long run. ${timing} This built-in variant selects cycling, one of Higdon’s permitted options; the source also allows swimming or walking, including combinations. Keep it easy; avoid sports with sudden stops or sideways movements.`, {
      sport: "bike",
      ...(planId.endsWith("novice_2") ? { durationMin: 60 } : {}),
    });
  }

  const tempo = /^(\d+) tempo$/.exec(instruction);
  if (tempo) {
    const minutes = Number(tempo[1]);
    const example = minutes <= 40
      ? " For a 30–40-minute session, start with 10–15 minutes easy, gradually accelerate through the middle, then finish with 5–10 minutes easy; fit these phases inside the stated total."
      : " Begin and finish easily, fitting the gradual buildup inside the stated total.";
    return add(`${minutes} min progressive tempo`, `Run for ${minutes} minutes TOTAL, including the easy beginning and ending. Build gradually toward current 10K race effort (approximately one-hour race effort), reaching it around two-thirds of the way through. Spend only 3–6 minutes near that peak effort.${example}`, { durationMin: minutes });
  }

  const hill = /^(\d+) x hill$/.exec(instruction);
  if (hill) return add(`${hill[1]} hill repetitions`, `Complete ${hill[1]} uphill repetitions on a hill roughly a quarter-mile (about 400 m) long; the exact distance and gradient are flexible. Run uphill hard, like a hard 400 m repetition; jog back downhill to recover between efforts. The schedule gives no fixed warm-up or cool-down distance.`);

  const interval = /^(\d+) x (800|400)$/.exec(instruction);
  if (interval) {
    const [, count, metres] = interval;
    if (metres === "800") return add(`${count} × 800 m intervals`, `Run ${count} repetitions of 800 m faster than marathon pace. Between repetitions, jog and/or walk 400 m. Optional Yasso target: a realistic marathon time of H:MM translates to M:SS for each 800 m (for example, 3:30 marathon → 3 min 30 sec per 800 m); this is not a marathon-time prediction. Warm-up and cool-down distances are not specified.`);
    // The marathon page specifies this taper workout's count/distance only.
    // Higdon's general interval definition supplies fast reps and walk/jog
    // recovery, not a transferable numerical target from another race plan:
    // https://www.halhigdon.com/training-programs/half-marathon-training/intermediate-2-half-marathon/
    return add(`${count} × 400 m intervals`, `Complete ${count} fast repetitions of 400 m, with walking or jogging recovery between efforts. Choose a controlled effort and enough recovery to repeat comfortably. The marathon source sets no exact pace, recovery length, or warm-up/cool-down distance for this taper workout.`);
  }

  if (/Half Marathon$/i.test(instruction)) return add("Half-marathon race", "Scheduled half-marathon event. Use your current fitness to guide your race effort; the schedule does not set a finishing-time target.");
  if (instruction === "Marathon") return add("Marathon race", "Goal marathon. Run at your planned sustainable marathon effort; walking at water stops is allowed.");
  if (/^\d+(?:\.\d+)? km pace$/.test(instruction)) return add(session.title.replace(/pace$/, "at marathon pace"), "Run the scheduled distance at the pace you intend to sustain in your goal marathon; ‘pace’ refers to marathon pace, not your 5K or 10K pace.");
  if (/^\d+(?:\.\d+)? km(?: run)?$/.test(instruction)) {
    // Runs explicitly marked "run" remain easy, including taper workouts.
    const isLong = !instruction.endsWith(" run") && session.dayOffset === (planId.includes("novice") ? 5 : 6);
    return add(`${session.title}${isLong ? " long run" : " — easy"}`, isLong ? long : easy);
  }
  return session;
}
