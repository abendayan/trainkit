import type { AppState, PlanDefinition, Sport } from "../../types";
import { dateKey } from "../../lib/demo";
import { SourceLink, sportNames } from "../../components/Primitives";
import { addCivilDays, planningFor, sports } from "./model";
import "./planning.css";
const fmt = (n: number) => Number(n.toFixed(1));
export function planFitFacts(
  state: AppState,
  plan: PlanDefinition,
  today = dateKey(new Date()),
) {
  const start = addCivilDays(today, -27);
  return sports
    .filter(
      (s) =>
        plan.sessions.some((t) => (t.sport ?? plan.sport) === s) ||
        (!plan.sessions.length && plan.sport === s),
    )
    .map((sport) => {
      const recent = state.workouts.filter(
        (w) => w.sport === sport && w.date >= start && w.date <= today,
      );
      const sessions = plan.sessions.filter(
        (t) => (t.sport ?? plan.sport) === sport,
      );
      const weeks = Array.from({ length: plan.weeks }, (_, i) => {
        const group = sessions.filter((s) => s.week === i + 1);
        return {
          week: i + 1,
          knownMinutes: group.reduce((n, s) => n + (s.durationMin ?? 0), 0),
          distanceKm: group.reduce((n, s) => n + (s.distanceKm ?? 0), 0),
          unknownMinutes: group.filter((s) => s.durationMin === undefined)
            .length,
          unknownDistance: group.filter((s) => s.distanceKm === undefined)
            .length,
          sessions: group.length,
        };
      });
      return {
        sport,
        recentMinutes: recent.reduce((n, w) => n + w.durationMin, 0),
        recentDistanceKm: recent.reduce((n, w) => n + (w.distanceKm ?? 0), 0),
        recentUnknownDistance: recent.filter((w) => w.distanceKm === undefined)
          .length,
        recentSessions: recent.length,
        first: weeks[0],
        peak: weeks.reduce(
          (best, w) => (w.knownMinutes > best.knownMinutes ? w : best),
          weeks[0],
        ),
        peakDistance: Math.max(0, ...weeks.map((w) => w.distanceKm)),
      };
    });
}
const equipment: Record<Sport, string> = {
  run: "Suitable running shoes and a safe route.",
  bike: "A suitable bicycle or indoor trainer; helmet for outdoor riding and a safe route.",
  swim: "Reliable pool / suitable water access and appropriate swim skills; check any instructor or supervision requirements.",
};
export default function PlanFit({
  state,
  plan,
}: {
  state: AppState;
  plan: PlanDefinition;
}) {
  const facts = planFitFacts(state, plan),
    p = planningFor(state),
    weeklyAvailable = p.days.reduce((n, d) => n + d.minutes, 0),
    firstKnown = plan.sessions
      .filter((s) => s.week === 1)
      .reduce(
        (n, s) =>
          n +
          (s.durationMin ?? 0) +
          p.overhead[s.sport ?? plan.sport].setup +
          p.overhead[s.sport ?? plan.sport].travel,
        0,
      );
  return (
    <section className="planning-fit">
      <h3>How this plan fits your recent training</h3>
      <p>
        <strong>Before you start:</strong> {plan.prerequisite}
      </p>
      <p>
        <strong>Your recent training:</strong> weekly averages use your recorded workouts from the last 28 days, divided by four. Missing activities or durations make the totals incomplete. Use this to compare your schedule with the plan, rather than to judge fitness or readiness.
      </p>
      <div className="planning-fit-grid">
        {facts.map((f) => (
          <article key={f.sport}>
            <h4>{sportNames[f.sport]}</h4>
            <p>
              Recent average:{" "}
              <strong>{fmt(f.recentMinutes / 4)} min/week</strong>,{" "}
              {fmt(f.recentDistanceKm / 4)} recorded km/week ·{" "}
              {f.recentSessions} workouts in 28 days
              {f.recentUnknownDistance
                ? ` (${f.recentUnknownDistance} without distance)`
                : ""}
              .
            </p>
            {plan.sessions.length ? (
              <>
                <p>
                  First week:{" "}
                  <strong>{fmt(f.first.knownMinutes)} min</strong>
                  {f.first.unknownMinutes
                    ? ` + ${f.first.unknownMinutes} ${f.first.unknownMinutes === 1 ? "workout" : "workouts"} without a duration`
                    : ""}
                  ; {fmt(f.first.distanceKm)} recorded km
                  {f.first.unknownDistance
                    ? " (other distances unspecified)"
                    : ""}
                  .
                </p>
                <p>
                  Longest week by stated time:{" "}
                  <strong>
                    week {f.peak.week} · {fmt(f.peak.knownMinutes)} min
                  </strong>
                  {f.peak.unknownMinutes
                    ? ` + ${f.peak.unknownMinutes} ${f.peak.unknownMinutes === 1 ? "workout" : "workouts"} without a duration`
                    : ""}
                  . Longest week by stated distance: {fmt(f.peakDistance)} km.
                  Only stated durations and distances are compared. Weeks with missing values may be longer.
                </p>
              </>
            ) : (
              <p>
                Legacy reference only: complete workout instructions are not
                available in this saved calendar. Choose a complete plan from
                the Plan library.
              </p>
            )}
            <p>
              <strong>Equipment and access:</strong>{" "}
              {equipment[f.sport]}
            </p>
          </article>
        ))}
      </div>
      <p>
        Saved availability: {weeklyAvailable} min/week. First-week stated time
        including your setup and travel: {fmt(firstKnown)} min
        {plan.sessions.some((s) => s.week === 1 && s.durationMin === undefined)
          ? ", plus unspecified workout time"
          : ""}
        . Daily timing and other enrolled plans need the combined review in Fit
        my week.
      </p>
      <p>
        <strong>About this comparison:</strong> workouts and starting requirements come from the plan’s publisher. Trainkit calculates the totals and compares them with your records and availability. Missing values are left blank. Read the starting requirements when deciding whether a plan suits you.
      </p>
      <details>
        <summary>Original plan source</summary>
        <SourceLink href={plan.sourceUrl} />
      </details>
    </section>
  );
}
