import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PlanningHub from "./index";
import { initialState } from "../../lib/storage";
import WeeklyDaysEditor from "../../components/WeeklyDaysEditor";
import { createEnrollment } from "../../lib/planner";
import { plans } from "../../data/plans";

afterEach(() => vi.useRealTimers());

describe("visible weekly planning order", () => {
  it("starts availability and combined review on the configured weekday", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-14T12:00:00"));
    const state = initialState();
    const render = () => renderToStaticMarkup(<PlanningHub state={state} schedule={[]} onChange={() => {}} />);
    state.profile.weekStartsOn = 0;
    const sunday = render();
    expect(sunday).toContain('value="2027-03-14"');
    expect(sunday.indexOf("Sun, Mar 14")).toBeLessThan(sunday.indexOf("Mon, Mar 15"));
    state.profile.weekStartsOn = 1;
    const monday = render();
    expect(monday).toContain('value="2027-03-08"');
    expect(monday.indexOf("Mon, Mar 8")).toBeLessThan(monday.indexOf("Sun, Mar 14"));
  });

  it("keeps the calendar's selected week visible when reviewing adjustments", () => {
    const markup = renderToStaticMarkup(<PlanningHub state={initialState()} schedule={[]} onChange={() => {}}
      selectedWeek="2027-04-12" initialView="adjust" />);
    expect(markup).toContain('aria-label="Planning week"');
    expect(markup).toContain('value="2027-04-12"');
    expect(markup).toContain("Apr 18");
    expect(markup).toContain("Previous week");
    expect(markup).toContain("Next week");
    expect(markup).toContain("Preview changes");
  });

  it("uses Sunday first in the weekday swap preview without changing day identities", () => {
    const enrollment = createEnrollment("nhs-c25k", "2027-03-14", [1, 3, 5]);
    const markup = renderToStaticMarkup(<WeeklyDaysEditor
      schedule={[]} enrollment={enrollment} plan={plans.find((p) => p.id === enrollment.planId)!}
      today="2027-03-14" weekStartsOn={0} onSave={() => {}}
    />);
    expect(markup.indexOf('role="rowheader">Sun')).toBeLessThan(markup.indexOf('role="rowheader">Mon'));
    expect(markup).toContain('<option value="0">Sunday</option>');
  });
});
