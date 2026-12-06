import FuelingPanel from "./FuelingPanel";
import StrengthTrainingPanel from "./StrengthTrainingPanel";
import {strengthRecordedSummary} from "../../coaching/strengthTraining";
import { useState } from "react";
import type { FormEvent } from "react";
import type { AppState, ScheduledSession, Sport } from "../../types";
import { dateKey, addDays } from "../../lib/demo";
import { getWeekStart } from "../../lib/week";
import { civilDay } from "../../lib/planner";
import { SourceLink, sportNames } from "../../components/Primitives";
import {
  emptyAthlete,
  equipmentDistance,
  raceChecklist,
  weeklyReview,
  validateAthlete,
} from "./model";
import type {
  AthleteState,
  RaceEvent,
  Equipment,
  FuelEntry,
  ContextEntry,
  StrengthBooking,
} from "./model";
import StrengthGuide from "./strength";
import "./style.css";

const uid = () => crypto.randomUUID();
const read = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const numeric = (f: FormData, key: string) =>
  read(f, key) === "" ? undefined : Number(read(f, key));
const today = () => dateKey(new Date());
const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return new FormData(e.currentTarget);
};
const field = (label: string, name: string, value = "", required = false) => (
  <label>
    {label}
    <input
      name={name}
      defaultValue={value}
      maxLength={300}
      required={required}
    />
  </label>
);
function NumberField({
  label,
  name,
  value,
  min = 0,
  max = 100000,
  step = "any",
}: {
  label: string;
  name: string;
  value?: number;
  min?: number;
  max?: number;
  step?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        name={name}
        min={min}
        max={max}
        step={step}
        defaultValue={value ?? ""}
      />
    </label>
  );
}
function AthleteTabs({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div
      className="athlete-tabs"
      role="group"
      aria-label="Athlete toolkit sections"
    >
      {[
        ["races", "Races & ultras"],
        ["strength", "Strength & technique"],
        ["fuel", "Fueling"],
        ["gear", "Equipment"],
        ["context", "Personal context"],
        ["review", "Weekly review"],
      ].map(([v, label]) => (
        <button
          key={v}
          className={`button ${value === v ? "primary" : "secondary"}`}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function AthleteHub({
  state,
  schedule,
  onChange,
  initialTab = "home",
  onTabChange,
  onBeforeNavigate,
  onAthleteChange,
  sessionId,
}: {
  state: AppState;
  schedule: ScheduledSession[];
  onChange: (next: AppState) => void;
  initialTab?: string;
  onTabChange?: (tab: string) => void;
  onBeforeNavigate?: () => boolean;
  onAthleteChange?: (expected:AthleteState|undefined,next:AthleteState)=>void;
  sessionId?: string;
}) {
  const [tab, setTab] = useState(initialTab);
  const [message, setMessage] = useState("");
  const chooseTab = (next: string) => { if (onBeforeNavigate && !onBeforeNavigate()) return; setTab(next); onTabChange?.(next); setMessage(""); };
  const athlete = state.athlete ?? emptyAthlete();
  const save = (next: AthleteState) => {
    if (!validateAthlete(next)) {
      setMessage(
        "Check the form: dates must be between 1900 and 2200 and measurements within the displayed limits.",
      );
      return false;
    }
    if(onAthleteChange)onAthleteChange(state.athlete,next);else onChange({ ...state, athlete: next });
    setMessage("Saved on this device.");
    return true;
  };
  return (
    <section className="athlete-hub panel">
      {tab === "home" ? <>
        <h1>Training tools</h1>
        <p>Plan an event, prepare for a session, or reflect on your week.</p>
        <AthleteTabs value={tab} onChange={chooseTab} />
      </> : <button className="text-button tool-back" onClick={() => chooseTab("home")}>← All training tools</button>}
      {message ? (
        <p role="status" className="alert">
          {message}
        </p>
      ) : null}
      {tab === "races" ? (
        <RaceTools athlete={athlete} onSave={save} schedule={schedule} />
      ) : null}
      {tab === "strength" ? (
        <>
          <StrengthTrainingPanel key={sessionId??"strength"} state={state} athlete={athlete} today={today()} initialBookingId={sessionId} onSave={save} onBeforeNavigate={onBeforeNavigate}/>
          <details><summary>Beginner strength foundations (NHS)</summary>
          <StrengthGuide />
          <form
            className="form athlete-form"
            onSubmit={(e) => {
              const f = formData(e);
              save({
                ...athlete,
                strength: [
                  ...athlete.strength,
                  {
                    id: uid(),
                    date: read(f, "date"),
                    durationMin: Number(read(f, "minutes")),
                    status: "planned",
                    routineId: "nhs-foundations",
                  },
                ],
              });
            }}
          >
            <h3>Schedule a strength session</h3>
            <label>
              Date
              <input
                type="date"
                min="1900-01-01"
                max="2200-12-31"
                name="date"
                required
                defaultValue={today()}
              />
            </label>
            <label>
              Your time block (minutes)
              <input
                type="number"
                name="minutes"
                required
                min="1"
                max="1440"
                defaultValue="20"
              />
              <small>
                Your calendar estimate; the source does not prescribe a
                duration.
              </small>
            </label>
            <button className="button primary">Add strength session</button>
          </form>
          <div className="athlete-records">
            {athlete.strength.filter(b=>b.routineId==="nhs-foundations")
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((s) => (
                <article key={s.id}>
                  <strong>
                    {s.date} · NHS foundations · {s.durationMin} min
                  </strong>
                  <label>
                    Session status
                    <select
                      value={s.status}
                      onChange={(e) =>
                        save({
                          ...athlete,
                          strength: athlete.strength.map((x) =>
                            x.id === s.id
                              ? {
                                  ...x,
                                  status: e.target
                                    .value as StrengthBooking["status"],
                                }
                              : x,
                          ),
                        })
                      }
                    >
                      <option value="planned">Planned</option>
                      <option value="done">Completed</option>
                      <option value="skipped">Skipped</option>
                    </select>
                  </label>
                  <button
                    className="text-button danger"
                    onClick={() =>
                      save({
                        ...athlete,
                        strength: athlete.strength.filter((x) => x.id !== s.id),
                      })
                    }
                  >
                    Remove booking
                  </button>
                </article>
              ))}
          </div>
          </details>
          <h3>Swimming technique</h3>
          <p>
            The built-in adult learn-to-swim course teaches bubbles, floats,
            standing, glides, kicking and freestyle breathing. Find all lesson
            cues in <strong>Library → Swimming</strong>. Learn with an
            instructor before using fitness or triathlon plans.
          </p>
        </>
      ) : null}
      {tab === "fuel" ? (
        <><FuelingPanel key={sessionId??"fuel"} initialId={sessionId} athlete={athlete} state={state} schedule={schedule} today={today()} onSave={save} onBeforeNavigate={onBeforeNavigate}/>
        <details><summary>Older / general fueling notes</summary><FuelTools athlete={athlete} state={state} schedule={schedule} onSave={save}/></details></>
      ) : null}
      {tab === "gear" ? (
        <GearTools athlete={athlete} state={state} onSave={save} />
      ) : null}
      {tab === "context" ? (
        <>
          <h1>Personal notes</h1>
          <p>
            Keep notes about anything affecting your training, such as time off, your cycle or symptoms. These notes are for your reference and do not change your plan.
          </p>
<details className="entry-form"><summary>Add personal context</summary>
          <form
            className="form athlete-form"
            onSubmit={(e) => {
              const f = formData(e);
              save({
                ...athlete,
                context: [
                  ...athlete.context,
                  {
                    id: uid(),
                    date: read(f, "date"),
                    kind: read(f, "kind") as ContextEntry["kind"],
                    notes: read(f, "notes"),
                  },
                ],
              });
              e.currentTarget.reset();
            }}
          >
            <label>
              Date
              <input
                type="date"
                min="1900-01-01"
                max="2200-12-31"
                name="date"
                required
                defaultValue={today()}
              />
            </label>
            <label>
              Context
              <select name="kind">
                <option value="illness">Illness</option>
                <option value="travel">Travel</option>
                <option value="cycle">Cycle / symptoms</option>
                <option value="return">Return after time off</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label>
              Notes
              <textarea
                name="notes"
                maxLength={10000}
                required
                placeholder="What changed, time off, symptoms, or advice you are following"
              />
            </label>
            <button className="button primary">Save context</button>
          </form>
</details>
          <div className="athlete-records">
            {[...athlete.context]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((c) => (
                <article key={c.id}>
                  <strong>
                    {c.date} ·{" "}
                    {c.kind === "cycle" ? "Cycle / symptoms" : c.kind}
                  </strong>
                  <p>{c.notes}</p>
                  <button
                    className="text-button danger"
                    onClick={() =>
                      save({
                        ...athlete,
                        context: athlete.context.filter((x) => x.id !== c.id),
                      })
                    }
                  >
                    Delete note
                  </button>
                </article>
              ))}
          </div>
        </>
      ) : null}
      {tab === "review" ? (
        <WeeklyReview state={state} athlete={athlete} onSave={save} />
      ) : null}
    </section>
  );
}

function RaceTools({
  athlete,
  onSave,
  schedule,
}: {
  athlete: AthleteState;
  onSave: (a: AthleteState) => void;
  schedule: ScheduledSession[];
}) {
  const [editing, setEditing] = useState<string>("");
  const event = athlete.events.find((e) => e.id === editing);
  return (
    <>
      <h1>Races and tune-ups</h1>
      <p>
        Use A for your main event, B for a supporting event, and C for practice. Adding an event does not change your training plan or taper.
      </p>
<details className="entry-form" open={!!event}><summary>Add or edit event</summary>
      <form
        className="form athlete-form"
        key={event?.id ?? "new"}
        onSubmit={(e) => {
          const f = formData(e);
          const next: RaceEvent = {
            id: event?.id ?? uid(),
            name: read(f, "name"),
            date: read(f, "date"),
            priority: read(f, "priority") as RaceEvent["priority"],
            sport: read(f, "sport") as RaceEvent["sport"],
            distanceKm: numeric(f, "distance"),
            elevationM: numeric(f, "elevation"),
            notes: read(f, "notes"),
            taperNotes: read(f, "taper"),
            aidStations: read(f, "aid"),
            checklist: event?.checklist ?? raceChecklist,
            checked: event?.checked ?? [],
          };
          onSave({
            ...athlete,
            events: [...athlete.events.filter((x) => x.id !== next.id), next],
          });
          setEditing("");
          e.currentTarget.reset();
        }}
      >
        {field("Event name", "name", event?.name, true)}
        <label>
          Date
          <input
            type="date"
            min="1900-01-01"
            max="2200-12-31"
            name="date"
            defaultValue={event?.date ?? today()}
            required
          />
        </label>
        <label>
          Priority
          <select name="priority" defaultValue={event?.priority ?? "A"}>
            <option>A</option>
            <option>B</option>
            <option>C</option>
          </select>
        </label>
        <label>
          Sport
          <select name="sport" defaultValue={event?.sport ?? "run"}>
            {Object.entries(sportNames).map(([s, name]) => (
              <option key={s} value={s}>
                {name}
              </option>
            ))}
            <option value="triathlon">Triathlon</option>
          </select>
        </label>
        <NumberField
          label="Distance (km, optional)"
          name="distance"
          value={event?.distanceKm}
          max={10000}
        />
        <NumberField
          label="Elevation gain (m, optional)"
          name="elevation"
          value={event?.elevationM}
        />
        <details className="advanced-section"><summary>Taper, pacing & aid-station notes</summary>
        <label>
          Pacing, hiking and time-on-feet notes
          <textarea
            name="notes"
            defaultValue={event?.notes}
            maxLength={10000}
            placeholder="Your planned effort, when to walk climbs, and equipment to test"
          />
        </label>
        <label>
          Taper notes
          <textarea
            name="taper"
            defaultValue={event?.taperNotes}
            maxLength={10000}
            placeholder="Record your source plan’s taper or agreed changes"
          />
        </label>
        <label>
          Aid stations and drop bags
          <textarea
            name="aid"
            defaultValue={event?.aidStations}
            maxLength={10000}
            placeholder="Location, cut-off, food, water, kit and crew instructions"
          />
        </label>
        </details>
        <button className="button primary">
          {event ? "Save event" : "Add event"}
        </button>
        {event ? (
          <button
            type="button"
            className="button secondary"
            onClick={() => setEditing("")}
          >
            Cancel edit
          </button>
        ) : null}
      </form>
</details>
      <div className="athlete-records">
        {[...athlete.events]
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((e) => {
            const upcoming = schedule.filter(
              (s) =>
                s.date >= addDays(e.date, -14) &&
                s.date <= e.date &&
                s.status !== "skipped",
            );
            return (
              <article key={e.id}>
                <h3>
                  {e.priority} · {e.name}
                </h3>
                <p>
                  {e.date} · {e.sport}
                  {e.distanceKm !== undefined ? ` · ${e.distanceKm} km` : ""}
                  {e.elevationM !== undefined
                    ? ` · ${e.elevationM} m ascent`
                    : ""}
                </p>
                {e.notes ? <p className="athlete-pre">{e.notes}</p> : null}
                <details>
                  <summary>Taper overview · last 14 calendar days</summary>
                  <p>
                    {e.taperNotes ||
                      "No personal taper notes yet. Review the published plan; this overview does not create a taper."}
                  </p>
                  {upcoming.length ? (
                    <ul>
                      {upcoming.map((s) => (
                        <li key={s.id}>
                          {s.date} · {s.title} ·{" "}
                          {s.durationMin === undefined
                            ? "Time unspecified"
                            : `${s.durationMin} min`}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No calendar sessions in this window.</p>
                  )}
                </details>
                <details>
                  <summary>
                    Race checklist · {e.checked.length}/{e.checklist.length}
                  </summary>
                  {e.checklist.map((item) => (
                    <label className="athlete-check" key={item}>
                      <input
                        type="checkbox"
                        checked={e.checked.includes(item)}
                        onChange={(ev) =>
                          onSave({
                            ...athlete,
                            events: athlete.events.map((x) =>
                              x.id === e.id
                                ? {
                                    ...x,
                                    checked: ev.target.checked
                                      ? [...x.checked, item]
                                      : x.checked.filter((y) => y !== item),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                      {item}
                    </label>
                  ))}
                </details>
                {e.aidStations ? (
                  <details>
                    <summary>Aid-station plan</summary>
                    <p className="athlete-pre">{e.aidStations}</p>
                  </details>
                ) : null}
                <div className="form-actions">
                  <button
                    className="button secondary"
                    onClick={() => setEditing(e.id)}
                  >
                    Edit event
                  </button>
                  <button
                    className="text-button danger"
                    onClick={() =>
                      onSave({
                        ...athlete,
                        events: athlete.events.filter((x) => x.id !== e.id),
                      })
                    }
                  >
                    Remove event
                  </button>
                </div>
              </article>
            );
          })}
      </div>
    </>
  );
}

function FuelTools({
  athlete,
  state,
  schedule,
  onSave,
  initialSessionId,
}: {
  initialSessionId?: string;
  athlete: AthleteState;
  state: AppState;
  schedule: ScheduledSession[];
  onSave: (a: AthleteState) => boolean;
}) {
  const [selected, setSelected] = useState(initialSessionId ?? "");
  const [kind, setKind] = useState("plan");
  const session = schedule.find((s) => s.id === selected);
  const workout = state.workouts.find((w) => w.id === selected);
  const duration = session?.durationMin ?? workout?.durationMin;
  return (
    <>
      <h3>General fueling notes (legacy format)</h3>
      <p className="tiny muted">These notes have no explicit during-workout coverage. Use the structured workspace for hourly intake and plan comparisons. Do not enter the same consumed food in both formats.</p>
      <p>
        AIS guidance describes 30–60 g carbohydrate/hour for endurance exercise
        of 1–2.5 hours, and up to 90 g/hour for longer events. Practice
        tolerance and plan fluid for your conditions; these ranges are not an
        individual prescription.
      </p>
      <SourceLink href="https://www.ausport.gov.au/ais/nutrition/supplements/group_a/sports-foods2/sports-drink/how-and-when-do-i-use-it">
        AIS source and context
      </SourceLink>
<details className="entry-form" open={initialSessionId ? true : undefined}><summary>Add fueling record</summary>
      <form
        className="form athlete-form"
        onSubmit={(e) => {
          const f = formData(e);
          const next: FuelEntry = {
            id: uid(),
            kind: read(f, "kind") as FuelEntry["kind"],
            date: read(f, "date"),
            sessionId: session?.id,
            workoutId: workout?.id,
            foods: read(f, "foods"),
            carbsG: numeric(f, "carbs"),
            fluidMl: numeric(f, "fluid"),
            durationMin: numeric(f, "duration"),
            tolerance: numeric(f, "tolerance"),
            notes: read(f, "notes"),
          };
          if (onSave({ ...athlete, fuel: [...athlete.fuel, next] })) e.currentTarget.reset();
        }}
      >
        <label>
          Attach to a session (optional)
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">General record</option>
            <optgroup label="Upcoming calendar">
              {schedule
                .filter((s) => s.date >= today() && s.status === "planned")
                .slice(0, 100)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.date} · {s.title}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Recorded workouts">
              {[...state.workouts]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 100)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.date} · {sportNames[w.sport]} ·{" "}
                    {Math.round(w.durationMin)} min
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
        {duration !== undefined ? (
          <p className="alert">
            Selected duration: {duration} min.{" "}
            {duration >= 60
              ? "Prepare food and drink you have practiced. Save a personal reminder in the calendar export from Fit my week."
              : "Short sessions may need no carbohydrate during exercise; context matters."}
          </p>
        ) : null}
        <label>
          Record type
          <select name="kind" value={kind} onChange={event => setKind(event.target.value)}>
            <option value="plan">Personal fueling plan / reminder</option>
            <option value="actual">What I actually consumed</option>
          </select>
        </label>
        <label>
          Date
          <input
            key={selected + "date"}
            type="date"
            min="1900-01-01"
            max="2200-12-31"
            name="date"
            defaultValue={session?.date ?? workout?.date ?? today()}
            required
          />
        </label>
        <NumberField
          key={selected + "duration"}
          name="duration"
          label="Duration (minutes, optional)"
          value={duration}
          min={1}
          max={10080}
        />
        <label>
          Foods / products and timing
          <textarea
            name="foods"
            maxLength={3000}
            placeholder="What you plan to eat or drink, how much, and when"
          />
        </label>
        <NumberField
          name="carbs"
          label="Total carbohydrate (g, optional)"
          max={3000}
        />
        <NumberField
          name="fluid"
          label="Total fluid (ml, optional)"
          max={30000}
        />
        {kind === "actual" && <>
        <label>
          Gut tolerance (actual records only)
          <select name="tolerance">
            <option value="">Not recorded</option>
            <option value="1">1 · Very poor</option>
            <option value="2">2 · Poor</option>
            <option value="3">3 · Okay</option>
            <option value="4">4 · Good</option>
            <option value="5">5 · Very good</option>
          </select>
        </label>
        </>}
        <label>
          Notes
          <textarea
            name="notes"
            maxLength={10000}
            placeholder="Conditions, what worked, any symptoms, and what to try next time"
          />
        </label>
        <button className="button primary">Save fueling record</button>
      </form>
</details>
      <div className="athlete-records">
        {athlete.fuel.filter(f=>!f.detail)
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((f) => (
            <article key={f.id}>
              <strong>
                {f.date} · {f.kind === "plan" ? "Planned fueling" : "Consumed"}
              </strong>
              <p>{f.foods || "No food or drink recorded"}</p>
              <p>
                {f.carbsG === undefined
                  ? "Carbohydrate not recorded"
                  : `${f.carbsG} g carbohydrate`}
                {f.durationMin && f.carbsG !== undefined
                  ? ` · ${((f.carbsG * 60) / f.durationMin).toFixed(1)} g/hour`
                  : ""}{" "}
                ·{" "}
                {f.fluidMl === undefined
                  ? "Fluid not recorded"
                  : `${f.fluidMl} ml fluid`}
                {f.tolerance ? ` · Tolerance ${f.tolerance}/5` : ""}
              </p>
              {f.notes ? <p>{f.notes}</p> : null}
              <button
                className="text-button danger"
                onClick={() =>
                  onSave({
                    ...athlete,
                    fuel: athlete.fuel.filter((x) => x.id !== f.id),
                  })
                }
              >
                Delete record
              </button>
            </article>
          ))}
      </div>
    </>
  );
}

function GearTools({
  athlete,
  state,
  onSave,
}: {
  athlete: AthleteState;
  state: AppState;
  onSave: (a: AthleteState) => void;
}) {
  const [selected, setSelected] = useState("");
  const item = athlete.equipment.find((x) => x.id === selected);
  const [gearKind, setGearKind] = useState<Equipment["kind"]>("shoes");
  return (
    <>
      <h1>Equipment and maintenance</h1>
      <p>
        Track distance you associate with each item. Set maintenance intervals
        from your manufacturer or mechanic; Trainkit does not invent
        shoe-replacement or calibration thresholds.
      </p>
<details className="entry-form" open={!!item}><summary>Add or edit equipment</summary>
      <form
        className="form athlete-form"
        key={item?.id ?? "new"}
        onSubmit={(e) => {
          const f = formData(e);
          const next: Equipment = {
            id: item?.id ?? uid(),
            name: read(f, "name"),
            kind: read(f, "kind") as Equipment["kind"],
            baselineKm: Number(read(f, "baseline") || 0),
            workoutIds: item?.workoutIds ?? [],
            serviceEveryKm: numeric(f, "service"),
            lastServiceKm: item?.lastServiceKm ?? 0,
            calibrationDate: gearKind === "shoes" ? item?.calibrationDate : read(f, "calibration") || undefined,
            calibrationEveryDays: gearKind === "shoes" ? item?.calibrationEveryDays : numeric(f, "days"),
          };
          onSave({
            ...athlete,
            equipment: [
              ...athlete.equipment.filter((x) => x.id !== next.id),
              next,
            ],
          });
          setSelected("");
          e.currentTarget.reset();
        }}
      >
        {field("Item name", "name", item?.name, true)}
        <label>
          Type
          <select name="kind" value={gearKind} onChange={event => setGearKind(event.target.value as Equipment["kind"])}>
            <option value="shoes">Shoes</option>
            <option value="bike">Bike</option>
            <option value="trainer">Trainer</option>
            <option value="other">Other</option>
          </select>
        </label>
        <NumberField
          label="Distance before tracked activities (km)"
          name="baseline"
          value={item?.baselineKm ?? 0}
          max={1000000}
        />
        <NumberField
          label="Maintenance / review interval (km, optional)"
          name="service"
          value={item?.serviceEveryKm}
          min={1}
        />
        {gearKind !== "shoes" && <>
        <label>
          Last calibration date (optional)
          <input
            name="calibration"
            type="date"
            min="1900-01-01"
            max="2200-12-31"
            defaultValue={item?.calibrationDate}
          />
        </label>
        <NumberField
          label="Calibration reminder interval (days, optional)"
          name="days"
          value={item?.calibrationEveryDays}
          min={1}
          max={3650}
          step="1"
        />
        </>}
        <button className="button primary">
          {item ? "Save equipment" : "Add equipment"}
        </button>
        {item ? (
          <button
            type="button"
            className="button secondary"
            onClick={() => setSelected("")}
          >
            Cancel
          </button>
        ) : null}
      </form>
</details>
      <div className="athlete-records">
        {athlete.equipment.map((g) => {
          const distance = equipmentDistance(g, state.workouts);
          const due =
            g.serviceEveryKm !== undefined &&
            distance.km - g.lastServiceKm >= g.serviceEveryKm;
          const calDue =
            g.calibrationEveryDays !== undefined &&
            (!g.calibrationDate ||
              civilDay(today())! - civilDay(g.calibrationDate)! >=
                g.calibrationEveryDays * 86400000);
          return (
            <article key={g.id}>
              <h3>{g.name}</h3>
              <p>
                {distance.km.toFixed(1)} km recorded
                {distance.unknown
                  ? ` · ${distance.unknown} associated activities without distance`
                  : ""}
              </p>
              {due ? (
                <p className="alert">
                  Your maintenance interval has been reached.
                </p>
              ) : null}
              {calDue ? (
                <p className="alert">
                  Review calibration using the manufacturer’s instructions.
                </p>
              ) : null}
              <details>
                <summary>
                  Associate recorded activities ({g.workoutIds.length})
                </summary>
                <p>
                  Device duplicates must be assigned only once. Excluding a
                  workout from performance analysis does not change your
                  equipment associations.
                </p>
                {[...state.workouts]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .slice(0, 200)
                  .map((w) => (
                    <label className="athlete-check" key={w.id}>
                      <input
                        type="checkbox"
                        checked={g.workoutIds.includes(w.id)}
                        onChange={(e) =>
                          onSave({
                            ...athlete,
                            equipment: athlete.equipment.map((x) =>
                              x.id === g.id
                                ? {
                                    ...x,
                                    workoutIds: e.target.checked
                                      ? [...x.workoutIds, w.id]
                                      : x.workoutIds.filter(
                                          (id) => id !== w.id,
                                        ),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                      {w.date} · {sportNames[w.sport]} · {w.distanceKm ?? "?"}{" "}
                      km · {w.sourceName}
                    </label>
                  ))}
                {state.workouts.length > 200 ? (
                  <p>Most recent 200 activities shown.</p>
                ) : null}
              </details>
              <div className="form-actions">
                <button
                  className="button secondary"
                  onClick={() => { setSelected(g.id); setGearKind(g.kind); }}
                >
                  Edit
                </button>
                <button
                  className="button secondary"
                  onClick={() =>
                    onSave({
                      ...athlete,
                      equipment: athlete.equipment.map((x) =>
                        x.id === g.id
                          ? { ...x, lastServiceKm: distance.km }
                          : x,
                      ),
                    })
                  }
                >
                  Mark serviced at {distance.km.toFixed(0)} km
                </button>
                <button
                  className="button secondary"
                  onClick={() =>
                    onSave({
                      ...athlete,
                      equipment: athlete.equipment.map((x) =>
                        x.id === g.id ? { ...x, calibrationDate: today() } : x,
                      ),
                    })
                  }
                >
                  Mark calibrated today
                </button>
                <button
                  className="text-button danger"
                  onClick={() =>
                    onSave({
                      ...athlete,
                      equipment: athlete.equipment.filter((x) => x.id !== g.id),
                    })
                  }
                >
                  Remove equipment
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

export function WeeklyReview({
  state,
  athlete = state.athlete ?? emptyAthlete(),
  onSave,
}: {
  state: AppState;
  athlete?: AthleteState;
  onSave: (a: AthleteState) => void;
}) {
  const weekStartsOn = state.profile.weekStartsOn ?? 1;
  const [selectedDay, setWeek] = useState(today());
  const week = getWeekStart(selectedDay, weekStartsOn);
  const r = weeklyReview(state, week);
  const strength=strengthRecordedSummary(athlete,week,addDays(week,6));
  return (
    <div>
      <h1>Weekly review</h1>
      <label>
        Week beginning
        <input
          type="date"
          min="1900-01-01"
          max="2200-12-31"
          value={week}
          onChange={(e) => {
            if (civilDay(e.target.value) !== null)
              setWeek(getWeekStart(e.target.value, weekStartsOn));
          }}
        />
      </label>
      <div className="athlete-stats">
        <p>
          <strong>{Math.round(r.minutes)}</strong> endurance minutes
        </p>
        <p>
          <strong>{r.sessions}</strong> recorded sessions
        </p>
        <p>
          <strong>{r.activeDays}</strong> recorded training days
        </p>
        <p>
          <strong>{r.strength}</strong> booked minutes marked done
        </p>
        <p>
          <strong>{r.checkins}</strong> recovery check-ins
        </p>
      </div>
      <p>
        These are recorded observations. A day without a record may have missing
        data. Strength is shown separately.
      </p>
      {strength.logged>0&&<section className="strength-exercise"><h3>Recorded strength work</h3><p>{strength.full} full · {strength.partial} partial logged sessions · {strength.recordedSets} recorded set entries.</p><p>{strength.actualDurationCount?strength.actualMinutes+" actual minutes ("+strength.actualDurationCount+"/"+strength.logged+" durations recorded)":"Actual duration not recorded."}</p><p className="tiny muted">Booked time and actual time are not added together. A per-side set entry can include both sides; these are not equivalent training-load units across exercises.</p></section>}
      {athlete.weeklyGoalMin !== undefined ? (
        <p>
          Your personal endurance goal: {athlete.weeklyGoalMin} min.{" "}
          {Math.round(r.minutes)} min recorded. Adjust the goal to your real
          week; this is not a prescribed minimum.
        </p>
      ) : null}
      <form
        className="form athlete-form"
        key={week}
        onSubmit={(e) => {
          const f = formData(e);
          onSave({
            ...athlete,
            weeklyGoalMin: numeric(f, "goal"),
            reviewNotes: { ...athlete.reviewNotes, [week]: read(f, "notes") },
            reminder: read(f, "reminder") as AthleteState["reminder"],
          });
        }}
      >
        <NumberField
          label="Personal weekly endurance goal (minutes, optional)"
          name="goal"
          value={athlete.weeklyGoalMin}
          max={10080}
        />
        <label>
          What worked, what got in the way, and one next step
          <textarea
            name="notes"
            maxLength={10000}
            defaultValue={athlete.reviewNotes?.[week]}
          />
        </label>
        <label>
          Reminder preference
          <select name="reminder" defaultValue={athlete.reminder ?? "off"}>
            <option value="off">No reminders</option>
            <option value="calendar">
              Include a weekly review reminder in calendar export
            </option>
          </select>
        </label>
        <p className="tiny muted">
          Use Fit my week to export a calendar with reminders. Trainkit cannot send this reminder when the app or browser is closed.
        </p>
        <button className="button primary">Save weekly review</button>
      </form>
    </div>
  );
}
