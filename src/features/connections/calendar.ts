import type { AppState } from "../../types";
import { buildSchedule, civilDay } from "../../lib/planner";
import {
  addCivilDays,
  applyAlternatives,
  planningFor,
} from "../planning/model";
import type { BusyBlock } from "../planning/model";
import { strengthExercises } from "../athlete/strength";
export interface NativeCalendarInfo {
  id: string;
  title: string;
  writable: boolean;
}
export interface NativeBusyEvent {
  id: string;
  start: string;
  end: string;
  allDay: boolean;
}
export interface CalendarExportEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  notes: string;
}
const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function calendarRange(
  from: string,
  to: string,
): { from: string; to: string } {
  const start = civilDay(from),
    end = civilDay(to);
  if (
    start === null ||
    end === null ||
    end < start ||
    end - start > 365 * 86400000
  )
    throw new Error("Choose a valid calendar range of at most 366 days.");
  return {
    from: new Date(`${from}T00:00:00`).toISOString(),
    to: new Date(`${addCivilDays(to, 1)}T00:00:00`).toISOString(),
  };
}
/** Only busy dates/times are retained. Native titles and raw calendar IDs are not imported. */
export function normalizeCalendarBusy(
  events: NativeBusyEvent[],
  from: string,
  to: string,
): BusyBlock[] {
  const range = calendarRange(from, to),
    limitStart = Date.parse(range.from),
    limitEnd = Date.parse(range.to);
  if (!Array.isArray(events) || events.length > 5000)
    throw new Error(
      "Calendar contains too many events. Choose a smaller range.",
    );
  const blocks = new Map<string, BusyBlock>();
  for (const event of events) {
    if (
      !event ||
      typeof event.id !== "string" ||
      !/^[-a-zA-Z0-9]{1,200}$/.test(event.id) ||
      typeof event.start !== "string" ||
      typeof event.end !== "string" ||
      typeof event.allDay !== "boolean"
    )
      throw new Error("Invalid native calendar event.");
    let start = Date.parse(event.start),
      end = Date.parse(event.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      throw new Error("Invalid native calendar time.");
    start = Math.max(start, limitStart);
    end = Math.min(end, limitEnd);
    let cursor = new Date(start);
    while (cursor.getTime() < end) {
      const day = localDay(cursor),
        next = new Date(cursor);
      next.setHours(24, 0, 0, 0);
      const pieceEnd = Math.min(end, next.getTime());
      const startMin =
        cursor.getHours() * 60 + cursor.getMinutes() + cursor.getSeconds() / 60;
      const endDate = new Date(pieceEnd),
        endMin =
          pieceEnd === next.getTime()
            ? 1440
            : endDate.getHours() * 60 +
              endDate.getMinutes() +
              endDate.getSeconds() / 60;
      const id = `native-calendar-${event.id}:${day}`;
      // A fallback DST hour can end at an earlier wall clock. Conservatively reserve
      // the affected day instead of claiming it is free or creating an invalid range.
      blocks.set(
        id,
        event.allDay || endMin <= startMin
          ? { id, date: day, title: "Busy" }
          : { id, date: day, title: "Busy", startMin, endMin },
      );
      if (blocks.size > 10000)
        throw new Error(
          "This range exceeds 10,000 busy blocks. Choose a smaller range.",
        );
      cursor = next;
    }
  }
  return [...blocks.values()];
}
export function mergeCalendarBusy(
  state: AppState,
  events: NativeBusyEvent[],
  from: string,
  to: string,
): AppState {
  const planning = planningFor(state),
    incoming = normalizeCalendarBusy(events, from, to);
  const keep = planning.busy.filter(
    (b) => !b.id.startsWith("native-calendar-") || b.date < from || b.date > to,
  );
  const busy = [...keep, ...incoming];
  if (busy.length > 10000)
    throw new Error(
      "This import would exceed 10,000 busy blocks. Clear older imported calendars or choose a smaller range.",
    );
  return { ...state, planning: { ...planning, busy } };
}
export function plannedCalendarEvents(
  state: AppState,
  from: string,
  to: string,
): CalendarExportEvent[] {
  calendarRange(from, to);
  const planning = planningFor(state);
  const schedule = applyAlternatives(
    buildSchedule(state.enrollments, state.overrides, state.personalPlans),
    state.planning,
    state.personalPlans,
  );
  const events: CalendarExportEvent[] = [];
  const build = (
    id: string,
    title: string,
    date: string,
    notes: string,
    time?: string,
    duration?: number,
  ) => {
    // A confirmed clock without known duration cannot define an honest event end.
    const allDay = !time || duration === undefined;
    const start = new Date(`${date}T${allDay ? "00:00" : time}:00`);
    if (
      !Number.isFinite(start.getTime()) ||
      (!allDay &&
        `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}` !==
          time)
    )
      throw new Error(
        "A planned start falls in a daylight-saving clock gap. Change its start time before exporting.",
      );
    const end = allDay
      ? new Date(`${addCivilDays(date, 1)}T00:00:00`)
      : new Date(start.getTime() + duration! * 60000);
    events.push({
      id,
      title: title.slice(0, 500),
      start: start.toISOString(),
      end: end.toISOString(),
      allDay,
      notes:
        `${notes}\n${allDay ? "All-day placeholder: start time or duration is unconfirmed." : "Timed event: check the timezone when travelling."}`.slice(
          0,
          20000,
        ),
    });
  };
  for (const session of schedule.filter(
    (s) => s.status === "planned" && !s.beforeContinuation && s.date >= from && s.date <= to,
  )) {
    const fuel = (state.athlete?.fuel ?? [])
      .filter((f) => f.kind === "plan" && f.sessionId === session.id)
      .map(
        (f) =>
          `Personal fueling: ${f.foods}${f.carbsG === undefined ? "" : `; ${f.carbsG} g carbohydrate`}${f.fluidMl === undefined ? "" : `; ${f.fluidMl} ml fluid`}${f.notes ? `; ${f.notes}` : ""}`,
      )
      .join("\n");
    build(
      session.id,
      session.title,
      session.date,
      `${session.sport.toUpperCase()}\n${session.detail}\n${session.durationMin === undefined ? "Duration unspecified." : `${session.durationMin} min.`}${session.distanceKm === undefined ? "" : ` ${session.distanceKm} km.`}\nSetup ${planning.overhead[session.sport].setup} min; total travel ${planning.overhead[session.sport].travel} min, additional to the workout.\nSource: ${session.sourceUrl}${fuel ? `\n${fuel}` : ""}`,
      planning.sessionTimes[session.id],
      session.durationMin,
    );
  }
  for (const strength of (state.athlete?.strength ?? []).filter(
    (s) => s.status === "planned" && s.date >= from && s.date <= to,
  ))
    build(
      `strength:${strength.id}`,
      "Strength foundations",
      strength.date,
      `App-chosen calendar budget: ${strength.durationMin} min.\n${strengthExercises.map((e) => `${e.name}: ${e.dose}. ${e.cue} Equipment: ${e.equipment}.`).join("\n")}\nAdapted NHS strength guidance, Open Government Licence.\nhttps://www.nhs.uk/live-well/exercise/strength-exercises/`,
    );
  if (events.length > 500)
    throw new Error(
      "This export exceeds 500 sessions. Choose a smaller date range.",
    );
  return events;
}
