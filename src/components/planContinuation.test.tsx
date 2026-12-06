import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AppState, PlanDefinition, Workout } from "../types";
import { initialState } from "../lib/storage";
import { buildSchedule } from "../lib/planner";
import { createContinuationEnrollment } from "../lib/planContinuation";
import { emptyInsights } from "../features/insights/model";
import { plans } from "../data/plans";
import PlanContinuationForm from "./PlanContinuationForm";
import PriorHealthReview from "./PriorHealthReview";

const prescription = "Warm up for 10 minutes. Then 4 × 5 minutes steady with 2 minutes easy. Cool down for 10 minutes.";
const plan: PlanDefinition = {
  id: "rendered-continuation", sport: "run", title: "Source running plan", provider: "Source coach",
  weeks: 4, sessionsPerWeek: 3, summary: "Four weeks of source workouts.", prerequisite: "Comfortable running.",
  sourceUrl: "https://example.com/source", sourceNote: "Source prescription", mode: "embedded",
  calendarMode: "fixed", totalDays: 28,
  sessions: Array.from({ length: 12 }, (_, index) => ({
    id: `source-${index + 1}`, week: Math.floor(index / 3) + 1, sequence: index % 3 + 1,
    dayOffset: index % 3 * 2, title: `Source workout ${index + 1}`, durationMin: 40, distanceKm: 6,
    detail: index === 3 ? prescription : `Full prescription for source workout ${index + 1}.`,
    sourceUrl: "https://example.com/source",
  })),
};
function fixture(templateId = "source-4"): AppState {
  return {
    ...initialState(), personalPlans: [plan], insights: emptyInsights(), workouts: [], overrides: {},
    enrollments: [createContinuationEnrollment(plan.id, templateId, "2027-01-20", [], [plan])],
  };
}
const noop = () => {};
const renderForm = (state: AppState) => renderToStaticMarkup(<PlanContinuationForm plan={plan} state={state} enrollment={state.enrollments[0]} onSave={noop} />);
const renderReview = (state: AppState) => renderToStaticMarkup(<PriorHealthReview state={state} enrollment={state.enrollments[0]} schedule={buildSchedule(state.enrollments, state.overrides, state.personalPlans)} onChange={noop} />);
const activity = (id: string, patch: Partial<Workout> = {}): Workout => ({
  id, date: "2027-01-13", sport: "run", durationMin: 37.5, distanceKm: 5.8,
  source: "apple-health", sourceName: "Recorded Watch", intent: "unspecified", ...patch,
});

describe("rendered continuation form", () => {
  it("opens a new weekday plan on a valid future date even on a Saturday", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00"));
    try {
      const plan = plans.find(plan => plan.id === "nhs-c25k")!;
      const markup = renderToStaticMarkup(<PlanContinuationForm plan={plan} state={initialState()} onSave={noop} />);
      expect(markup).toContain('value="2026-12-07"');
      expect(markup).not.toContain("cannot fall on that date");
      expect(markup).not.toContain('type="submit" disabled');
    } finally { vi.useRealTimers(); }
  });

  it("shows the selected full prescription, exact chosen date, source prior count and a bounded calendar preview", () => {
    const state = fixture();
    const markup = renderForm(state);
    const selectedArticle = markup.match(/<article class="continuation-prescription">([\s\S]*?)<\/article>/)?.[1];
    expect(selectedArticle).toContain(prescription);
    expect(selectedArticle).toContain("Week 2 · Workout 1: Source workout 4");
    expect(selectedArticle).not.toContain("<details");
    expect(markup).toContain('type="date" required="" value="2027-01-20"');
    expect(markup).toContain("3 earlier workouts");
    expect(markup).toContain("Earlier workouts are not marked complete automatically.");
    const calendar = markup.match(/<ol class="continuation-calendar">([\s\S]*?)<\/ol>/)?.[1] ?? "";
    expect(calendar).toContain("Jan 20, 2027");
    expect(calendar.match(/<li>/g)).toHaveLength(7);
    expect(calendar).toContain("Selected next workout");
    expect(calendar).not.toContain("Source workout 3");
    expect(markup).toContain("2 more follow in your calendar");
    expect(state.overrides).toEqual({});
  });

  it("starts preview with the selected source workout even when saved edits change date order", () => {
    const state = fixture();
    const enrollmentId = state.enrollments[0].id;
    state.overrides = {
      [`${enrollmentId}:source-1`]: { date: "2027-04-01" },
      [`${enrollmentId}:source-5`]: { date: "2027-01-01" },
    };
    const markup = renderForm(state);
    const calendar = markup.match(/<ol class="continuation-calendar">([\s\S]*?)<\/ol>/)?.[1] ?? "";
    expect(calendar.indexOf("Source workout 4")).toBeLessThan(calendar.indexOf("Source workout 5"));
    expect(calendar).not.toContain("Source workout 1</strong>");
    expect(markup).toContain("3 earlier workouts");
    expect(calendar).toContain("Jan 1, 2027");
  });

  it("keeps an instructor-reviewed skills course out of the continuation form", () => {
    const skills = { ...plan, progression: "skills" as const };
    const markup = renderToStaticMarkup(<PlanContinuationForm plan={skills} state={fixture()} onSave={noop} />);
    expect(markup).toContain("instructor-reviewed completion");
    expect(markup).not.toContain("<form");
  });
});

