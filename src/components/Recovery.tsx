import ConcurrentTrainingPanel from "./ConcurrentTrainingPanel";
import type {ConcurrentEndurance} from "../coaching/concurrentTraining";
import type {ScheduledSession} from "../types";
import type {RecoveryContext} from "../coaching/trainingContext";
import RecoveryContextPanel from "./RecoveryContextPanel";
import { useState } from "react";
import { ArrowRight, CalendarDays, Plus } from "lucide-react";
import type { AppState } from "../types";
import { addDays } from "../lib/demo";
import {
  compareRecovery,
  recoverySeries,
  recoverySources,
} from "../lib/recovery";
import type { RecoveryMetricKey, RecoveryPoint } from "../lib/recovery";
import { SourceLink } from "./Primitives";
import "./recovery.css";

const metrics: { key: RecoveryMetricKey; title: string; unit: string }[] = [
  { key: "sleep", title: "Sleep", unit: "h" },
  { key: "restingHeartRate", title: "Resting heart rate", unit: "bpm" },
  { key: "hrv", title: "Heart rate variability (SDNN)", unit: "ms" },
];
const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const fmt = (value: number) => Number(value.toFixed(1)).toString();

function Trend({
  points,
  start,
  end,
  unit,
}: {
  points: RecoveryPoint[];
  start: string;
  end: string;
  unit: string;
}) {
  if (!points.length)
    return <p className="recovery-empty">No measurements in this period.</p>;
  const times = points.map((p) => Date.parse(`${p.date}T00:00:00Z`));
  const first = Date.parse(`${start}T00:00:00Z`),
    last = Date.parse(`${end}T00:00:00Z`);
  const min = Math.min(...points.map((p) => p.value)),
    max = Math.max(...points.map((p) => p.value));
  const coords = points.map((p, i) => ({
    x: 12 + (276 * (times[i] - first)) / Math.max(last - first, 1),
    y: 78 - (58 * (p.value - min)) / (max - min || 1),
  }));
  return (
    <>
      <svg
        className="recovery-chart"
        viewBox="0 0 300 90"
        role="img"
        aria-label={`Measurements from ${dateLabel(start)} to ${dateLabel(end)}; values listed below`}
      >
        <path d="M12 80 H288" stroke="currentColor" opacity=".2" />
        {coords.map((p, i) =>
          i > 0 && times[i] - times[i - 1] === 86400000 ? (
            <line
              key={`l${i}`}
              x1={coords[i - 1].x}
              y1={coords[i - 1].y}
              x2={p.x}
              y2={p.y}
              stroke="currentColor"
              strokeWidth="2"
            />
          ) : null,
        )}
        {coords.map((p, i) => (
          <circle
            key={points[i].date}
            cx={p.x}
            cy={p.y}
            r="3.5"
            fill="currentColor"
          />
        ))}
      </svg>
      <p className="recovery-scale">
        Chart range: {fmt(min)}–{fmt(max)} {unit}
      </p>
      <div className="recovery-chart-dates">
        <span>{dateLabel(start)}</span>
        <span>{dateLabel(end)}</span>
      </div>
      <details className="recovery-values">
        <summary>
          View {points.length} measurement{points.length === 1 ? "" : "s"}
        </summary>
        <ul>
          {[...points].reverse().map((p) => (
            <li key={p.date}>
              <span>{dateLabel(p.date)}</span>
              <strong>
                {fmt(p.value)} {unit}
              </strong>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
function MetricCard({
  state,
  today,
  metric,
  days,
}: {
  state: AppState;
  today: string;
  metric: (typeof metrics)[number];
  days: number;
}) {
  const sources = recoverySources(state, metric.key);
  const [selected, setSelected] = useState("");
  const source = sources.includes(selected) ? selected : sources[0];
  const series = source ? recoverySeries(state, metric.key, source) : [];
  const comparison = compareRecovery(series, today);
  const start = addDays(today, 1 - days);
  const points = series.filter((p) => p.date >= start && p.date <= today);
  return (
    <section className="panel recovery-metric">
      <div className="recovery-metric-heading">
        <h3>{metric.title}</h3>
        {sources.length > 0 && (
          <label>
            <span className="sr-only">{metric.title} source</span>
            <select
              aria-label={`${metric.title} source`}
              value={source}
              onChange={(e) => setSelected(e.target.value)}
            >
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {comparison.latest ? (
        <>
          <p className="recovery-value">
            {fmt(comparison.latest.value)} <span>{metric.unit}</span>
          </p>
          <p className="recovery-caption">
            Latest · {dateLabel(comparison.latest.date)}

          </p>
          <p className="recovery-comparison">
            {comparison.baseline !== undefined &&
            comparison.difference !== undefined
              ? `${comparison.difference > 0 ? "+" : ""}${fmt(comparison.difference)} ${metric.unit} compared with the median of the previous 28 days (${comparison.baselineDays} ${comparison.baselineDays === 1 ? "day" : "days"})`
              : `A comparison needs at least 7 recorded days in the previous 28 days; ${comparison.baselineDays} ${comparison.baselineDays === 1 ? "day" : "days"} available.`}
          </p>
        </>
      ) : (
        <p className="recovery-caption">No measurements yet.</p>
      )}
      <Trend points={points} start={start} end={today} unit={metric.unit} />
    </section>
  );
}
export default function Recovery({
  state,
  today,
  onCheckIn,
  onDeleteCheckIn,
  onViewPlan,
  onViewData,
  onLogActivity,
  onViewProgress,
  onSaveObservation,
  schedule=[],onOpenStrength,onOpenEndurance,
}: {
  state: AppState;
  today: string;
  onCheckIn: (date?: string) => void;
  onDeleteCheckIn: (date: string) => void;
  onViewPlan: () => void;
  onViewData: () => void;
  onLogActivity: () => void;
  onViewProgress?: () => void;
  onSaveObservation?: (context:RecoveryContext)=>void;
  schedule?:ScheduledSession[];
  onOpenStrength?:(id:string)=>void;
  onOpenEndurance?:(e:ConcurrentEndurance)=>void;
}) {
  const [days, setDays] = useState(28);
  const distinctCheckins = [
    ...new Map(state.checkIns.map((c) => [c.date, c])).values(),
  ];
  const checkins = [...distinctCheckins]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 14);
  const hasMeasurements = metrics.some(metric => recoverySources(state, metric.key).length > 0);
  const todayCheckin = state.checkIns.find((c) => c.date === today);
  return (
    <div className="recovery-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR DAILY PICTURE</p>
          <h1>Recovery</h1>
          <p>Notice patterns in how you feel and what you record.</p>
        </div>

      </div>
      <section className="recovery-intro panel">
        <div>
          <span className="recovery-kicker">
            <CalendarDays size={16} /> DAILY CHECK-IN
          </span>
          <h2>
            {todayCheckin
              ? "Today’s check-in"
              : "How are you feeling today?"}
          </h2>
          <p>
            {todayCheckin
              ? `Fatigue ${todayCheckin.fatigue}/5 · Stress ${todayCheckin.stress}/5 · Soreness ${todayCheckin.soreness}/5`
              : "Record fatigue, stress and soreness in about 30 seconds. Add more detail whenever you like."}
          </p>
        </div>
        <button className="button secondary" onClick={() => onCheckIn(today)}>
          {todayCheckin ? "Edit check-in" : "Check in"} <ArrowRight size={16} />
        </button>
      </section>
      {!hasMeasurements ? <section className="panel recovery-connect">
        <h2>Your recovery measurements</h2>
        <p>Connect Apple Health to see your sleep, resting heart rate and heart rate variability (HRV). You can also add measurements in a check-in.</p>
        <button className="button secondary" onClick={onViewData}>Connect Apple Health <ArrowRight size={16} /></button>
      </section> : <>
      <div className="recovery-section-heading">
        <div>
          <p className="eyebrow">YOUR MEASUREMENTS</p>
          <h2>Trends over time</h2>
          <p>
            Choose a source for each measurement. Gaps in the chart mean no reading was recorded that day.
          </p>
        </div>
        <label className="recovery-range">
          Period{" "}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={14}>14 days</option>
            <option value={28}>28 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </label>
      </div>
      <div className="recovery-metrics">
        {metrics.map((metric) => (
          <MetricCard
            key={metric.key}
            state={state}
            today={today}
            metric={metric}
            days={days}
          />
        ))}
      </div>
      <details className="advanced-section"><summary>How these measurements are compared</summary>
      <p className="recovery-method">
        Heart rate readings are averaged by day for each source. Heart rate variability (HRV) uses SDNN measurements. Sleep totals include naps and count overlapping sleep records once, using the date the sleep ended. Wearables estimate sleep. Compare readings taken under similar conditions. Trainkit compares the latest reading with the median (middle value) of the previous 28 days, once at least 7 days have readings. This comparison is not a medical assessment.
      </p>
      </details>
      </>}
      <RecoveryContextPanel state={state} today={today} onViewProgress={onViewProgress??onLogActivity} onCheckIn={()=>onCheckIn(today)} onSaveObservation={onSaveObservation}/>
      <ConcurrentTrainingPanel state={state} schedule={schedule} today={today} onOpenStrength={onOpenStrength} onOpenEndurance={onOpenEndurance}/>
      <section className="recovery-history">
        <div className="recovery-section-heading">
          <div>
            <p className="eyebrow">YOUR NOTES</p>
            <h2>Check-in history</h2>
            <p>Your most recent 14 check-ins.</p>
          </div>
          <button className="button secondary" onClick={() => onCheckIn()}>
            Add check-in <Plus size={16} />
          </button>
        </div>
        {checkins.length ? (
          <div className="recovery-history-list">
            {checkins.map((c) => (
              <article className="panel recovery-history-item" key={c.date}>
                <div className="recovery-history-top">
                  <h3>{dateLabel(c.date)}</h3>
                  <div>
                    <button onClick={() => onCheckIn(c.date)}>Edit</button>
                    <button onClick={() => onDeleteCheckIn(c.date)}>
                      Delete
                    </button>
                  </div>
                </div>
                <p>
                  Fatigue {c.fatigue}/5 · Stress {c.stress}/5 · Soreness{" "}
                  {c.soreness}/5
                </p>
                <p className="recovery-history-extra">
                  {[
                    c.sleepHours !== undefined &&
                      `Sleep ${fmt(c.sleepHours)} h`,
                    c.sleepQuality !== undefined &&
                      `Sleep quality ${c.sleepQuality}/5`,
                    c.mood !== undefined && `Mood ${c.mood}/5`,
                    c.motivation !== undefined &&
                      `Motivation ${c.motivation}/5`,
                    c.pain !== undefined &&
                      `Pain ${c.pain}/10${c.painLocation ? ` (${c.painLocation})` : ""}`,
                    c.pain === undefined &&
                      c.painLocation &&
                      `Pain location: ${c.painLocation}`,
                    c.illness && "Feeling unwell",
                    c.restingHeartRate !== undefined &&
                      `Resting HR ${fmt(c.restingHeartRate)} bpm`,
                    c.hrvMs !== undefined && `HRV SDNN ${fmt(c.hrvMs)} ms`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {c.notes && <p className="recovery-note">{c.notes}</p>}
              </article>
            ))}
          </div>
        ) : (
          <div className="panel recovery-empty">
            No check-ins yet. Your observations will appear here.
          </div>
        )}
      </section>
      <div className="recovery-links">
        <button className="button secondary" onClick={onViewPlan}>
          View plan <ArrowRight size={16} />
        </button>
        <button className="button secondary" onClick={onViewData}>
          View data <ArrowRight size={16} />
        </button>
      </div>
      <details className="recovery-evidence">
        <summary>About these observations and sources</summary>
        <p>
          Sleep, heart rate and how you feel can provide context over time.
          Measurements are descriptive and do not determine readiness.
        </p>
        <SourceLink href="https://bjsm.bmj.com/content/55/7/356">
          Athlete sleep consensus
        </SourceLink>
        <SourceLink href="https://doi.org/10.1136/BJSPORTS-2016-096572">
          IOC · Training load consensus
        </SourceLink>
        <SourceLink href="https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/heartratevariabilitysdnn">
          Apple Health · HRV SDNN
        </SourceLink>
      </details>
    </div>
  );
}
