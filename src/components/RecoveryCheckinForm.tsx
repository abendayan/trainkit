import { Fragment, useState } from "react";
import { Check } from "lucide-react";
import type { CheckIn } from "../types";

export default function RecoveryCheckinForm({
  date,
  today,
  existing,
  entries,
  onSave,
}: {
  date: string;
  today: string;
  existing?: CheckIn;
  entries?: CheckIn[];
  onSave: (c: CheckIn) => void;
}) {
  const [entryDate, setEntryDate] = useState(date);
  const current =
    entries?.find((c) => c.date === entryDate) ??
    (existing?.date === entryDate ? existing : undefined);
  return (
    <form
      className="form recovery-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const number = (name: string) => {
          const value = data.get(name);
          return value === null || value === "" ? undefined : Number(value);
        };
        const text = (name: string) =>
          String(data.get(name) ?? "").trim() || undefined;
        onSave({
          date: String(data.get("date")),
          fatigue: Number(data.get("fatigue")),
          stress: Number(data.get("stress")),
          soreness: Number(data.get("soreness")),
          sleepHours: number("sleepHours"),
          sleepQuality: number("sleepQuality"),
          mood: number("mood"),
          motivation: number("motivation"),
          pain: number("pain"),
          painLocation: text("painLocation"),
          illness: data.has("illness")
            ? true
            : current?.illness === undefined
              ? undefined
              : false,
          restingHeartRate: number("restingHeartRate"),
          hrvMs: number("hrvMs"),
          notes: text("notes"),
        });
      }}
    >
      <label>
        Date
        <input
          name="date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
          max={today}
          required
        />
      </label>
      <Fragment key={entryDate}>
        {(
          [
            ["fatigue", "How tired do you feel?"],
            ["stress", "How stressed do you feel?"],
            ["soreness", "How sore do you feel?"],
          ] as const
        ).map(([key, label]) => (
          <fieldset className="checkin-field" key={key}>
            <legend>{label}</legend>
            <div className="rating-scale">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n}>
                  <input
                    type="radio"
                    name={key}
                    value={n}
                    defaultChecked={current?.[key] === n}
                    required
                  />
                  <span>{n}</span>
                </label>
              ))}
            </div>
            <div className="rating-ends">
              <span>1 · Very little</span>
              <span>5 · Very much</span>
            </div>
          </fieldset>
        ))}
        <details className="recovery-details">
          <summary>
            More details <span>optional</span>
          </summary>
          <div className="recovery-extra">
            <div className="form-grid">
              <label>
                Sleep duration (hours)
                <input
                  type="number"
                  name="sleepHours"
                  min="0"
                  max="24"
                  step="0.1"
                  defaultValue={current?.sleepHours}
                  inputMode="decimal"
                />
              </label>
              <label>
                Sleep quality (1 poor – 5 good)
                <input
                  type="number"
                  name="sleepQuality"
                  min="1"
                  max="5"
                  step="1"
                  defaultValue={current?.sleepQuality}
                  inputMode="numeric"
                />
              </label>
              <label>
                Mood (1 low – 5 high)
                <input
                  type="number"
                  name="mood"
                  min="1"
                  max="5"
                  step="1"
                  defaultValue={current?.mood}
                  inputMode="numeric"
                />
              </label>
              <label>
                Motivation (1 low – 5 high)
                <input
                  type="number"
                  name="motivation"
                  min="1"
                  max="5"
                  step="1"
                  defaultValue={current?.motivation}
                  inputMode="numeric"
                />
              </label>
              <label>
                Pain (0 none – 10 worst)
                <input
                  type="number"
                  name="pain"
                  min="0"
                  max="10"
                  step="1"
                  defaultValue={current?.pain}
                  inputMode="numeric"
                />
              </label>
              <label>
                Pain location
                <input
                  name="painLocation"
                  maxLength={200}
                  defaultValue={current?.painLocation}
                />
              </label>
            </div>
            <label className="recovery-checkbox">
              <input
                type="checkbox"
                name="illness"
                defaultChecked={current?.illness}
              />{" "}
              I feel unwell
            </label>
            <p className="tiny muted">
              Pain and illness are recorded as you report them. Add any context
              that feels useful.
            </p>
            <div className="form-grid">
              <label>
                Resting heart rate (bpm)
                <input
                  type="number"
                  name="restingHeartRate"
                  min="1"
                  max="300"
                  step="1"
                  defaultValue={current?.restingHeartRate}
                  inputMode="numeric"
                />
              </label>
              <label>
                Heart rate variability · SDNN (ms)
                <input
                  type="number"
                  name="hrvMs"
                  min="1"
                  max="1000"
                  step="1"
                  defaultValue={current?.hrvMs}
                  inputMode="numeric"
                />
              </label>
            </div>
            <p className="tiny muted">
              Use the SDNN value shown by Apple Health or your device, measured under similar conditions each time. Other HRV measurements, such as RMSSD, cannot be compared here.
            </p>
          </div>
        </details>
        <label>
          Anything else on your mind? <span className="optional">optional</span>
          <textarea
            name="notes"
            rows={3}
            maxLength={2000}
            defaultValue={current?.notes}
          />
        </label>
      </Fragment>
      <p className="tiny muted">
        These are your own observations, not a readiness score.
      </p>
      <div className="form-actions">
        <button className="button primary">
          Save check-in <Check size={16} />
        </button>
      </div>
    </form>
  );
}
