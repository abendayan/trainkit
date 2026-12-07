import {normalizeExplPlanDistances} from "../../lib/explDistance";
import { recordPlanDecision, recordPlanUndo } from "../../coaching/journal";
import type {
  AppState,
  ScheduledSession,
  SessionOverride,
  Sport,
  PlanDefinition,
  PlanTemplate,
} from "../../types";
import { buildSchedule, civilDay, dateString } from "../../lib/planner";
import type {JournalEvidence} from "../../coaching/journal";
import { plans } from "../../data/plans";
import { getWeekStart } from "../../lib/week";

const DAY = 86400000;
export const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const sports: Sport[] = ["run", "bike", "swim"];
export interface DayAvailability {
  minutes: number;
  preferredStart: string;
}
export interface BusyBlock {
  id: string;
  date: string;
  title: string;
  startMin?: number;
  endMin?: number;
}
export interface OverridePatch {
  sessionId: string;
  date?: string;
  title?: string;
  before?: SessionOverride;
  after: SessionOverride;
}
export interface AlternativeReference {
  planId: string;
  templateId: string;
}
export interface AlternativePatch {
  sessionId: string;
  date: string;
  title: string;
  before?: AlternativeReference;
  after: AlternativeReference;
}
export interface AdaptiveDecisionMetadata {version:1;key:string;kind:"move"|"swap"|"skip"}
export interface Adaptation {
  id: string;
  createdAt: string;
  week: string;
  reason: string;
  decision: "accepted" | "declined" | "undone";
  adaptive?: AdaptiveDecisionMetadata;
  patches: OverridePatch[];
  alternativePatches?: AlternativePatch[];
}
export interface PlanningState {
  days: DayAvailability[];
  overhead: Record<Sport, { setup: number; travel: number }>;
  poolDays: number[];
  restDays: number[];
  unavailable: { id: string; start: string; end: string; reason: string }[];
  primaryGoal: string;
  primarySport: Sport;
  supportSports: Sport[];
  sessionTimes: Record<string, string>;
  sessionEffort: Record<string, "easy" | "moderate" | "hard" | "unknown">;
  busy: BusyBlock[];
  history: Adaptation[];
  alternatives?: Record<string, AlternativeReference>;
}
export interface Proposal {
  week: string;
  reason: string;
  patches: OverridePatch[];
  alternativePatches?: AlternativePatch[];
  notes: string[];
  evidence?: JournalEvidence[];
  adaptive?: AdaptiveDecisionMetadata;
}
export type AdaptationAction =
  | "cap"
  | "travel"
  | "missed"
  | "return"
  | "recovery";
export const addCivilDays = (day: string, n: number) =>
  dateString(civilDay(day)! + n * DAY);
export const weekStart = getWeekStart;
export function defaultPlanning(state: AppState): PlanningState {
  return {
    days: weekdays.map((_, i) => ({
      minutes: state.profile.daysAvailable.includes(i) ? 60 : 0,
      preferredStart: "",
    })),
    overhead: {
      run: { setup: 0, travel: 0 },
      bike: { setup: 0, travel: 0 },
      swim: { setup: 0, travel: 0 },
    },
    poolDays: [0, 1, 2, 3, 4, 5, 6],
    restDays: [],
    unavailable: [],
    primaryGoal: "",
    primarySport: "run",
    supportSports: ["bike", "swim"],
    sessionTimes: {},
    sessionEffort: {},
    busy: [],
    history: [],
  };
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, max = 1440) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const text = (v: unknown, max = 1000, min = 0): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max;
const choice = (v: unknown, values: readonly string[]) =>
  typeof v === "string" && values.includes(v);
const time = (v: unknown) =>
  typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" && civilDay(v) !== null;
const dayList = (v: unknown) =>
  Array.isArray(v) &&
  v.length <= 7 &&
  new Set(v).size === v.length &&
  v.every((d) => Number.isInteger(d) && d >= 0 && d < 7);
const list = (
  v: unknown,
  max: number,
  test: (v: Record<string, unknown>) => boolean,
): boolean =>
  Array.isArray(v) && v.length <= max && v.every((x) => object(x) && test(x));
const dictionary = (v: unknown, test: (v: unknown) => boolean) =>
  object(v) &&
  Object.keys(v).length <= 10000 &&
  Object.entries(v).every(([k, x]) => text(k, 500, 1) && test(x));
