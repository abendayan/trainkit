import type { Sport, WeeklyPoint, Workout } from "../types";

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function weeklySeries(
  workouts: Workout[],
  sport: Sport | "all",
  weeks = 12,
  now = new Date().toISOString(),
): WeeklyPoint[] {
  const end = /^\d{4}-\d{2}-\d{2}$/.test(now)
    ? new Date(`${now}T12:00:00`)
    : new Date(now);
  if (!Number.isFinite(end.getTime())) return [];
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() - ((end.getDay() + 6) % 7));
  const count = Math.max(
    1,
    Math.min(520, Math.floor(Number.isFinite(weeks) ? weeks : 12)),
  );
  const points = Array.from({ length: count }, (_, i) => {
    const day = new Date(end);
    day.setDate(day.getDate() - (count - i - 1) * 7);
    return { week: dateKey(day), minutes: 0, distanceKm: 0, sessions: 0 };
  });
  for (const workout of workouts) {
    if (sport !== "all" && workout.sport !== sport) continue;
    const date = new Date(`${workout.date}T12:00:00`);
    if (!Number.isFinite(date.getTime())) continue;
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const point = points.find((p) => p.week === dateKey(date));
    if (!point) continue;
    point.sessions++;
    point.minutes += workout.durationMin;
    if (workout.distanceKm != null) point.distanceKm += workout.distanceKm;
  }
  return points;
}

/** Latest pair with matching nonempty label and equal recorded distance within the requested sport. */
export function compareBenchmarks(
  workouts: Workout[],
  sport: Sport,
): { previous: Workout; current: Workout } | null {
  const list = workouts
    .filter(
      (w) =>
        w.sport === sport &&
        w.benchmark?.trim() &&
        w.distanceKm &&
        w.distanceKm > 0,
    )
    .slice()
    .sort((a, b) =>
      (b.startDate || b.date).localeCompare(a.startDate || a.date),
    );
  for (let i = 0; i < list.length; i++) {
    const current = list[i];
    const previous = list
      .slice(i + 1)
      .find(
        (w) =>
          w.benchmark!.trim().toLocaleLowerCase() ===
            current.benchmark!.trim().toLocaleLowerCase() &&
          w.distanceKm === current.distanceKm,
      );
    if (previous) return { previous, current };
  }
  return null;
}

export function formatPace(
  durationMin: number,
  distanceKm: number,
  sport: Sport,
): string {
  if (
    !Number.isFinite(durationMin) ||
    !Number.isFinite(distanceKm) ||
    durationMin <= 0 ||
    distanceKm <= 0
  )
    return "—";
  if (sport === "bike")
    return `${((distanceKm * 60) / durationMin).toFixed(1)} km/h`;
  const seconds = Math.round(
    ((durationMin * 60) / distanceKm) * (sport === "swim" ? 0.1 : 1),
  );
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} /${sport === "swim" ? "100m" : "km"}`;
}
