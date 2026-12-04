import type { PlanTemplate } from "../types";

/**
 * Explanations of John J. Davis's Marathon Excellence terminology, checked
 * against his own publications on 4 December 2026. These explain the bundled
 * transcription; they do not reconstruct the book's missing workout recipes.
 */
export const meeSources = {
  schedule: "https://www.expl.space/plan",
  plans: "https://marathonexcellence.com/plans",
  pace: "https://apps.runningwritings.com/pace-percent/",
  progression: "https://runningwritings.com/2024/10/percentage-based-10k-training.html",
  strides: "https://runningwritings.com/2022/10/advanced-strides.html",
  recovery: "https://runningwritings.com/2024/05/getting-interval-workout-recovery-right.html",
  sample: "https://marathonexcellence.com/training-plans/Marathon-Excellence-Training-Plan-Week-Details-Example.pdf",
  corrections: "https://marathonexcellence.com/corrections",
} as const;

const meeId = /^(?:expl-)?expl_mee_(breeze|wind|gale|tornado|hurricane)_(12|18)$/;

/** Canova/Davis percent-of-pace convention, not percent of running speed.
 * For example, 90% of 300 seconds/km is 330 seconds/km, not 333.33.
 */
export function meePaceAtPercent(referenceSeconds: number, percent: number): number {
  if (!Number.isFinite(referenceSeconds) || referenceSeconds <= 0 ||
      !Number.isFinite(percent) || percent <= 0 || percent >= 200) {
    throw new RangeError("Use a positive reference pace and a percentage between 0 and 200.");
  }
  return referenceSeconds * (2 - percent / 100);
}

export interface MeeCompletionBlocker {
  code: "missing-preparation" | "unexplained-marker" | "missing-alternatives" | "inconsistent-pickups" | "missing-recovery";
  reason: string;
  sourceUrl: string;
  supportingSourceUrls?: string[];
  /** IDs refer to the unchanged EXPL calendar templates. */
  templateIds?: string[];
}

/** Absence of a public recipe is explicit: none of these ten transcriptions
 * currently qualifies as a complete, self-contained plan. A non-MEE ID has no
 * MEE completion assessment.
 */
export function getMeeCompletion(planId: string): { complete: false; blockers: MeeCompletionBlocker[] } | undefined {
  const match = meeId.exec(planId);
  if (!match) return;
  const [, family, weeks] = match;
  const blockers: MeeCompletionBlocker[] = [{
    code: "missing-preparation",
    reason: "The daily transcription omits workout-specific preparation and cool-down instructions. The author's sample includes separate warm-ups, strides and cool-downs; his corrections also identify workouts with a cool-down and others explicitly without one. The missing recipes cannot be inferred from the distance field.",
    sourceUrl: meeSources.sample,
    supportingSourceUrls: [meeSources.corrections, meeSources.plans],
  }];
  if (["gale", "tornado", "hurricane"].includes(family)) {
    blockers.push({
      code: "unexplained-marker",
      reason: "Some individual AM or PM runs carry an asterisk, but the bundled source supplies no legend. Its meaning and the conditions for including those runs have not been verified.",
      sourceUrl: meeSources.schedule,
    });
  }
  if (["tornado", "hurricane"].includes(family)) {
    blockers.push({
      code: "missing-alternatives",
      reason: "The author describes optional double-threshold sessions with a single-session alternative. The transcription does not include those alternatives or the full instructions for selecting and preparing these advanced sessions.",
      sourceUrl: "https://marathonexcellence.com/#faq",
    });
  }
  if (family === "gale") {
    blockers.push({
      code: "inconsistent-pickups",
      reason: "One run specifies 32 minutes of repeating 30 seconds fast and 2.5 minutes easy. Each cycle lasts 3 minutes, so the source does not say how to finish the partial cycle. The same day also has a numeric distance that differs from its written AM/PM distances.",
      sourceUrl: `https://www.expl.space/resources/expl_mee_gale_${weeks}.json`,
      templateIds: [weeks === "12" ? "day-44" : "day-43"],
    });
  }
  if (family === "hurricane" && weeks === "12") {
    blockers.push({
      code: "missing-recovery",
      reason: "The special block lists PM 500 m repetitions and a following 3–4 km effort without specifying the repetition recovery or the transition rest. The 18-week transcription contains such recovery instructions, but they cannot be assumed for this different session.",
      sourceUrl: "https://www.expl.space/resources/expl_mee_hurricane_12.json",
      templateIds: ["day-38"],
    });
  }
  return { complete: false, blockers };
}

