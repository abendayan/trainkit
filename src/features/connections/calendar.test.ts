import { describe, expect, it } from "vitest";
import { initialState } from "../../lib/storage";
import {
  calendarRange,
  mergeCalendarBusy,
  normalizeCalendarBusy,
  plannedCalendarEvents,
} from "./calendar";
import { defaultPlanning } from "../planning/model";
const event = (overrides: Record<string, unknown> = {}) => ({
  id: "abc-123",
  start: "2027-03-15T23:00:00Z",
  end: "2027-03-16T01:00:00Z",
  allDay: false,
  ...overrides,
});
describe("native calendar read mapping", () => {
  it("splits busy time over midnight, keeps titles private and has stable occurrence identities", () => {
    const before = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      const blocks = normalizeCalendarBusy(
        [event(), event()],
        "2027-03-15",
        "2027-03-16",
      );
      expect(blocks.map((b) => [b.date, b.startMin, b.endMin])).toEqual([
        ["2027-03-15", 1380, 1440],
        ["2027-03-16", 0, 60],
      ]);
      expect(blocks.every((b) => b.title === "Busy")).toBe(true);
      expect(new Set(blocks.map((b) => b.id)).size).toBe(2);
    } finally {
      process.env.TZ = before;
    }
  });
  it("preserves exclusive all-day ends and clips events to the selected range", () => {
    const before = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      const blocks = normalizeCalendarBusy(
        [
          event({
            start: "2027-03-13T00:00:00Z",
            end: "2027-03-16T00:00:00Z",
            allDay: true,
          }),
        ],
        "2027-03-14",
        "2027-03-20",
      );
      expect(blocks.map((b) => b.date)).toEqual(["2027-03-14", "2027-03-15"]);
      expect(blocks.every((b) => b.startMin === undefined)).toBe(true);
    } finally {
      process.env.TZ = before;
    }
  });
  it("uses local DST boundaries and conservatively reserves an ambiguous fallback day", () => {
    const before = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const spring = normalizeCalendarBusy(
        [
          event({
            start: "2027-03-14T00:00:00-05:00",
            end: "2027-03-15T00:00:00-04:00",
            allDay: true,
          }),
        ],
        "2027-03-14",
        "2027-03-14",
      );
      expect(spring).toEqual([
        {
          id: "native-calendar-abc-123:2027-03-14",
          date: "2027-03-14",
          title: "Busy",
        },
      ]);
      const fall = normalizeCalendarBusy(
        [
          event({
            start: "2027-11-07T01:45:00-04:00",
            end: "2027-11-07T01:15:00-05:00",
          }),
        ],
        "2027-11-07",
        "2027-11-07",
      );
      expect(fall[0].startMin).toBeUndefined();
    } finally {
      process.env.TZ = before;
    }
  });
  it("replaces only native busy blocks in the selected range and rejects invalid input", () => {
    const state = initialState();
    state.planning = {
      ...defaultPlanning(state),
      busy: [
        { id: "ics", date: "2027-03-15", title: "Trip" },
        { id: "native-calendar-old", date: "2027-03-15", title: "Busy" },
        { id: "native-calendar-earlier", date: "2027-03-01", title: "Busy" },
      ],
    };
    const merged = mergeCalendarBusy(state, [], "2027-03-15", "2027-03-16");
    expect(merged.planning?.busy.map((b) => b.id)).toEqual([
      "ics",
      "native-calendar-earlier",
    ]);
    expect(() => calendarRange("2027-02-30", "2027-03-15")).toThrow(/valid/);
    expect(() => calendarRange("2027-03-15", "2029-03-15")).toThrow(/366/);
    expect(() =>
      normalizeCalendarBusy(
        [event({ end: "invalid" })],
        "2027-03-15",
        "2027-03-16",
      ),
    ).toThrow(/Invalid/);
  });
});
describe("reviewed native training event payloads", () => {
  it("uses stable IDs, full source prescriptions and honest all-day placeholders", () => {
    const state = initialState();
    state.personalPlans = [
      {
        id: "personal-native",
        sport: "run",
        title: "My plan",
        provider: "Me",
        weeks: 1,
        sessionsPerWeek: 2,
        summary: "",
        prerequisite: "",
        sourceUrl: "https://example.com",
        sourceNote: "",
        mode: "embedded",
        sessions: [
          {
            id: "known",
            week: 1,
            sequence: 1,
            title: "Steady run",
            durationMin: 30,
            detail: "Warm up, then steady run",
            sourceUrl: "https://example.com/known",
          },
          {
            id: "unknown",
            week: 1,
            sequence: 2,
            title: "Technique",
            detail: "Full technique prescription",
            sourceUrl: "https://example.com/unknown",
          },
        ],
      },
    ];
    state.enrollments = [
      {
        id: "stable-enrollment",
        planId: "personal-native",
        startDate: "2027-03-15",
        trainingDays: [1, 3],
        createdAt: "2027-03-01T12:00:00Z",
      },
    ];
    state.planning = defaultPlanning(state);
    state.planning.sessionTimes["stable-enrollment:known"] = "08:30";
    state.planning.sessionTimes["stable-enrollment:unknown"] = "09:00";
    const events = plannedCalendarEvents(state, "2027-03-15", "2027-03-21");
    expect(events.map((e) => e.id)).toEqual([
      "stable-enrollment:known",
      "stable-enrollment:unknown",
    ]);
    expect(events[0].allDay).toBe(false);
    expect(Date.parse(events[0].end) - Date.parse(events[0].start)).toBe(
      30 * 60000,
    );
    expect(events[0].notes).toContain("Warm up, then steady run");
    expect(events[0].notes).toContain("https://example.com/known");
    expect(events[1].allDay).toBe(true);
    expect(events[1].notes).toContain("Duration unspecified");
    state.overrides["stable-enrollment:known"] = { date: "2027-03-16" };
    expect(
      plannedCalendarEvents(state, "2027-03-15", "2027-03-21").find(
        (e) => e.id === "stable-enrollment:known",
      )?.id,
    ).toBe(events[0].id);
    state.enrollments[0].continueFrom = { templateId: "unknown", date: "2027-03-17" };
    expect(plannedCalendarEvents(state, "2027-03-15", "2027-03-21").map(item => item.id))
      .toEqual(["stable-enrollment:unknown"]);
  });
});
