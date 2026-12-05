import { describe, expect, it } from "vitest";
import type { AppState, ScheduledSession } from "../../types";
import {
  addCivilDays,
  conflicts,
  decideProposal,
  defaultPlanning,
  makeProposal,
  planningFor,
  undoAdaptation,
  validatePlanning,
  weekStart,
  withPlanning,
} from "./model";
import { exportCalendar, importBusyCalendar } from "./calendar";
const base: AppState = {
  version: 1,
  profile: { name: "A", weeklyBudgetMin: 180, daysAvailable: [1, 2, 3, 4, 5] },
  enrollments: [],
  overrides: {},
  workouts: [],
  dailyMetrics: [],
  checkIns: [],
};
const session = (
  id: string,
  sport: "run" | "bike" | "swim" = "bike",
  date = "2027-03-15",
): ScheduledSession => ({
  id,
  enrollmentId: "e",
  templateId: id,
  week: 1,
  sequence: 1,
  title: "Easy session",
  detail: "Warm up, do the full source session, cool down.",
  sourceUrl: "https://example.com/plan",
  sport,
  date,
  status: "planned",
  durationMin: 40,
});
describe("availability and combined scheduling", () => {
  it("keeps civil weeks intact across DST and year boundaries", () => {
    expect(addCivilDays("2027-03-13", 2)).toBe("2027-03-15");
    expect(addCivilDays("2027-11-06", 2)).toBe("2027-11-08");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });
  it("groups Sunday reviews and proposals without changing source weeks or dates", () => {
    const state = { ...base, profile: { ...base.profile, weekStartsOn: 0 as const } };
    const p = defaultPlanning(state);
    const schedule = [
      session("before", "bike", "2027-03-13"),
      session("sun", "bike", "2027-03-14"),
      session("sat", "bike", "2027-03-20"),
      session("after", "bike", "2027-03-21"),
    ];
    const before = structuredClone(schedule);
    const start = weekStart("2027-03-15", state.profile.weekStartsOn);
    expect(start).toBe("2027-03-14");
    const days = conflicts(schedule, p, start);
    expect(days.map((d) => d.date)).toEqual([
      "2027-03-14", "2027-03-15", "2027-03-16", "2027-03-17",
      "2027-03-18", "2027-03-19", "2027-03-20",
    ]);
    expect(days.reduce((n, d) => n + d.knownMinutes, 0)).toBe(80);
    const proposal = makeProposal(state, schedule, p, "2027-03-15", "cap", 0);
    expect(proposal.week).toBe(start);
    expect(proposal.patches.map((patch) => patch.sessionId)).toEqual(["sun", "sat"]);
    expect(schedule).toEqual(before);
  });
  it("keeps unverified pre-continuation sessions out of active budgets, proposals and calendar export", () => {
    const p = defaultPlanning(base);
    const earlier = { ...session("earlier"), beforeContinuation: true };
    const current = session("current");
    const schedule = [earlier, current];
    expect(conflicts(schedule, p, "2027-03-15")[0].knownMinutes).toBe(40);
    expect(makeProposal(base, schedule, p, "2027-03-15", "cap", 0).patches.map((v) => v.sessionId)).toEqual(["current"]);
    const exported = exportCalendar(schedule, p);
    expect(exported).not.toContain("UID:earlier@");
    expect(exported).toContain("UID:current@");
    expect(schedule[0]).toEqual(earlier);
  });
  it("validates planning backups including clocks and nested history", () => {
    const p = defaultPlanning(base);
    expect(validatePlanning(p)).toBe(true);
    expect(validatePlanning({ ...p, sessionTimes: { x: "25:00" } })).toBe(
      false,
    );
    expect(
      validatePlanning({ ...p, days: [{ minutes: -1, preferredStart: "" }] }),
    ).toBe(false);
    expect(
      validatePlanning({
        ...p,
        busy: [{ id: "x", date: "2027-02-30", title: "busy" }],
      }),
    ).toBe(false);
    expect(
      validatePlanning({
        ...p,
        history: [
          {
            id: "h",
            createdAt: new Date().toISOString(),
            week: "2027-03-15",
            reason: "x",
            decision: "accepted",
            patches: [{ sessionId: "s", after: { status: "destroyed" } }],
          },
        ],
      }),
    ).toBe(false);
  });
  it("includes overhead and strength, leaves unknown durations unknown, flags hard spacing", () => {
    const p = defaultPlanning(base);
    p.overhead.bike = { setup: 10, travel: 20 };
    p.restDays = [1];
    p.poolDays = [];
    p.sessionEffort = { a: "hard", b: "hard" };
    const swim = { ...session("c", "swim"), durationMin: undefined };
    const result = conflicts(
      [session("a"), session("b", "run", "2027-03-16"), swim],
      p,
      "2027-03-15",
      [{ date: "2027-03-15", durationMin: 15, status: "planned" }],
    );
    expect(result[0].knownMinutes).toBe(85);
    expect(result[0].unknown).toBe(1);
    expect(result[0].messages.join(" ")).toMatch(
      /Protected rest.*strength|strength.*Protected rest/,
    );
    expect(result[0].messages.join(" ")).toContain("Pool access");
    expect(result[0].messages.join(" ")).toContain(
      "conservative planning flag",
    );
    expect(result[0].messages.join(" ")).toContain("unverified");
  });
  it("distinguishes confirmed calendar collisions from uncertain timing", () => {
    const p = defaultPlanning(base);
    p.busy = [
      {
        id: "b",
        date: "2027-03-15",
        title: "Meeting",
        startMin: 600,
        endMin: 660,
      },
    ];
    expect(
      conflicts([session("a")], p, "2027-03-15")[0].messages.join(" "),
    ).toContain("unverified");
    p.sessionTimes.a = "10:15";
    expect(
      conflicts([session("a")], p, "2027-03-15")[0].messages.join(" "),
    ).toContain("conflicts with Meeting");
  });
});
describe("explicit reversible adaptations", () => {
  it("proposes support skips without changing source or protected history", () => {
    const p = defaultPlanning(base),
      all = [
        session("support"),
        session("primary", "run"),
        { ...session("lesson", "swim"), progression: "skills" as const },
        { ...session("done"), status: "done" as const },
        { ...session("goal"), title: "Race day" },
        { ...session("unknown"), durationMin: undefined },
      ];
    const before = JSON.stringify(all);
    const proposal = makeProposal(base, all, p, "2027-03-15", "cap", 0);
    expect(proposal.patches.map((p) => p.sessionId)).toEqual(["support"]);
    expect(JSON.stringify(all)).toBe(before);
    expect(proposal.notes.join(" ")).toContain("Unknown durations");
    const accepted = decideProposal(
      withPlanning(base, p),
      proposal,
      "accepted",
    );
    expect(accepted.overrides.support).toEqual({ status: "skipped" });
    expect(accepted.enrollments).toBe(base.enrollments);
    expect(accepted.workouts).toBe(base.workouts);
  });
  it("declines without touching overrides, persists history", () => {
    const p = defaultPlanning(base),
      proposal = makeProposal(
        base,
        [session("s")],
        p,
        "2027-03-15",
        "return",
        60,
        "s",
      );
    const declined = decideProposal(base, proposal, "declined");
    expect(declined.overrides).toEqual({});
    expect(planningFor(declined).history[0].decision).toBe("declined");
  });
  it("undo restores skip status while preserving later date/duration and unrelated overrides", () => {
    const p = defaultPlanning(base),
      proposal = makeProposal(
        base,
        [session("s")],
        p,
        "2027-03-15",
        "return",
        60,
        "s",
      );
    const accepted = decideProposal(base, proposal, "accepted"),
      id = planningFor(accepted).history[0].id;
    accepted.overrides.s = {
      ...accepted.overrides.s,
      date: "2027-03-17",
      durationMin: 35,
    };
    accepted.overrides.other = { status: "done" };
    const result = undoAdaptation(accepted, id);
    expect(result.state.overrides.s).toEqual({
      date: "2027-03-17",
      durationMin: 35,
    });
    expect(result.state.overrides.other).toEqual({ status: "done" });
    expect(result.restored).toBe(1);
    expect(planningFor(result.state).history[0].decision).toBe("undone");
  });
  it("undo never overwrites a later completion and prevents stale proposal acceptance", () => {
    const p = defaultPlanning(base),
      proposal = makeProposal(
        base,
        [session("s")],
        p,
        "2027-03-15",
        "missed",
        60,
        "s",
      );
    const accepted = decideProposal(base, proposal, "accepted");
    accepted.overrides.s = { status: "done" };
    expect(
      undoAdaptation(accepted, planningFor(accepted).history[0].id).state
        .overrides.s.status,
    ).toBe("done");
    expect(() => decideProposal(accepted, proposal, "accepted")).toThrow(
      /changed/,
    );
  });
  it("uses only travel dates, never shifts future dates, ignores past except explicit missed", () => {
    const p = defaultPlanning(base);
    p.unavailable = [
      { id: "t", start: "2027-03-15", end: "2027-03-15", reason: "trip" },
    ];
    expect(
      makeProposal(
        base,
        [session("s")],
        p,
        "2027-03-15",
        "travel",
        60,
        undefined,
        "2027-03-16",
      ).patches,
    ).toEqual([]);
    expect(
      makeProposal(
        base,
        [session("s")],
        p,
        "2027-03-15",
        "missed",
        60,
        "s",
        "2027-03-16",
      ).patches[0].after,
    ).toEqual({ status: "skipped" });
  });
});
describe("calendar files", () => {
  it("exports full prescriptions, source links, unknown durations and optional native reminders", () => {
    const p = defaultPlanning(base);
    p.sessionTimes.a = "08:30";
    const data = exportCalendar(
      [session("a"), { ...session("b", "swim"), durationMin: undefined }],
      p,
      true,
    ).replace(/\r\n /g, "");
    expect(data).toContain("DTSTART:20270315T083000");
    expect(data).toContain("DURATION:PT2400S");
    expect(data).toContain("DTSTART;VALUE=DATE:20270315");
    expect(data).toContain("Warm up\\, do the full source session");
    expect(data).toContain("Duration unspecified");
    expect(data).toContain("BEGIN:VALARM");
    expect(data).toContain("https://example.com/plan");
  });
  it("imports exclusive all-day ranges and skips recurrence/TZID with warnings", () => {
    const input =
      "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:one\r\nDTSTART;VALUE=DATE:20270313\r\nDTEND;VALUE=DATE:20270316\r\nSUMMARY:Trip\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270315T090000\r\nDTEND:20270315T100000\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;TZID=Europe/London:20270315T090000\r\nDTEND;TZID=Europe/London:20270315T100000\r\nEND:VEVENT\r\nEND:VCALENDAR";
    const result = importBusyCalendar(input);
    expect(result.blocks.map((b) => b.date)).toEqual([
      "2027-03-13",
      "2027-03-14",
      "2027-03-15",
    ]);
    expect(result.warnings.join(" ")).toContain("Recurring");
    expect(result.warnings.join(" ")).toContain("TZID");
  });
  it("splits floating overnight busy time and rejects incomplete timed events", () => {
    const result = importBusyCalendar(
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:night\nDTSTART:20270315T230000\nDTEND:20270316T010000\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20270315T090000\nEND:VEVENT\nEND:VCALENDAR",
    );
    expect(result.blocks.map((b) => [b.date, b.startMin, b.endMin])).toEqual([
      ["2027-03-15", 1380, 1440],
      ["2027-03-16", 0, 60],
    ]);
    expect(result.warnings.join(" ")).toContain("end time");
  });
  it("folds Unicode exports below 75 octets per content line", () => {
    const data = exportCalendar(
      [{ ...session("a"), detail: "é泳".repeat(100) }],
      defaultPlanning(base),
    );
    expect(
      data.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75),
    ).toBe(true);
  });
});