/** Original explanations, intentionally avoiding made-up pace bands, time
 * estimates, recovery durations or interpretations of the unexplained stars.
 */
export function getMeeGuidance(planId: string, detail: string): string[] {
  if (!meeId.test(planId)) return [];
  const notes: string[] = [];
  if (/\b5k\b/i.test(detail)) {
    notes.push("5K means your current estimated 5 km race fitness, rather than an old personal best or an aspirational race time. A target marked ~ is approximate; ‘5K effort’ asks for the corresponding effort.");
  }
  if (/\bMP\b/.test(detail)) {
    notes.push("MP means marathon pace based on your current marathon fitness estimate. Review that estimate as training develops; an unsupported goal time is not a suitable reference.");
  }
  if (/%/.test(detail)) {
    notes.push("Davis uses percentages of pace: target seconds per km = reference seconds per km × (2 − percentage ÷ 100). At a reference 5:00/km, 90% is 5:30/km, 100% is 5:00/km and 110% is 4:30/km. Higher percentages mean faster running. Use the same formula for 5K and MP targets; do not divide pace by the percentage.");
  }
  if (/\beasy\b/i.test(detail)) {
    notes.push("Easy means relaxed running with comfortable breathing. Very easy is gentler recovery running; allow it to be slower after demanding sessions.");
  }
  if (/\bmoderate\b|\bstrong\b/i.test(detail)) {
    notes.push("Moderate is a purposeful effort above easy running; strong is a further increase while staying controlled. ‘Progressing to’ asks you to increase effort gradually toward the named finish. These words do not supply an exact pace target.");
  }
  if (/Kenyan-style/i.test(detail)) {
    notes.push("Kenyan-style progression: begin much slower than your usual easy pace, then build gradually by feel toward strong aerobic running. The later part can approach half-marathon effort. Keep the transition smooth; the source gives no fixed split schedule.");
  }
  if (/fast finish/i.test(detail)) {
    notes.push("Fast finish means a further increase near the end of the progression. Where marked optional, that extra finish is a choice. The transcription gives no separate finishing distance or exact pace, so neither is added here.");
  }
  if (/\bprog\./i.test(detail)) {
    notes.push("‘Prog.’ abbreviates progressive running: gradually increase effort during that segment. The abbreviated special-block entry does not give its starting pace or progression steps.");
  }
  if (/strides/i.test(detail)) {
    notes.push("Strides are short, fast, relaxed repetitions. Run each for the stated seconds with smooth form, then walk or jog between repetitions until ready to run smoothly again. Avoid straining or treating them as an all-out sprint workout.");
  }
  if (/rolling hills|through hills/i.test(detail)) {
    notes.push("Rolling hills means a route with repeated climbs and descents. Follow the stated effort through changes in gradient rather than forcing flat-ground splits.");
  }
  if (/\bAM\b.*\bPM\b/i.test(detail)) {
    notes.push("AM and PM are two separate runs on the same day: morning first, later run second. Each side of the slash has its own instructions; the day is kept as one calendar entry.");
  }
  if (/Special block|4-1, 3-1, 2-1, 1-1/i.test(detail)) {
    notes.push("A special block combines demanding morning and afternoon workouts on one day, followed by generous recovery in the following days. ‘4-1, 3-1, 2-1, 1-1 km’ lists four pairs: 4 km then 1 km, 3 km then 1 km, 2 km then 1 km, and 1 km then 1 km. Follow the stated paces and recoveries; the abbreviation does not supply missing preparation or recovery instructions.");
  }
  if (/(?<!\*)\*(?!\w|\*)/.test(detail.replace(/\*or\*/g, "or"))) {
    notes.push("Source marker: the asterisk is retained beside the affected run. EXPL does not include its legend, so this app does not interpret it as optional or remove that run.");
  }
  if (/\bsets?\b|×|\d(?:[-–]\d){2,}\s*(?:km|min)\b/i.test(detail)) {
    notes.push("Read each repetition or parenthesized group in its written order, including its stated recovery. Repeat the whole group the specified number of times. ‘Between sets’ is the longer recovery between groups; walking, jogging and running recoveries are different instructions.");
  }
  if (/[\d.]\s*(?:km|m) at [\d–-]+% (?:5k|MP), [\d.]\s*(?:km|m) at [\d–-]+% (?:5k|MP)/i.test(detail)) {
    notes.push("Alternating paces: keep running through the slower section at its stated target. That section is a float recovery within the set; do not insert an additional rest that the workout does not prescribe.");
  }
  if (/\d(?:[-–]\d){2,}\s*km/.test(detail)) {
    notes.push("A sequence such as 5-4-3-2-1 km lists successive repetition distances, not a distance range. Take only the recovery specified between them. If separate paces are listed in the same order, match each pace to its repetition.");
  }
  if (/\bmin of\b/i.test(detail)) {
    notes.push("The timed pickup block sits inside the written run distance. Alternate the fast and easier portions for the stated block; run the portions before and after it at the day's stated easy effort. The pickup minutes are not an additional run.");
  }
  if (/\b(?:Rest|Off) or\b/i.test(detail)) {
    notes.push("Choose either the rest day or the listed run. Both are source options for this calendar day.");
  }
  if (/\*or\*/.test(detail)) notes.push("‘Or’ separates two alternative workouts. Choose one; do not combine them.");
  if (/(?<![\d–-])\d+(?:\.\d+)?[-–]\d+(?:\.\d+)?\s*(?:km|mi)|\d+[-–]\d+\s*×/.test(detail)) {
    notes.push("Preserve the written distance or repetition range; the low and high options are not a request to average the endpoints.");
  }
  notes.push("Distance note: EXPL supplies one numeric distance per day alongside the written workout. It is not a verified full-session total: ranges, optional runs, recoveries and preparation can differ from that number. Follow the written quantities; do not add running just to reach the distance card.");
  return notes;
}

/** Preserve identity, placement, quantities and the original prescription. */
export function enrichMeeSession(planId: string, session: PlanTemplate): PlanTemplate {
  if (!meeId.test(planId)) return session;
  const notes = getMeeGuidance(planId, session.detail);
  if (planId === "expl-expl_mee_wind_18" && ["day-80", "day-83"].includes(session.id)) {
    notes.push(session.id === "day-80"
      ? "Author's public sample for this session: precede the main set with 1.5 mi (2.41 km) of progressive warm-up and 4 strides, then finish with 1.5 mi (2.41 km) easy cool-down. These are separate from the 4 × 2 km main set."
      : "Author's public sample for this session: precede the main set with 1 mi (1.61 km) of progressive warm-up and 4 strides, then finish with 1 mi (1.61 km) easy cool-down. The 8 × (2 km + 1 km) main set itself covers 24 km.");
  }
  const completion = getMeeCompletion(planId)!;
  const issues = completion.blockers.filter(blocker => blocker.templateIds?.includes(session.id));
  notes.push(...issues.map(issue => `Source limitation: ${issue.reason}`));
  return { ...session, detail: [session.detail, ...notes].join("\n\n") };
}
