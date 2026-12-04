import { useRef, useState } from "react";
import type { AppState } from "../../types";
import { addCivilDays } from "../planning/model";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import {
  calendarRange,
  mergeCalendarBusy,
  plannedCalendarEvents,
} from "./calendar";
import type {
  CalendarExportEvent,
  NativeBusyEvent,
  NativeCalendarInfo,
} from "./calendar";
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export default function NativeCalendar({
  state,
  onChange,
  disabled = false,
}: {
  state: AppState;
  onChange: (state: AppState) => void;
  disabled?: boolean;
}) {
  const today = localToday(),
    latest = useRef(state);
  latest.current = state;
  const [calendars, setCalendars] = useState<NativeCalendarInfo[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [target, setTarget] = useState(""),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(addCivilDays(today, 30)),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [preview, setPreview] = useState<{
      events: CalendarExportEvent[];
      calendarId: string;
      calendarTitle: string;
    }>();
  if (!nativeHealthAvailable())
    return (
      <section className="panel">
        <h2>Apple Calendar connection</h2>
        <p>
          Direct calendar access requires the native iPhone companion. Use the
          .ics import/export in My plan → Fit my week for Apple or Google
          Calendar in this browser. Google account authorization and live Google
          Calendar sync are not connected.
        </p>
      </section>
    );
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const locked = disabled || busy;
  return (
    <section className="panel form">
      <h2>Apple Calendar connection</h2>
      <p>
        Read busy time from calendars you choose, or add reviewed Trainkit
        sessions to a calendar. Access is requested only when you connect. Reads
        and writes run only when requested; there is no background calendar
        sync.
      </p>
      <button
        className="button secondary"
        disabled={locked}
        onClick={() => {
          void run(async () => {
            const result = await nativeCall<{
              calendars: NativeCalendarInfo[];
            }>("listCalendars");
            if (
              !Array.isArray(result.calendars) ||
              result.calendars.length > 200 ||
              result.calendars.some(
                (c) =>
                  !c ||
                  typeof c.id !== "string" ||
                  c.id.length > 300 ||
                  typeof c.title !== "string" ||
                  c.title.length > 500 ||
                  typeof c.writable !== "boolean",
              )
            )
              throw new Error("Invalid calendar list.");
            setCalendars(result.calendars);
            setSelected([]);
            setTarget("");
            setPreview(undefined);
            setMessage(
              result.calendars.length
                ? "Choose calendars below. No event has been read or written."
                : "No calendars are available. Add one in Apple Calendar and reconnect.",
            );
          });
        }}
      >
        Connect Apple Calendar & choose calendars
      </button>
      {!!calendars.length && (
        <>
          <div className="form-grid">
            <label>
              From
              <input
                type="date"
                value={from}
                disabled={locked}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPreview(undefined);
                }}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                value={to}
                disabled={locked}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPreview(undefined);
                }}
              />
            </label>
          </div>
          <fieldset>
            <legend>Read busy time from</legend>
            {calendars.map((calendar) => (
              <label className="planning-check" key={calendar.id}>
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={selected.includes(calendar.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, calendar.id]
                        : selected.filter((id) => id !== calendar.id),
                    )
                  }
                />
                {calendar.title}
                {calendar.writable ? "" : " (read-only)"}
              </label>
            ))}
          </fieldset>
          <p className="tiny">
            Recurring instances and timezones are resolved by Apple Calendar.
            Free, cancelled, and previously exported Trainkit events are
            excluded. Only busy dates/times are retained; your event titles are
            not imported. This replaces previous native busy blocks within the
            chosen range. Imported .ics blocks remain.
          </p>
          <button
            className="button secondary"
            disabled={locked || !selected.length}
            onClick={() => {
              void run(async () => {
                const range = calendarRange(from, to);
                const result = await nativeCall<{ events: NativeBusyEvent[] }>(
                  "readBusyCalendar",
                  { ...range, calendarIds: selected },
                );
                onChange(
                  mergeCalendarBusy(latest.current, result.events, from, to),
                );
                setMessage(
                  `Busy time read from ${selected.length} selected calendar${selected.length === 1 ? "" : "s"} for ${from} through ${to}.`,
                );
              });
            }}
          >
            Read selected busy time
          </button>
          <label>
            Add Trainkit sessions to
            <select
              value={target}
              disabled={locked}
              onChange={(e) => {
                setTarget(e.target.value);
                setPreview(undefined);
              }}
            >
              <option value="">Choose a writable calendar</option>
              {calendars
                .filter((c) => c.writable)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="button primary"
            disabled={locked || !target}
            onClick={() => {
              void run(async () => {
                const calendar = calendars.find(
                  (c) => c.id === target && c.writable,
                );
                if (!calendar) throw new Error("Choose a writable calendar.");
                const events = plannedCalendarEvents(latest.current, from, to);
                setPreview({
                  events,
                  calendarId: target,
                  calendarTitle: calendar.title,
                });
              });
            }}
          >
            Preview planned calendar export
          </button>
        </>
      )}
      {preview && (
        <div role="region" aria-label="Review native calendar export">
          <h3>
            Add {preview.events.length} planned events to{" "}
            {preview.calendarTitle}?
          </h3>
          <p>
            Range: {from} through {to}. Events with unknown time or duration are
            all-day placeholders. Existing Trainkit events are skipped; they are
            never moved or updated. Other calendar events are never edited or
            deleted. If you later reschedule in Trainkit, update the existing
            Calendar event yourself.
          </p>
          <ul>
            {preview.events.map((event) => (
              <li key={event.id}>
                {new Date(event.start).toLocaleDateString()} · {event.title} ·{" "}
                {event.allDay
                  ? "all-day placeholder"
                  : new Date(event.start).toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
              </li>
            ))}
          </ul>
          <button
            className="button primary"
            disabled={locked || !preview.events.length}
            onClick={() => {
              void run(async () => {
                const result = await nativeCall<{
                  added: number;
                  skipped: number;
                  warning?: string;
                }>("exportPlannedCalendar", {
                  calendarId: preview.calendarId,
                  events: preview.events,
                });
                setPreview(undefined);
                setMessage(
                  `Added ${result.added} events; skipped ${result.skipped} existing Trainkit events. Review them in Apple Calendar.${result.warning ? ` ${result.warning.slice(0, 1000)}` : ""}`,
                );
              });
            }}
          >
            Confirm add to Apple Calendar
          </button>
          <button
            className="button secondary"
            disabled={locked}
            onClick={() => setPreview(undefined)}
          >
            Cancel
          </button>
        </div>
      )}
      <p className="tiny">
        Apple may sync your chosen calendar through its own account. Exported
        training prescriptions, source links, and saved fueling plans become
        calendar event notes. Choose a private destination calendar. Manage or
        revoke access in iPhone Settings → Privacy & Security → Calendars.
      </p>
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">Working with Apple Calendar…</p>}
    </section>
  );
}