function validOverride(v: unknown): boolean {
  return (
    object(v) &&
    Object.keys(v).every((k) =>
      ["date", "status", "durationMin"].includes(k),
    ) &&
    (v.date === undefined || date(v.date)) &&
    (v.status === undefined ||
      choice(v.status, ["planned", "done", "skipped"])) &&
    (v.durationMin === undefined ||
      (num(v.durationMin, 10080) && Number(v.durationMin) > 0))
  );
}
function validAlternative(v: unknown): v is AlternativeReference {
  return object(v) && text(v.planId, 200, 1) && text(v.templateId, 200, 1);
}
function validAlternativePatch(p: Record<string, unknown>) {
  return (
    text(p.sessionId, 500, 1) &&
    date(p.date) &&
    text(p.title, 1000) &&
    (p.before === undefined || validAlternative(p.before)) &&
    validAlternative(p.after)
  );
}
export function validatePlanning(value: unknown): value is PlanningState {
  if (!object(value)) return false;
  const p = value;
  return (
    Array.isArray(p.days) &&
    p.days.length === 7 &&
    p.days.every(
      (d) =>
        object(d) &&
        num(d.minutes) &&
        (d.preferredStart === "" || time(d.preferredStart)),
    ) &&
    object(p.overhead) &&
    sports.every(
      (s) =>
        object(p.overhead) &&
        object(p.overhead[s]) &&
        num(p.overhead[s].setup) &&
        num(p.overhead[s].travel),
    ) &&
    dayList(p.poolDays) &&
    dayList(p.restDays) &&
    text(p.primaryGoal, 500) &&
    choice(p.primarySport, sports) &&
    Array.isArray(p.supportSports) &&
    p.supportSports.length <= 2 &&
    new Set(p.supportSports).size === p.supportSports.length &&
    p.supportSports.every((s) => choice(s, sports) && s !== p.primarySport) &&
    list(
      p.unavailable,
      1000,
      (r) =>
        text(r.id, 200, 1) &&
        date(r.start) &&
        date(r.end) &&
        r.start <= r.end &&
        text(r.reason, 500),
    ) &&
    dictionary(p.sessionTimes, time) &&
    dictionary(p.sessionEffort, (e) =>
      choice(e, ["easy", "moderate", "hard", "unknown"]),
    ) &&
    list(
      p.busy,
      10000,
      (b) =>
        text(b.id, 500, 1) &&
        date(b.date) &&
        text(b.title, 500) &&
        ((b.startMin === undefined && b.endMin === undefined) ||
          (num(b.startMin, 1439.999) &&
            num(b.endMin) &&
            Number(b.endMin) > Number(b.startMin))),
    ) &&
    (p.alternatives === undefined ||
      dictionary(p.alternatives, validAlternative)) &&
    list(
      p.history,
      1000,
      (h) =>
        text(h.id, 200, 1) &&
        text(h.createdAt, 100, 1) &&
        Number.isFinite(Date.parse(h.createdAt)) &&
        date(h.week) &&
        text(h.reason, 1000) &&
        choice(h.decision, ["accepted", "declined", "undone"]) &&
        (h.adaptive===undefined||object(h.adaptive)&&h.adaptive.version===1&&text(h.adaptive.key,100,1)&&choice(h.adaptive.kind,["move","swap","skip"])) &&
        list(
          h.patches,
          10000,
          (patch) =>
            text(patch.sessionId, 500, 1) &&
            (patch.date === undefined || date(patch.date)) &&
            (patch.title === undefined || text(patch.title, 1000)) &&
            (patch.before === undefined || validOverride(patch.before)) &&
            validOverride(patch.after),
        ) &&
        (h.alternativePatches === undefined ||
          list(h.alternativePatches, 10000, validAlternativePatch)),
    )
  );
}
export function planningFor(state: AppState): PlanningState {
  const p = (state as AppState & { planning?: PlanningState }).planning;
  return p && validatePlanning(p) ? p : defaultPlanning(state);
}
export function withPlanning(
  state: AppState,
  planning: PlanningState,
): AppState {
  return { ...state, planning } as AppState;
}
export function startMinutes(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
export function knownSessionMinutes(
  s: ScheduledSession,
  p: PlanningState,
): number {
  return (
    (s.durationMin ?? 0) +
    p.overhead[s.sport].setup +
    p.overhead[s.sport].travel
  );
}
export function sessionMinutes(
  s: ScheduledSession,
  p: PlanningState,
): number | undefined {
  return s.durationMin === undefined
    ? undefined
    : s.durationMin + p.overhead[s.sport].setup + p.overhead[s.sport].travel;
}
export function conflicts(
  schedule: ScheduledSession[],
  p: PlanningState,
  start: string,
  strength: { date: string; durationMin: number; status: string }[] = [],
): {
  date: string;
  messages: string[];
  knownMinutes: number;
  unknown: number;
  sessions: ScheduledSession[];
}[] {
  const active = schedule.filter(
    (s) => s.status === "planned" && !s.beforeContinuation,
  );
  return Array.from({ length: 7 }, (_, i) => {
    const date = addCivilDays(start, i),
      day = new Date(civilDay(date)!).getUTCDay(),
      sessions = active.filter((s) => s.date === date);
    const strengthToday = strength.filter(
      (s) => s.status === "planned" && s.date === date,
    );
    const knownMinutes =
        sessions.reduce((n, s) => n + knownSessionMinutes(s, p), 0) +
        strengthToday.reduce((n, s) => n + s.durationMin, 0),
      unknown = sessions.filter((s) => s.durationMin === undefined).length;
    const messages: string[] = [];
    if (
      sessions.some(
        (s) =>
          p.alternatives?.[s.id] && !s.title.startsWith("Your substitution ·"),
      )
    )
      messages.push(
        "A saved substitution is unavailable or protected; the original prescription is shown. Review its decision history.",
      );
    if (strengthToday.length)
      messages.push(
        `${strengthToday.reduce((n, s) => n + s.durationMin, 0)} min planned strength included in time budget; strength timing is unconfirmed.`,
      );
    if ((sessions.length || strengthToday.length) && p.restDays.includes(day))
      messages.push("Protected rest day has a session.");
    if (
      (sessions.length || strengthToday.length) &&
      p.unavailable.some((r) => date >= r.start && date <= r.end)
    )
      messages.push("Session falls in an unavailable date range.");
    if (sessions.some((s) => s.sport === "swim") && !p.poolDays.includes(day))
      messages.push("Pool access is unavailable.");
    if (knownMinutes > p.days[day].minutes)
      messages.push(
        `Known time exceeds availability by ${Number((knownMinutes - p.days[day].minutes).toFixed(1))} min.`,
      );
    if (unknown)
      messages.push(
        `${unknown} session duration${unknown === 1 ? " is" : "s are"} unknown; time fit is unverified.`,
      );
    const windows = sessions.map((s) => {
      const t = p.sessionTimes[s.id];
      const total = sessionMinutes(s, p);
      return {
        s,
        start: t
          ? startMinutes(t) -
            p.overhead[s.sport].setup -
            p.overhead[s.sport].travel / 2
          : undefined,
        end:
          t && total !== undefined
            ? startMinutes(t) + s.durationMin! + p.overhead[s.sport].travel / 2
            : undefined,
      };
    });
    for (const w of windows) {
      if (w.start === undefined) {
        if (p.busy.some((b) => b.date === date))
          messages.push(
            `${w.s.title}: no confirmed start time; calendar overlap unverified.`,
          );
        continue;
      }
      if (w.start < 0 || (w.end !== undefined && w.end > 1440))
        messages.push(`${w.s.title}: booking extends outside this day.`);
      for (const b of p.busy.filter((b) => b.date === date)) {
        if (
          b.startMin === undefined ||
          (w.end !== undefined && w.start < b.endMin! && w.end > b.startMin)
        )
          messages.push(`${w.s.title}: conflicts with ${b.title}.`);
        else if (w.end === undefined)
          messages.push(
            `${w.s.title}: unknown end time; overlap with ${b.title} is unverified.`,
          );
      }
    }
    for (let a = 0; a < windows.length; a++)
      for (let b = a + 1; b < windows.length; b++) {
        const x = windows[a],
          y = windows[b];
        if (
          x.start === undefined ||
          y.start === undefined ||
          x.end === undefined ||
          y.end === undefined
        )
          messages.push("Multiple sessions: timing overlap is unverified.");
        else if (x.start < y.end && y.start < x.end)
          messages.push(`${x.s.title} overlaps ${y.s.title}.`);
      }
    for (const s of sessions.filter((s) => p.sessionEffort[s.id] === "hard"))
      if (
        active.some(
          (other) =>
            other.id !== s.id &&
            p.sessionEffort[other.id] === "hard" &&
            Math.abs(civilDay(other.date)! - civilDay(s.date)!) <= DAY,
        )
      )
        messages.push(
          "User-marked hard sessions occur on the same or adjacent days. Review spacing; this is a conservative planning flag, not a recovery assessment.",
        );
    return {
      date,
      messages: [...new Set(messages)],
      knownMinutes,
      unknown,
      sessions,
    };
  });
}
function protectedSession(state: AppState, s: ScheduledSession): boolean {
  if (
    s.beforeContinuation ||
    s.progression === "skills" ||
    s.status !== "planned" ||
    state.overrides[s.id]?.status === "done" ||
    state.insights?.matches.some(m=>m.sessionId===s.id)
  )
    return true;
  const enrollment = state.enrollments.find((e) => e.id === s.enrollmentId);
  const plan = [...plans, ...(state.personalPlans ?? [])].find(
    (p) => p.id === enrollment?.planId,
  );
  if (
    plan?.calendarMode === "fixed" &&
    (s.week - 1) * 7 + (s.dayOffset ?? -1) ===
      (plan.goalDayOffset ?? (plan.totalDays ?? 0) - 1)
  )
    return true;
  return /\b(race|event|time trial|test day|brick)\b/i.test(s.title);
}
export function makeProposal(
  state: AppState,
  schedule: ScheduledSession[],
  p: PlanningState,
  week: string,
  action: AdaptationAction,
  cap: number,
  selectedId?: string,
  today?: string,
): Proposal {
  week = weekStart(week, state.profile.weekStartsOn ?? 1);
  const end = addCivilDays(week, 6),
    candidates = schedule.filter(
      (s) =>
        s.date >= week &&
        s.date <= end &&
        (!today || action === "missed" || s.date >= today) &&
        !protectedSession(state, s),
    );
  const notes = [
    "Source workouts, skill progression, goal dates and completed history are preserved. Skips do not create catch-up workouts.",
  ];
  let selected: ScheduledSession[] = [];
  if (action === "cap") {
    let total = candidates.reduce((n, s) => n + knownSessionMinutes(s, p), 0);
    const protectedMinutes = schedule
      .filter(
        (s) =>
          s.status === "planned" &&
          !s.beforeContinuation &&
          s.date >= week &&
          s.date <= end &&
          !candidates.some((c) => c.id === s.id),
      )
      .reduce((n, s) => n + knownSessionMinutes(s, p), 0);
    const athlete = (
      state as AppState & {
        athlete?: {
          strength?: { date: string; durationMin: number; status: string }[];
        };
      }
    ).athlete;
    const strengthMinutes = (athlete?.strength ?? [])
      .filter((s) => s.status === "planned" && s.date >= week && s.date <= end)
      .reduce((n, s) => n + s.durationMin, 0);
    total += protectedMinutes + strengthMinutes;
    if (strengthMinutes)
      notes.push(
        `${strengthMinutes} min planned strength remains in the budget; review strength in Athlete toolkit.`,
      );
    const support = candidates
      .filter(
        (s) => p.supportSports.includes(s.sport) && s.durationMin !== undefined,
      )
      .sort((a, b) => sessionMinutes(b, p)! - sessionMinutes(a, p)!);
    for (const s of support)
      if (total > cap) {
        selected.push(s);
        total -= sessionMinutes(s, p)!;
      }
    if (total > cap)
      notes.push(
        `Remaining known time (${total} min) still exceeds the cap. Primary and protected sessions need manual review.`,
      );
    if (
      schedule.some(
        (s) =>
          s.status === "planned" &&
          !s.beforeContinuation &&
          s.date >= week &&
          s.date <= end &&
          s.durationMin === undefined,
      )
    )
      notes.push(
        "Unknown durations remain unverified; this proposal cannot guarantee the cap.",
      );
  } else if (action === "travel")
    selected = candidates.filter((s) =>
      p.unavailable.some((r) => s.date >= r.start && s.date <= r.end),
    );
  else selected = candidates.filter((s) => s.id === selectedId);
  const reasons = {
    cap: `Busy week: ${cap} min weekly cap`,
    travel: "Travel / unavailable dates",
    missed: "Missed session: explicitly record a skip",
    return: "Return after a break: optional session skip",
    recovery: "Recovery context: optional session skip",
  };
  if (!selected.length)
    notes.push(
      "No eligible change selected. Skill lessons, goal sessions, completed sessions and past sessions are excluded; use their existing review controls.",
    );
  return {
    week,
    reason: reasons[action],
    notes,
    patches: selected.map((s) => ({
      sessionId: s.id,
      date: s.date,
      title: s.title,
      before: state.overrides[s.id] ? { ...state.overrides[s.id] } : undefined,
      after: { ...state.overrides[s.id], status: "skipped" },
    })),
  };
}
export function decideProposal(
  state: AppState,
  proposal: Proposal,
  decision: "accepted" | "declined",
): AppState {
  const p = planningFor(state),
    overrides = { ...state.overrides },
    alternatives = { ...p.alternatives };
  if (decision === "accepted")
    for (const patch of proposal.patches) {
      if(state.insights?.matches.some(m=>m.sessionId===patch.sessionId))throw new Error("A recording is linked to this session. Review its match before changing the plan.");
      if (
        JSON.stringify(overrides[patch.sessionId]) !==
        JSON.stringify(patch.before)
      )
        throw new Error(
          "A session changed since this preview. Generate a fresh proposal.",
        );
      overrides[patch.sessionId] = { ...patch.after };
    }
  if (decision === "accepted")
    for (const patch of proposal.alternativePatches ?? []) {
      if(state.insights?.matches.some(m=>m.sessionId===patch.sessionId))throw new Error("A recording is linked to this session. Review its match before changing the plan.");
      if (
        state.overrides[patch.sessionId]?.status === "done" ||
        state.overrides[patch.sessionId]?.status === "skipped"
      )
        throw new Error(
          "A session status changed since this preview. Generate a fresh proposal.",
        );
      if (!sameAlternative(alternatives[patch.sessionId], patch.before))
        throw new Error(
          "A substitution changed since this preview. Generate a fresh proposal.",
        );
      alternatives[patch.sessionId] = { ...patch.after };
    }
  const now = new Date();
  const record: Adaptation = {
    id: crypto.randomUUID(),
    createdAt: now.toISOString(),
    week: proposal.week,
    reason: proposal.reason,
    decision,
    ...(proposal.adaptive?{adaptive:{...proposal.adaptive}}:{}),
    patches: proposal.patches,
    ...(proposal.alternativePatches ? { alternativePatches: proposal.alternativePatches } : {}),
  };
  const next = withPlanning(
    { ...state, overrides },
    { ...p, alternatives, history: [record, ...p.history].slice(0, 1000) },
  );
  return recordPlanDecision(next, record, proposal, now);
}
export function undoAdaptation(
  state: AppState,
  id: string,
  today?:string,
): { state: AppState; restored: number; preserved: number } {
  const p = planningFor(state),
    record = p.history.find((h) => h.id === id),
    overrides = { ...state.overrides },
    alternatives = { ...p.alternatives };
  let restored = 0,
    preserved = 0;
  if (!record || record.decision !== "accepted")
    return { state, restored, preserved };
  if(record.adaptive){
    // A move/swap is one atomic calendar decision. Never partly undo a
    // swap or restore a booking into completed/linked work or a new conflict.
    const local=new Date();
    const currentDay=today??local.getFullYear()+"-"+String(local.getMonth()+1).padStart(2,"0")+"-"+String(local.getDate()).padStart(2,"0");
    const changes=record.patches;
    const cannot=()=>({state,restored:0,preserved:changes.length});
    if(changes.some(p=>state.insights?.matches.some(m=>m.sessionId===p.sessionId)||state.overrides[p.sessionId]?.status==="done"))return cannot();
    for(const patch of changes){
      const current=overrides[patch.sessionId];
      const fields=(["date","durationMin","status"] as const).filter(k=>patch.before?.[k]!==patch.after[k]);
      if(!fields.length||fields.some(k=>current?.[k]!==patch.after[k]))return cannot();
      const next={...current};
      for(const field of fields){
        if(patch.before?.[field]===undefined)delete next[field];
        else if(field==="date")next.date=patch.before.date;
        else if(field==="durationMin")next.durationMin=patch.before.durationMin;
        else next.status=patch.before.status;
      }
      if(Object.keys(next).length)overrides[patch.sessionId]=next;else delete overrides[patch.sessionId];
    }
    if(record.adaptive.kind!=="skip"){
      const restoredSchedule=applyAlternatives(buildSchedule(state.enrollments,overrides,state.personalPlans),p,state.personalPlans);
      const ids=new Set(changes.map(c=>c.sessionId));
      for(const patch of changes){
        const session=restoredSchedule.find(s=>s.id===patch.sessionId);
        if(!session||session.date<currentDay||session.status!=="planned"||session.beforeContinuation||session.date!==(patch.before?.date??patch.date)||
           restoredSchedule.some(s=>s.id!==session.id&&s.date===session.date&&s.status!=="skipped"&&!s.beforeContinuation)||
           state.workouts.some(w=>w.date===session.date&&w.date<=currentDay)||
           (state.athlete?.strength??[]).some(s=>s.date===session.date&&s.status!=="skipped"))return cannot();
        if(conflicts(restoredSchedule,p,session.date,state.athlete?.strength)[0].messages.length)return cannot();
        const later=restoredSchedule.some(s=>!ids.has(s.id)&&s.enrollmentId===session.enrollmentId&&s.status!=="skipped"&&!s.beforeContinuation&&
          (s.week<session.week&&s.date>=session.date||s.week>session.week&&s.date<=session.date));
        if(later)return cannot();
      }
    }
    return {state:recordPlanUndo(withPlanning({...state,overrides},{...p,history:p.history.map(h=>h.id===id?{...h,decision:"undone"}:h)}),record,changes.length,0),restored:changes.length,preserved:0};
  }
  for (const patch of record.patches) {
    const current = overrides[patch.sessionId];
    // Undo only the field changed by this feature, preserving later date/duration edits.
    if (!state.insights?.matches.some(m=>m.sessionId===patch.sessionId) && current?.status === patch.after.status) {
      const next = { ...current };
      if (patch.before?.status === undefined) delete next.status;
      else next.status = patch.before.status;
      if (Object.keys(next).length) overrides[patch.sessionId] = next;
      else delete overrides[patch.sessionId];
      restored++;
    } else preserved++;
  }
  for (const patch of record.alternativePatches ?? []) {
    const status = state.overrides[patch.sessionId]?.status;
    if (
      status !== "done" &&
      status !== "skipped" &&
      !state.insights?.matches.some(m=>m.sessionId===patch.sessionId) &&
      sameAlternative(alternatives[patch.sessionId], patch.after)
    ) {
      if (patch.before) alternatives[patch.sessionId] = { ...patch.before };
      else delete alternatives[patch.sessionId];
      restored++;
    } else preserved++;
  }
  return {
    state: recordPlanUndo(withPlanning(
      { ...state, overrides },
      {
        ...p,
        alternatives,
        history: p.history.map((h) =>
          h.id === id ? { ...h, decision: "undone" } : h,
        ),
      },
    ), record, restored, preserved),
    restored,
    preserved,
  };
}

const unsafeTitle = (title: string) =>
  /\b(race|event|time trial|test day|brick|lesson|qualification)\b/i.test(
    title,
  );
function sourceAlternative(
  reference: AlternativeReference,
  sport: Sport,
  customPlans: PlanDefinition[] = [],
): { plan: PlanDefinition; template: PlanTemplate } | undefined {
  const plan = [...plans, ...customPlans].find(
    (p) => p.id === reference.planId,
  );
  if (
    !plan ||
    plan.mode !== "embedded" ||
    plan.progression === "skills" ||
    plan.multiSport
  )
    return;
  const template = normalizeExplPlanDistances(plan).sessions.find((t) => t.id === reference.templateId);
  if (
    !template ||
    (template.sport ?? plan.sport) !== sport ||
    unsafeTitle(template.title) ||
    template.durationMin === undefined ||
    template.durationMin <= 0
  )
    return;
  if (
    plan.calendarMode === "fixed" &&
    (template.week - 1) * 7 + (template.dayOffset ?? -1) ===
      (plan.goalDayOffset ?? (plan.totalDays ?? 0) - 1)
  )
    return;
  return { plan, template };
}
const sameAlternative = (
  a: AlternativeReference | undefined,
  b: AlternativeReference | undefined,
) => a?.planId === b?.planId && a?.templateId === b?.templateId;
export function alternativeOptions(
  session: ScheduledSession,
  p: PlanningState,
  totalMinutes: number,
  customPlans: PlanDefinition[] = [],
): {
  reference: AlternativeReference;
  plan: PlanDefinition;
  template: PlanTemplate;
  totalMinutes: number;
}[] {
  if (
    session.status !== "planned" ||
    session.beforeContinuation ||
    session.progression === "skills" ||
    unsafeTitle(session.title)
  )
    return [];
  const overhead =
    p.overhead[session.sport].setup + p.overhead[session.sport].travel;
  return [...plans, ...customPlans].map(normalizeExplPlanDistances)
    .flatMap((plan) =>
      plan.sessions.map((template) => ({
        plan,
        template,
        reference: { planId: plan.id, templateId: template.id },
        totalMinutes: (template.durationMin ?? Infinity) + overhead,
      })),
    )
    .filter(
      (item) =>
        item.totalMinutes <= totalMinutes &&
        !!sourceAlternative(item.reference, session.sport, customPlans),
    )
    .sort(
      (a, b) =>
        b.totalMinutes - a.totalMinutes ||
        a.template.id.localeCompare(b.template.id),
    );
}
/** Presentation override only: original template id, enrolment and calendar position remain intact. */
export function applyAlternatives(
  schedule: ScheduledSession[],
  p: PlanningState | undefined,
  customPlans: PlanDefinition[] = [],
): ScheduledSession[] {
  if (!p?.alternatives) return schedule;
  return schedule.map((s) => {
    const reference = p.alternatives?.[s.id];
    if (!reference || s.progression === "skills" || unsafeTitle(s.title))
      return s;
    const candidate = sourceAlternative(reference, s.sport, customPlans);
    const originalPlan = [...plans, ...customPlans].find((plan) =>
      plan.sessions.some((t) => t.id === s.templateId),
    );
    if (
      originalPlan?.multiSport ||
      (originalPlan?.calendarMode === "fixed" &&
        (s.week - 1) * 7 + (s.dayOffset ?? -1) ===
          (originalPlan.goalDayOffset ?? (originalPlan.totalDays ?? 0) - 1))
    )
      return s;
    if (!candidate) return s;
    const { template, plan } = candidate;
    return {
      ...s,
      title: `Your substitution · ${template.title}`,
      detail: `Your substitution from ${plan.title}. Original session: ${s.title}. The original prescription is retained in its source plan.\n\n${template.detail}`,
      durationMin: template.durationMin,
      distanceKm: template.distanceKm,
      sourceUrl: template.sourceUrl,
      prescription: template.prescription,
      substitutionSource: { ...reference },
      modified: true,
    };
  });
}
export function makeAlternativeProposal(
  state: AppState,
  schedule: ScheduledSession[],
  p: PlanningState,
  sessionId: string,
  reference: AlternativeReference,
  totalMinutes: number,
): Proposal {
  const s = schedule.find((s) => s.id === sessionId);
  if (!s || protectedSession(state, s) || unsafeTitle(s.title))
    throw new Error("Choose an eligible planned standalone session.");
  const enrollment = state.enrollments.find((e) => e.id === s.enrollmentId),
    originalPlan = [...plans, ...(state.personalPlans ?? [])].find(
      (plan) => plan.id === enrollment?.planId,
    );
  if (originalPlan?.multiSport)
    throw new Error(
      "Linked multisport prescriptions are protected; review them together.",
    );
  if (
    !alternativeOptions(s, p, totalMinutes, state.personalPlans).some((o) =>
      sameAlternative(o.reference, reference),
    )
  )
    throw new Error(
      "Choose a complete source workout that fits the available time including overhead.",
    );
  return {
    week: weekStart(s.date, state.profile.weekStartsOn ?? 1),
    reason: `${totalMinutes}-minute window: explicit source workout substitution`,
    patches: [],
    alternativePatches: [
      {
        sessionId: s.id,
        date: s.date,
        title: s.title,
        before: p.alternatives?.[s.id],
        after: { ...reference },
      },
    ],
    notes: [
      "This is a user-selected workout from a published embedded plan, not a claim of equivalent training stimulus or suitability.",
      "The original plan, session position, goal dates and progression remain unchanged. Review the full alternative and publisher prerequisites before accepting.",
    ],
  };
}
