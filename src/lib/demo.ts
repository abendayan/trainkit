import type { AppState, Sport, Workout } from "../types";
import { initialState } from "./storage";
import { plans } from "../data/plans";
import { createEnrollment } from "./planner";
export const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function addDays(day: string, amount: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + amount);
  return dateKey(d);
}
export function monday(day: string) {
  const d = new Date(`${day}T12:00:00`);
  return addDays(day, -((d.getDay() + 6) % 7));
}
export function demoState(): AppState {
  const s = initialState();
  const today = dateKey(new Date());
  const start = monday(today);
  s.profile = {
    name: "Alex",
    weeklyBudgetMin: 240,
    daysAvailable: [1, 2, 3, 4, 5, 6, 0],
  };
  const run = plans.find((p) => p.sport === "run");
  if (run) s.enrollments = [createEnrollment(run.id, start, [1, 3, 5])];
  const workouts: Workout[] = [];
  const sports: Sport[] = ["run", "bike", "swim"];
  for (let w = 0; w < 6; w++)
    for (let j = 0; j < 3; j++) {
      const sport = sports[j];
      const duration =
        sport === "run"
          ? 30 + w * 2
          : sport === "bike"
            ? 45 + w * 4
            : 25 + w * 2;
      workouts.push({
        id: `demo-${w}-${j}`,
        sport,
        date: addDays(start, -42 + w * 7 + j * 2),
        durationMin: duration,
        distanceKm:
          sport === "run"
            ? w % 2 === 1
              ? 5
              : 4 + w * 0.25
            : sport === "bike"
              ? 15 + w * 1.5
              : 0.7 + w * 0.05,
        rpe: 4 + j,
        intent: "easy",
        source: "demo",
        sourceName: "Illustrative demo",
        benchmark:
          sport === "run" && w % 2 === 1 ? "Park loop · 5 km" : undefined,
        notes: "Demo record. Easy effort, familiar route.",
      });
    }
  s.workouts = workouts;
  return s;
}
