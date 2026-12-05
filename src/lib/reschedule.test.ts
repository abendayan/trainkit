import { describe, expect, it } from "vitest";
import type { ScheduledSession, SessionOverride } from "../types";
import { buildSchedule, createEnrollment } from "./planner";
import { initialState, parseBackup } from "./storage";
import { previewWeekdaySwap, type DaySwapOptions } from "./reschedule";

const options: DaySwapOptions = {
  fromDay: 2,
  toDay: 1,
  effectiveFrom: "2027-03-08",
  today: "2027-03-08",
  scope: "future",
  keepRaces: true,
};
const session = (
  id: string,
  date: string,
  extra: Partial<ScheduledSession> = {},
): ScheduledSession => ({
  id,
  templateId: id,
  enrollmentId: "enrolled",
  sport: "run",
  date,
  status: "planned",
  week: 1,
  sequence: 1,
  title: "Easy run",
  detail: "Follow the source workout.",
  sourceUrl: "https://example.com/plan",
  durationMin: 40,
  ...extra,
});
describe("weekday and recovery-day changes", () => {
  it("moves recovery days across remaining weeks without changing workouts", () => {
    const schedule = [
      session("one", "2027-03-09"),
      session("two", "2027-03-11"),
      session("three", "2027-03-16"),
    ];
    const before = structuredClone(schedule);
    const preview = previewWeekdaySwap(schedule, "enrolled", options);
    expect(preview.changes.map((c) => [c.id, c.from, c.to])).toEqual([
      ["one", "2027-03-09", "2027-03-08"],
      ["three", "2027-03-16", "2027-03-15"],
    ]);
    expect(preview.warnings).toEqual([]);
    expect(schedule).toEqual(before);
  });
  it("swaps Sunday and Monday inside the same calendar week across DST", () => {
    const preview = previewWeekdaySwap(
      [session("sun", "2027-03-14"), session("mon", "2027-03-08")],
      "enrolled",
      { ...options, fromDay: 0, toDay: 1, scope: "week" },
    );
    expect(preview.changes.map((c) => [c.id, c.to])).toEqual([
      ["mon", "2027-03-14"],
      ["sun", "2027-03-08"],
    ]);
  });
  it("pairs Sunday with the following Monday for Sunday weeks without crossing bounds", () => {
    const preview = previewWeekdaySwap([
      session("previous", "2027-03-08"),
      session("sun", "2027-03-14"),
      session("mon", "2027-03-15"),
      session("next", "2027-03-21"),
    ], "enrolled", {
      ...options, fromDay: 0, toDay: 1, weekStartsOn: 0,
      today: "2027-03-14", effectiveFrom: "2027-03-14", scope: "week",
    });
    expect(preview.changes.map((c) => [c.id, c.to])).toEqual([
      ["sun", "2027-03-15"], ["mon", "2027-03-14"],
    ]);
    expect(preview.skippedWeeks).toEqual([]);
  });
  it("protects both sides of Sunday-week swaps with a completed or elapsed Sunday", () => {
    for (const held of [{ status: "done" as const }, {}]) {
      const elapsed = !Object.keys(held).length;
      const preview = previewWeekdaySwap([
        session("sun", "2027-03-14", held), session("mon", "2027-03-15"),
      ], "enrolled", {
        ...options, fromDay: 0, toDay: 1, weekStartsOn: 0,
        today: elapsed ? "2027-03-15" : "2027-03-14",
        effectiveFrom: "2027-03-14", scope: "week",
      });
      expect(preview.changes).toEqual([]);
      expect(preview.skippedWeeks).toEqual(["2027-03-14"]);
    }
  });
  it("supports just this week and applies existing manual date changes", () => {
    const schedule = [
      session("manual-move", "2027-03-09"),
      session("later", "2027-03-16"),
    ];
    expect(
      previewWeekdaySwap(schedule, "enrolled", {
        ...options,
        scope: "week",
      }).changes.map((c) => c.id),
    ).toEqual(["manual-move"]);
  });
  it("leaves past dates and partially elapsed swap weeks alone", () => {
    const preview = previewWeekdaySwap(
      [
        session("past", "2027-03-02"),
        session("partial", "2027-03-11"),
        session("later", "2027-03-18"),
      ],
      "enrolled",
      {
        ...options,
        fromDay: 4,
        toDay: 2,
        effectiveFrom: "2027-03-01",
        today: "2027-03-10",
      },
    );
    expect(preview.skippedWeeks).toEqual(["2027-03-08"]);
    expect(preview.changes.map((c) => [c.id, c.to])).toEqual([
      ["later", "2027-03-16"],
    ]);
  });
  it("does not stack moved workouts on completed, skipped or fixed race days", () => {
    for (const held of [
      { status: "done" as const },
      { status: "skipped" as const },
      { title: "5K goal race" },
      { title: "Race Day!" },
      { title: "8K–15K tune-up race" },
    ]) {
      const preview = previewWeekdaySwap(
        [session("held", "2027-03-08", held), session("moving", "2027-03-09")],
        "enrolled",
        options,
      );
      expect(preview.changes).toEqual([]);
      expect(preview.skippedWeeks).toEqual(["2027-03-08"]);
    }
    expect(
      previewWeekdaySwap(
        [session("race", "2027-03-09", { title: "5K goal race" })],
        "enrolled",
        { ...options, keepRaces: false },
      ).changes[0].to,
    ).toBe("2027-03-08");
    expect(
      previewWeekdaySwap(
        [
          session("pace", "2027-03-09", {
            title: "Marathon race-pace workout",
          }),
        ],
        "enrolled",
        options,
      ).changes,
    ).toHaveLength(1);
  });
  it("does not rearrange unverified sessions before a continuation point", () => {
    const preview = previewWeekdaySwap([
      session("earlier", "2027-03-08", { beforeContinuation: true }),
      session("current", "2027-03-09"),
    ], "enrolled", options);
    expect(preview.changes).toEqual([]);
    expect(preview.skippedWeeks).toEqual(["2027-03-08"]);
  });
  it("does not freeze workouts that mention race preparation or goal pace", () => {
    for (const workout of [
      { title: "Goal pace intervals", detail: "Run at goal pace" },
      { title: "Long run", detail: "Practice race nutrition" },
      { title: "Race nutrition practice" },
    ]) {
      expect(
        previewWeekdaySwap(
          [session("workout", "2027-03-09", workout)],
          "enrolled",
          options,
        ).changes,
      ).toHaveLength(1);
    }
  });
  it("warns about new adjacent runs and other programmes without modifying them", () => {
    const schedule = [
      session("move", "2027-03-09"),
      session("fri", "2027-03-12"),
      session("other", "2027-03-11", { enrollmentId: "another" }),
    ];
    const preview = previewWeekdaySwap(schedule, "enrolled", {
      ...options,
      toDay: 4,
    });
    expect(preview.changes.map((c) => c.id)).toEqual(["move"]);
    expect(preview.warnings).toHaveLength(2);
    expect(preview.warnings.join(" ")).toMatch(/back-to-back/);
    expect(preview.warnings.join(" ")).toMatch(/another programme/);
  });
  it("persists through existing overrides and backup without losing time blocks", () => {
    const state = initialState();
    const enrollment = createEnrollment("nhs-c25k", "2027-03-08", [1, 3, 5]);
    state.enrollments.push(enrollment);
    const original = buildSchedule(state.enrollments, {});
    state.overrides[original[0].id] = { durationMin: 42 };
    const schedule = buildSchedule(state.enrollments, state.overrides);
    const preview = previewWeekdaySwap(schedule, enrollment.id, {
      ...options,
      fromDay: 1,
      toDay: 0,
    });
    const next: Record<string, SessionOverride> = { ...state.overrides };
    for (const change of preview.changes)
      next[change.id] = { ...next[change.id], date: change.to };
    state.overrides = next;
    const restored = parseBackup(JSON.stringify(state));
    const moved = buildSchedule(restored.enrollments, restored.overrides);
    expect(moved).toHaveLength(original.length);
    expect(moved.find((s) => s.id === original[0].id)).toMatchObject({
      date: "2027-03-14",
      durationMin: 42,
      modified: true,
    });
    expect(moved.find((s) => s.id === original[0].id)?.detail).toBe(
      original[0].detail,
    );
  });
  it("returns useful validation for unchanged or malformed selections", () => {
    for (const change of [
      { toDay: 2 },
      { fromDay: 7 },
      { effectiveFrom: "2027-02-30" },
    ]) {
      const preview = previewWeekdaySwap([], "enrolled", {
        ...options,
        ...change,
      });
      expect(preview.changes).toEqual([]);
      expect(preview.warnings).not.toHaveLength(0);
    }
  });
});
