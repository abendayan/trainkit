import { useMemo, useState } from "react";
import type { Sport, Workout } from "../types";
import { formatPace } from "../lib/analytics";

const prettyDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
  });
const pointValue = (w: Workout) =>
  w.sport === "bike"
    ? (w.distanceKm! * 60) / w.durationMin
    : (w.durationMin / w.distanceKm!) * (w.sport === "swim" ? 0.1 : 1);
const paceTick = (n: number) => {
  const seconds = Math.round(n * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** Recorded observations, with optional explicitly matched benchmark grouping. */
export default function ActivityTrend({
  workouts,
  sport,
}: {
  workouts: Workout[];
  sport: Sport | "all";
}) {
  const [range, setRange] = useState("180");
  const [benchmark, setBenchmark] = useState("");
  const available = useMemo(
    () =>
      workouts.filter(
        (w) => w.sport === sport && w.distanceKm != null && w.distanceKm > 0,
      ),
    [workouts, sport],
  );
  const labels = useMemo(
    () =>
      [
        ...new Set(
          available
            .map((w) => w.benchmark?.trim())
            .filter((b): b is string => !!b),
        ),
      ].sort(),
    [available],
  );
  const activeBenchmark = labels.includes(benchmark) ? benchmark : "";
  const selected = useMemo(() => {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - Number(range || 0));
    return available
      .filter(
        (w) =>
          (!range || new Date(`${w.date}T12:00:00`) >= cutoff) &&
          (!activeBenchmark || w.benchmark?.trim() === activeBenchmark),
      )
      .sort((a, b) =>
        (a.startDate || a.date).localeCompare(b.startDate || b.date),
      );
  }, [available, range, activeBenchmark]);
  const stride = Math.max(1, Math.ceil(selected.length / 300));
  const plotted = selected.filter(
    (_, i) => i % stride === 0 || i === selected.length - 1,
  );
  const values = plotted.map(pointValue);
  const low = Math.min(...values),
    high = Math.max(...values);
  const padding = Number.isFinite(high - low)
    ? Math.max((high - low) * 0.15, high * 0.04, 0.1)
    : 1;
  const min = Math.max(0, low - padding),
    max = high + padding;
  const times = plotted.map((w) => new Date(`${w.date}T12:00:00`).getTime());
  const start = times[0],
    end = times.at(-1) ?? start;
  const xy = (w: Workout, index: number) => ({
    x:
      end === start ? 200 : 48 + ((times[index] - start) / (end - start)) * 298,
    y: 172 - ((pointValue(w) - min) / (max - min)) * 140,
  });
  const unit =
    sport === "bike" ? "km/h" : sport === "swim" ? "min/100 m" : "min/km";
  if (sport === "all") return null;

  return (
    <section className="panel performance-panel">
      <div className="section-heading">
        <div>
          <h2>
            Your recorded {sport === "bike" ? "speed" : "pace"}, over time
          </h2>
          <p>
            {sport === "bike" ? "Higher means faster." : "Lower means faster."}{" "}
            Compare the context as well as the numbers.
          </p>
        </div>
      </div>
      <div className="trend-controls">
        <label>
          History
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="56">Last 8 weeks</option>
            <option value="180">Last 6 months</option>
            <option value="365">Last year</option>
            <option value="">All recorded history</option>
          </select>
        </label>
        <label>
          Comparable effort
          <select
            value={activeBenchmark}
            onChange={(e) => setBenchmark(e.target.value)}
          >
            <option value="">
              All recorded{" "}
              {sport === "run" ? "runs" : sport === "bike" ? "rides" : "swims"}
            </option>
            {labels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {plotted.length ? (
        <>
          <svg
            className="performance-chart"
            viewBox="0 0 360 220"
            role="img"
            aria-label={`${plotted.length} recorded observations in ${unit}, from ${prettyDay(plotted[0].date)} to ${prettyDay(plotted.at(-1)!.date)}. Exact results in the table below.`}
          >
            <text x="4" y="15" fill="#53675c" fontSize="12">
              {unit}
            </text>
            {[0, 1, 2, 3].map((i) => {
              const v = min + ((max - min) * i) / 3,
                y = 172 - (i / 3) * 140;
              return (
                <g key={i}>
                  <line x1="48" x2="346" y1={y} y2={y} stroke="#e1e6dd" />
                  <text
                    x="39"
                    y={y + 4}
                    textAnchor="end"
                    fill="#53675c"
                    fontSize="12"
                  >
                    {sport === "bike" ? v.toFixed(1) : paceTick(v)}
                  </text>
                </g>
              );
            })}
            {activeBenchmark &&
            new Set(plotted.map((w) => w.distanceKm)).size === 1 ? (
              <polyline
                points={plotted
                  .map((w, i) => {
                    const p = xy(w, i);
                    return `${p.x},${p.y}`;
                  })
                  .join(" ")}
                fill="none"
                stroke="#5a8b69"
                strokeWidth="1.5"
              />
            ) : null}
            {plotted.map((w, i) => {
              const p = xy(w, i);
              return (
                <circle
                  key={w.id}
                  cx={p.x}
                  cy={p.y}
                  r="3.5"
                  fill="#153d37"
                  stroke="#f7f8f5"
                >
                  <title>
                    {w.date}:{" "}
                    {formatPace(w.durationMin, w.distanceKm!, w.sport)} ·{" "}
                    {w.distanceKm!.toFixed(2)} km · {w.sourceName}
                  </title>
                </circle>
              );
            })}
            <text x="48" y="200" fill="#53675c" fontSize="12">
              {prettyDay(plotted[0].date)}
            </text>
            {end !== start ? (
              <text
                x="346"
                y="200"
                textAnchor="end"
                fill="#53675c"
                fontSize="12"
              >
                {prettyDay(plotted.at(-1)!.date)}
              </text>
            ) : null}
          </svg>
          <p className="trend-context">
            Duration and distance come from each recorded workout. Route,
            effort, stops, pool conditions and devices can differ. Use a
            repeated benchmark label for comparable efforts; faster recorded
            pace alone does not establish improved fitness.
          </p>
          {stride > 1 ? (
            <p className="tiny muted">
              Showing {plotted.length} sampled observations from{" "}
              {selected.length} records. Your backup includes every record.
            </p>
          ) : null}
          <details className="trend-table">
            <summary>View recorded results ({selected.length})</summary>
            <div>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>{sport === "bike" ? "Speed" : "Pace"}</th>
                    <th>Distance</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.slice(-100).map((w) => (
                    <tr key={w.id}>
                      <td>{w.date}</td>
                      <td>
                        {formatPace(w.durationMin, w.distanceKm!, w.sport)}
                      </td>
                      <td>
                        {w.sport === "swim"
                          ? `${Math.round(w.distanceKm! * 1000)} m`
                          : `${w.distanceKm!.toFixed(1)} km`}
                      </td>
                      <td>{w.sourceName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selected.length > 100 ? (
              <p className="tiny muted">
                Showing the most recent 100 records in this table.
              </p>
            ) : null}
          </details>
        </>
      ) : (
        <p className="muted">
          No distance-and-duration records in this selection yet. Import your
          history or log a session; missing measurements stay missing.
        </p>
      )}
    </section>
  );
}