describe("rendered prior Health review", () => {
  it("keeps unmatched history unverified and explains sync and permission gaps without asserting completion", () => {
    const state = fixture();
    const markup = renderReview(state);
    expect(markup).toContain("Unverified");
    expect(markup).toContain("No available Apple Health activity of the same sport within two days");
    expect(markup).toMatch(/sync delay|sync or permission gap/);
    expect(markup).toMatch(/limited Health permissions|permission gap/);
    expect(markup).toMatch(/It does not tell us whether you completed the workout|stay unconfirmed until you review/);
    expect(markup).not.toContain("Confirm full workout</button>");
    expect(state.overrides).toEqual({});
    expect(state.insights?.matches).toEqual([]);
  });

  it("offers raw possible activity metrics but requires explicit selection before confirmation", () => {
    const state = fixture();
    state.workouts = [activity("possible")];
    const markup = renderReview(state);
    expect(markup).toContain("2027-01-13 · Running · 37.5 min · 5.8 km · Recorded Watch");
    expect(markup).toContain('<option value="" selected="">Choose an activity to review</option>');
    expect(markup).not.toContain("Confirm full workout</button>");
    expect(markup).not.toContain("Confirmed full workout");
    expect(state.insights?.matches).toEqual([]);
  });

  it("shows accepted full and partial outcomes separately with recorded metrics and honest missing fields", () => {
    const state = fixture();
    const enrollmentId = state.enrollments[0].id;
    state.workouts = [
      activity("full", { source: "manual", sourceName: "Earlier manual record", startDate: "2027-01-13T07:00:00+02:00", avgHeartRate: 146 }),
      activity("partial", { date: "2027-01-15", durationMin: 18, distanceKm: undefined }),
    ];
    state.insights!.matches = [
      { sessionId: `${enrollmentId}:source-1`, workoutId: "full", outcome: "full" },
      { sessionId: `${enrollmentId}:source-2`, workoutId: "partial", outcome: "partial" },
    ];
    state.overrides = { [`${enrollmentId}:source-1`]: { status: "done" } };
    const markup = renderReview(state);
    expect(markup).toContain("Confirmed full workout");
    expect(markup).toContain("Partially completed · not marked complete");
    expect(markup).toContain("Average heart rate: 146 bpm");
    expect(markup).toContain("Heart rate not recorded");
    expect(markup).toContain("Distance not recorded");
    expect(markup).toContain("Start time not recorded");
    expect(markup).toContain("Recorded start: 2027-01-13T07:00:00+02:00");
    expect(markup).toContain("2 linked");
    expect(markup).toContain("Manual log · Earlier manual record");
    expect(markup).not.toContain("Apple Health · Earlier manual record");
    expect(markup).toMatch(/Manage or unlink an existing match in Activity insights|Manage or remove this link in Progress/);
  });

  it("bounds long prior history to eight accessible review rows per page", () => {
    const markup = renderReview(fixture("source-12"));
    expect(markup.match(/class="prior-health-row"/g)).toHaveLength(8);
    expect(markup).toContain('aria-label="Earlier workouts pages"');
    expect(markup).toContain("Page 1 of 2");
    expect(markup).toContain('disabled="">Previous</button>');
  });
});