describe("plan fit, reminders and timezone boundaries", () => {
  it("converts UTC busy time using local DST and rejects nonexistent floating clocks", () => {
    const prior = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const utc = importBusyCalendar(
        "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:dst\nDTSTART:20270314T063000Z\nDTEND:20270314T073000Z\nEND:VEVENT\nEND:VCALENDAR",
      );
      expect(utc.blocks.map((b) => [b.date, b.startMin, b.endMin])).toEqual([
        ["2027-03-14", 90, 210],
      ]);
      const nonexistent = importBusyCalendar(
        "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270314T023000\nDTEND:20270314T040000\nEND:VEVENT\nEND:VCALENDAR",
      );
      expect(nonexistent.blocks).toHaveLength(0);
      expect(nonexistent.warnings).toHaveLength(1);
    } finally {
      if (prior === undefined) delete process.env.TZ;
      else process.env.TZ = prior;
    }
  });
  it("exports Sunday-week reviews on Saturday and leaves workout dates intact", () => {
    const schedule = [
      session("sat", "bike", "2027-01-02"),
      session("sun", "bike", "2027-01-03"),
      session("mon", "bike", "2027-01-04"),
    ];
    const data = exportCalendar(schedule, defaultPlanning(base), false, {
      weeklyReview: true, reviewWeek: "2027-01-04", weekStartsOn: 0,
    }).replace(/\r\n /g, "");
    expect(data.match(/SUMMARY:Trainkit weekly review/g)).toHaveLength(2);
    expect(data).toContain("UID:weekly-review-2026-12-27@trainkit.local");
    expect(data).toContain("UID:weekly-review-2027-01-03@trainkit.local");
    expect(data).toContain("DTSTART:20270102T180000");
    expect(data).toContain("DTSTART:20270109T180000");
    expect(data).toContain("suggests Saturday 18:00");
    for (const day of ["20270102", "20270103", "20270104"])
      expect(data).toContain(`DTSTART;VALUE=DATE:${day}`);
  });
  it("exports only linked planned fuel and includes user-enabled weekly review once per week", () => {
    const options = {
      weeklyReview: true,
      reviewWeek: "2027-03-15",
      fuel: [
        {
          id: "f",
          date: "2027-03-15",
          sessionId: "s",
          kind: "plan" as const,
          foods: "Banana",
          carbsG: 25,
          fluidMl: 500,
          notes: "Pack beforehand",
        },
        {
          id: "actual",
          date: "2027-03-15",
          sessionId: "s",
          kind: "actual" as const,
          foods: "Actual-only",
          notes: "",
        },
        {
          id: "other",
          date: "2027-03-15",
          sessionId: "other",
          kind: "plan" as const,
          foods: "Unlinked food",
          notes: "",
        },
      ],
    };
    const data = exportCalendar(
      [session("s"), session("second")],
      defaultPlanning(base),
      false,
      options,
    ).replace(/\r\n /g, "");
    expect(data).toContain("Banana");
    expect(data).toContain("carbohydrate 25 g");
    expect(data).not.toContain("Actual-only");
    expect(data).not.toContain("Unlinked food");
    expect(data.match(/SUMMARY:Trainkit weekly review/g)).toHaveLength(1);
    expect(data).toContain("DTSTART:20270321T180000");
    expect(data).toContain("BEGIN:VALARM");
    expect(exportCalendar([session("s")], defaultPlanning(base))).not.toContain(
      "weekly review",
    );
  });
});

