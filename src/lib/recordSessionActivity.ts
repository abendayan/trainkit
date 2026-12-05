import type { AppState, ScheduledSession, Workout } from "../types";
import { emptyInsights, matchWorkout } from "../features/insights/model";
import { mergeWorkouts } from "./storage";

/** Save one actual record and its explicit match without completing a partial workout or a skill. */
export function recordSessionActivity(state: AppState, session: ScheduledSession, workout: Workout, outcome: "full" | "partial"): AppState {
  const insights = state.insights ?? emptyInsights();
  const alreadyMatched = insights.matches.some(match => match.sessionId === session.id);
  const skill = session.progression === "skills";
  return {
    ...state,
    workouts: mergeWorkouts(state.workouts, [workout]),
    insights: alreadyMatched ? insights : matchWorkout(insights, session, workout, session.sport === workout.sport ? outcome : "substitution"),
    overrides: !skill && !alreadyMatched && outcome === "full" && session.sport === workout.sport
      ? { ...state.overrides, [session.id]: { ...state.overrides[session.id], status: "done" } }
      : state.overrides,
  };
}
