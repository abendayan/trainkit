import {fuelPlanCalendarText} from "../../coaching/fueling";
import {setupText,strengthBookingTitle} from "../../coaching/strengthTraining";
import type { ScheduledSession } from "../../types";
import { civilDay } from "../../lib/planner";
import { addCivilDays, weekStart } from "./model";
import type { BusyBlock, PlanningState } from "./model";
import { strengthExercises } from "../athlete/strength";
import type { StrengthBooking } from "../athlete/model";
import type { FuelEntry } from "../athlete/model";

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const escapeText = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
function fold(line: string) {
  let result = "",
    length = 0;
  for (const c of line) {
    const bytes = new TextEncoder().encode(c).length;
    if (length + bytes > 74) {
      result += "\r\n ";
      length = 1;
    }
    result += c;
    length += bytes;
  }
  return result;
}
const compact = (d: string) => d.replace(/-/g, "");
/** Floating local times deliberately follow the calendar's local timezone. */
export function exportCalendar(
  schedule: ScheduledSession[],
  p: PlanningState,
  reminder = false,
  options: {
    fuel?: FuelEntry[];
    weeklyReview?: boolean;
    reviewWeek?: string;
    strength?: StrengthBooking[];
    weekStartsOn?: 0 | 1;
  } = {},
): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Trainkit//Training Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  for (const s of schedule.filter(
    (s) => s.status === "planned" && !s.beforeContinuation,
  )) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeText(s.id)}@trainkit.local`,
      `DTSTAMP:${new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "")}`,
      `SUMMARY:${escapeText(s.title)}`,
    );
    const start = p.sessionTimes[s.id];
    if (start) {
      lines.push(`DTSTART:${compact(s.date)}T${start.replace(":", "")}00`);
      if (s.durationMin !== undefined)
        lines.push(`DURATION:PT${Math.round(s.durationMin * 60)}S`);
    } else
      lines.push(
        `DTSTART;VALUE=DATE:${compact(s.date)}`,
        `DTEND;VALUE=DATE:${compact(addCivilDays(s.date, 1))}`,
      );
    const linkedFuel=(options.fuel??[]).filter(f=>f.kind==="plan"&&f.sessionId===s.id);
    const structured=linkedFuel.find(f=>!!f.detail);
    const fuel = structured?fuelPlanCalendarText(structured,s):linkedFuel
      .map(
        (f) =>
          `Personal fueling plan: ${f.foods}${f.carbsG === undefined ? "" : `; carbohydrate ${f.carbsG} g`}${f.fluidMl === undefined ? "" : `; fluid ${f.fluidMl} ml`}${f.notes ? `; ${f.notes}` : ""}`,
      )
      .join("\n");
    const note = `${s.sport.toUpperCase()}\n${s.detail}\n${s.durationMin === undefined ? "Duration unspecified by the source." : `${s.durationMin} min workout.`}${s.distanceKm === undefined ? "" : ` ${s.distanceKm} km.`}\nSetup ${p.overhead[s.sport].setup} min; total travel ${p.overhead[s.sport].travel} min (additional to workout).\n${start ? "Floating local start time: check destination timezone when travelling." : "All-day placeholder; start time is unconfirmed."}\nSource: ${s.sourceUrl}${fuel ? `\n${fuel}` : ""}`;
    lines.push(
      `DESCRIPTION:${escapeText(note)}`,
      `URL:${s.sourceUrl.replace(/[\r\n]/g, "")}`,
    );
    if (reminder)
      lines.push(
        "BEGIN:VALARM",
        "TRIGGER:-PT30M",
        "ACTION:DISPLAY",
        "DESCRIPTION:Training session: check the full source prescription",
        "END:VALARM",
      );
    lines.push("END:VEVENT");
  }
  for (const booking of (options.strength ?? []).filter(
    (s) => s.status === "planned",
  )) {
    const source = "https://www.nhs.uk/live-well/exercise/strength-exercises/";
    const instructions = strengthExercises
      .map((e) => `${e.name}: ${e.dose}. ${e.cue} Equipment: ${e.equipment}.`)
      .join("\n");
    const description = booking.routine
      ? ["Athlete-authored routine: "+booking.routine.name+". Booking: "+booking.durationMin+" min. All-day placeholder; start time unconfirmed.",
          ...booking.routine.exercises.map(e=>e.name+": "+e.targets.join(" / ")+" "+(e.measure==="seconds"?"seconds":"reps")+(e.sides==="per-side"?" per side":"")+". "+setupText(e.setup)+(e.minRir===undefined?"":"; minimum "+e.minRir+" RIR")+(e.restSec===undefined?"":"; rest "+e.restSec+" sec")+"."),
          booking.routine.notes].filter(Boolean).join("\n")
      : `Adapted NHS strength foundations. App-chosen calendar budget: ${booking.durationMin} min; the source does not prescribe this total. Use a stable chair without wheels. Rest between sets until comfortable and ready; no timed rest is prescribed. Stop a movement that causes pain.\n${instructions}\nSource: ${source}\nAdapted under the Open Government Licence. All-day placeholder: start time unconfirmed.`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:strength-${escapeText(booking.id)}@trainkit.local`,
      `DTSTAMP:${new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "")}`,
      `DTSTART;VALUE=DATE:${compact(booking.date)}`,
      `DTEND;VALUE=DATE:${compact(addCivilDays(booking.date, 1))}`,
      `SUMMARY:${escapeText(booking.routine?strengthBookingTitle(booking):"Strength foundations")}`,
      `DESCRIPTION:${escapeText(description)}`,
      ...(booking.routine?[]:[`URL:${source}`]),
    );
    if (reminder)
      lines.push(
        "BEGIN:VALARM",
        "TRIGGER:-PT30M",
        "ACTION:DISPLAY",
        "DESCRIPTION:Review strength routine and set a start time",
        "END:VALARM",
      );
    lines.push("END:VEVENT");
  }
  if (options.weeklyReview) {
    const weeks = [
      ...new Set([
        ...schedule
          .filter((s) => s.status === "planned" && !s.beforeContinuation)
          .map((s) => weekStart(s.date, options.weekStartsOn)),
        ...(options.strength ?? [])
          .filter((s) => s.status === "planned")
          .map((s) => weekStart(s.date, options.weekStartsOn)),
        ...(options.reviewWeek
          ? [weekStart(options.reviewWeek, options.weekStartsOn)]
          : []),
      ]),
    ];
    for (const week of weeks) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:weekly-review-${week}@trainkit.local`,
        `DTSTAMP:${new Date()
          .toISOString()
          .replace(/[-:]/g, "")
          .replace(/\.\d{3}/, "")}`,
        `DTSTART:${compact(addCivilDays(week, 6))}T180000`,
        "DURATION:PT15M",
        "SUMMARY:Trainkit weekly review",
        `DESCRIPTION:Review your completed training and next week. Trainkit suggests ${options.weekStartsOn === 0 ? "Saturday" : "Sunday"} 18:00 local for 15 minutes; edit this calendar event to suit you.`,
        "BEGIN:VALARM",
        "TRIGGER:-PT30M",
        "ACTION:DISPLAY",
        "DESCRIPTION:Review this week and plan the next",
        "END:VALARM",
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
interface ParsedTime {
  date: string;
  minute?: number;
  stamp?: number;
}
function parseTime(line: string): ParsedTime | null {
  const colon = line.indexOf(":"),
    value = line.slice(colon + 1),
    head = line.slice(0, colon);
  if (/TZID=/i.test(head)) return null;
  const m = value.match(
    /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/,
  );
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (civilDay(date) === null) return null;
  if (m[4] === undefined) return { date };
  const h = Number(m[4]),
    min = Number(m[5]),
    sec = Number(m[6]);
  if (h > 23 || min > 59 || sec > 59) return null;
  if (m[7]) {
    const d = new Date(`${date}T${m[4]}:${m[5]}:${m[6]}Z`);
    if (civilDay(localDate(d)) === null) return null;
    return {
      date: localDate(d),
      minute: d.getHours() * 60 + d.getMinutes() + sec / 60,
      stamp: d.getTime(),
    };
  }
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min, sec);
  // Reject nonexistent local clock times during a spring-forward transition.
  if (d.getHours() !== h || d.getMinutes() !== min) return null;
  return { date, minute: h * 60 + min + sec / 60, stamp: d.getTime() };
}
export function importBusyCalendar(text: string): {
  blocks: BusyBlock[];
  warnings: string[];
} {
  if (new TextEncoder().encode(text).length > 2_000_000)
    throw new Error("Calendar exceeds the 2 MB local import limit.");
  if (!/^BEGIN:VCALENDAR\s*$/im.test(text))
    throw new Error("Choose a valid .ics calendar.");
  const normalized = text.replace(/\r?\n[ \t]/g, ""),
    events = [...normalized.matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)END:VEVENT/g)];
  const blocks: BusyBlock[] = [],
    warnings = new Set<string>();
  if (events.length > 5000)
    throw new Error("Calendar exceeds the 5,000-event limit.");
  for (const [index, event] of events.entries()) {
    const lines = event[1].split(/\r?\n/),
      get = (name: string) =>
        lines.find((l) => new RegExp(`^${name}(?:;|:)`, "i").test(l));
    if (get("RRULE") || get("RDATE") || get("EXDATE") || get("RECURRENCE-ID")) {
      warnings.add(
        "Recurring events and recurrence exceptions were skipped. Export individual occurrences to import them.",
      );
      continue;
    }
    if (
      /^STATUS:CANCELLED$/im.test(event[1]) ||
      /^TRANSP:TRANSPARENT$/im.test(event[1])
    )
      continue;
    const fromLine = get("DTSTART"),
      endLine = get("DTEND"),
      from = fromLine ? parseTime(fromLine) : null,
      to = endLine ? parseTime(endLine) : null;
    if (!from || (endLine && !to)) {
      warnings.add(
        "An event with an unsupported or invalid date/time was skipped. TZID timezones are unsupported; use UTC (Z), floating local times, or all-day dates.",
      );
      continue;
    }
    if (get("DURATION") && !to) {
      warnings.add(
        "Events using DURATION without DTEND were skipped; export explicit end times.",
      );
      continue;
    }
    if (
      from.minute !== undefined &&
      (!to || to.minute === undefined || to.stamp! <= from.stamp!)
    ) {
      warnings.add("Timed events without a valid end time were skipped.");
      continue;
    }
    if (from.minute === undefined && to?.minute !== undefined) {
      warnings.add("An event mixing all-day and timed dates was skipped.");
      continue;
    }
    let last = to?.date ?? addCivilDays(from.date, 1);
    if (
      last < from.date ||
      (last === from.date && from.minute === undefined) ||
      (civilDay(last)! - civilDay(from.date)!) / 86400000 > 366
    ) {
      warnings.add(
        "Invalid or longer-than-one-year event ranges were skipped.",
      );
      continue;
    }
    const title = (get("SUMMARY")?.split(":").slice(1).join(":") || "Busy")
      .replace(/\\[nN]/g, " ")
      .replace(/\\([,;\\])/g, "$1")
      .slice(0, 300);
    const uid = get("UID")?.split(":").slice(1).join(":") || `event-${index}`;
    if (uid.length > 450) {
      warnings.add("An event with an excessively long identifier was skipped.");
      continue;
    }
    for (let date = from.date; date <= last; date = addCivilDays(date, 1)) {
      if (date === last && (to?.minute === undefined || to.minute === 0)) break;
      const startMin =
        from.minute === undefined
          ? undefined
          : date === from.date
            ? from.minute
            : 0;
      const endMin =
        from.minute === undefined
          ? undefined
          : date === last
            ? to!.minute!
            : 1440;
      if (startMin !== undefined && endMin! <= startMin) continue;
      blocks.push({
        id: `${uid}:${date}`,
        date,
        title,
        ...(startMin === undefined ? {} : { startMin, endMin }),
      });
    }
  }
  if (!events.length) warnings.add("No supported events found.");
  return {
    blocks: [...new Map(blocks.map((b) => [b.id, b])).values()],
    warnings: [...warnings],
  };
}