describe("complete source substitutions", () => {
  const sourcePlan = {
    id: "short-source",
    sport: "bike" as const,
    title: "Published short rides",
    provider: "Publisher",
    weeks: 1,
    sessionsPerWeek: 1,
    summary: "Source",
    prerequisite: "Can ride comfortably",
    sourceUrl: "https://example.com/short",
    sourceNote: "Facts",
    mode: "embedded" as const,
    sessions: [
      {
        id: "short-ride",
        week: 1,
        sequence: 1,
        title: "Short complete ride",
        durationMin: 20,
        distanceKm: 5,
        detail: "Prepare gently 5 min; ride easy 10 min; finish gently 5 min.",
        sourceUrl: "https://example.com/short",
      },
    ],
  };
  it("chooses a full same-sport source workout within time plus overhead; leaves original untouched", async () => {
    const { alternativeOptions, makeAlternativeProposal, applyAlternatives } =
      await import("./model");
    const p = defaultPlanning(base);
    p.overhead.bike = { setup: 5, travel: 5 };
    const original = session("s");
    const state = { ...base, personalPlans: [sourcePlan] };
    expect(
      alternativeOptions(original, p, 29, state.personalPlans).some(
        (o) => o.plan.id === sourcePlan.id,
      ),
    ).toBe(false);
    const option = alternativeOptions(
      original,
      p,
      30,
      state.personalPlans,
    ).find((o) => o.plan.id === sourcePlan.id)!;
    expect(option.totalMinutes).toBe(30);
    const proposal = makeAlternativeProposal(
      state,
      [original],
      p,
      "s",
      option.reference,
      30,
    );
    expect(proposal.patches).toEqual([]);
    const accepted = decideProposal(state, proposal, "accepted"),
      after = applyAlternatives(
        [original],
        planningFor(accepted),
        state.personalPlans,
      )[0];
    expect(after.durationMin).toBe(20);
    expect(after.distanceKm).toBe(5);
    expect(after.id).toBe(original.id);
    expect(after.templateId).toBe(original.templateId);
    expect(after.date).toBe(original.date);
    expect(after.detail).toContain("Your substitution");
    expect(after.detail).toContain(sourcePlan.sessions[0].detail);
    expect(original.durationMin).toBe(40);
    expect(accepted.overrides).toEqual({});
    accepted.overrides.s = { date: "2027-03-18", durationMin: 18 };
    const undone = undoAdaptation(
      accepted,
      planningFor(accepted).history[0].id,
    );
    expect(planningFor(undone.state).alternatives?.s).toBeUndefined();
    expect(undone.state.overrides.s).toEqual({
      date: "2027-03-18",
      durationMin: 18,
    });
    expect(validatePlanning(planningFor(accepted))).toBe(true);
  });
  it("protects bricks, race goals, skills, completed sessions and unsupported guide source", async () => {
    const { alternativeOptions, applyAlternatives, makeAlternativeProposal } =
        await import("./model"),
      p = defaultPlanning(base),
      reference = { planId: sourcePlan.id, templateId: "short-ride" },
      state = { ...base, personalPlans: [sourcePlan] };
    for (const original of [
      { ...session("s"), title: "Bike-run brick" },
      { ...session("s"), title: "Goal race" },
      { ...session("s"), progression: "skills" as const },
      { ...session("s"), status: "done" as const },
    ]) {
      expect(alternativeOptions(original, p, 30, state.personalPlans)).toEqual(
        [],
      );
      if (original.status !== "done")
        expect(
          applyAlternatives(
            [original],
            { ...p, alternatives: { s: reference } },
            state.personalPlans,
          )[0],
        ).toBe(original);
      expect(() =>
        makeAlternativeProposal(state, [original], p, "s", reference, 30),
      ).toThrow();
    }
    const guide = { ...sourcePlan, mode: "guide" as const };
    expect(alternativeOptions(session("s"), p, 30, [guide])).not.toContainEqual(
      expect.objectContaining({ plan: guide }),
    );
  });
  it("does not undo a subsequently changed alternative, or accept a stale substitution preview", async () => {
    const { makeAlternativeProposal } = await import("./model"),
      p = defaultPlanning(base),
      state = { ...base, personalPlans: [sourcePlan] },
      ref = { planId: sourcePlan.id, templateId: "short-ride" },
      proposal = makeAlternativeProposal(
        state,
        [session("s")],
        p,
        "s",
        ref,
        30,
      ),
      accepted = decideProposal(state, proposal, "accepted"),
      history = planningFor(accepted).history[0];
    const changed = withPlanning(accepted, {
      ...planningFor(accepted),
      alternatives: { s: { planId: "another", templateId: "other" } },
    });
    expect(undoAdaptation(changed, history.id).preserved).toBe(1);
    expect(
      planningFor(undoAdaptation(changed, history.id).state).alternatives?.s
        .planId,
    ).toBe("another");
    expect(() => decideProposal(changed, proposal, "accepted")).toThrow(
      /substitution changed/,
    );
  });
  it("retains accepted alternative prescriptions after completion or skipping and protects their history from undo", async () => {
    const { makeAlternativeProposal, applyAlternatives } = await import(
        "./model"
      ),
      p = defaultPlanning(base),
      state = { ...base, personalPlans: [sourcePlan] },
      reference = { planId: sourcePlan.id, templateId: "short-ride" },
      original = session("s"),
      proposal = makeAlternativeProposal(
        state,
        [original],
        p,
        "s",
        reference,
        30,
      ),
      accepted = decideProposal(state, proposal, "accepted"),
      id = planningFor(accepted).history[0].id;
    for (const status of ["done", "skipped"] as const) {
      const finished = { ...accepted, overrides: { s: { status } } },
        effective = applyAlternatives(
          [{ ...original, status }],
          planningFor(finished),
          state.personalPlans,
        )[0];
      expect(effective.durationMin).toBe(20);
      expect(effective.detail).toContain(sourcePlan.sessions[0].detail);
      expect(effective.status).toBe(status);
      expect(effective.substitutionSource).toEqual(reference);
      expect(() =>
        makeAlternativeProposal(
          finished,
          [{ ...original, status }],
          planningFor(finished),
          "s",
          reference,
          30,
        ),
      ).toThrow();
      const undone = undoAdaptation(finished, id);
      expect(undone.restored).toBe(0);
      expect(undone.preserved).toBe(1);
      expect(planningFor(undone.state).alternatives?.s).toEqual(reference);
      expect(undone.state.overrides.s.status).toBe(status);
      expect(
        applyAlternatives(
          [{ ...original, status }],
          planningFor(undone.state),
          state.personalPlans,
        )[0].durationMin,
      ).toBe(20);
      expect(() =>
        decideProposal(
          { ...state, overrides: { s: { status } } },
          proposal,
          "accepted",
        ),
      ).toThrow(/status changed/);
    }
  });
  it("strictly rejects array-shaped enum values and oversized imported fields", () => {
    const p = defaultPlanning(base);
    expect(validatePlanning({ ...p, sessionEffort: { s: ["hard"] } })).toBe(
      false,
    );
    expect(validatePlanning({ ...p, primarySport: ["run"] })).toBe(false);
    expect(validatePlanning({ ...p, primaryGoal: "x".repeat(501) })).toBe(
      false,
    );
    expect(
      validatePlanning({
        ...p,
        busy: Array.from({ length: 10001 }, (_, i) => ({
          id: String(i),
          date: "2027-03-15",
          title: "Busy",
        })),
      }),
    ).toBe(false);
    expect(
      validatePlanning({
        ...p,
        alternatives: { s: { planId: ["p"], templateId: "t" } },
      }),
    ).toBe(false);
  });
  it("reserves round-trip travel on both sides of a confirmed workout", () => {
    const p = defaultPlanning(base);
    p.sessionTimes.s = "10:00";
    p.overhead.bike = { setup: 5, travel: 20 };
    p.busy = [
      {
        id: "after",
        date: "2027-03-15",
        title: "After meeting",
        startMin: 645,
        endMin: 660,
      },
    ];
    expect(
      conflicts([session("s")], p, "2027-03-15")[0].messages.join(" "),
    ).toContain("conflicts with After meeting");
  });
  it("exports full strength prescription with its app-chosen budget and source attribution", () => {
    const result = exportCalendar([], defaultPlanning(base), false, {
      strength: [
        {
          id: "strength",
          date: "2027-03-15",
          durationMin: 25,
          status: "planned",
          routineId: "nhs-foundations",
        },
      ],
    }).replace(/\r\n /g, "");
    expect(result).toContain("SUMMARY:Strength foundations");
    expect(result).toContain("Sit-to-stand");
    expect(result).toContain("Biceps curl");
    expect(result).toContain("App-chosen calendar budget: 25 min");
    expect(result).toContain("Open Government Licence");
    expect(result).toContain("DTSTART;VALUE=DATE:20270315");
  });
});
