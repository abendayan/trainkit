import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WeeklyReview } from "./index";
import { initialState } from "../../lib/storage";
import { emptyAthlete } from "./model";

afterEach(() => vi.useRealTimers());

describe("athlete weekly calendar preference", () => {
  it("reviews Sunday through Saturday when selected and retains dated review notes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-14T12:00:00"));
    const state = initialState();
    state.profile.weekStartsOn = 0;
    state.athlete = {
      ...emptyAthlete(),
      reviewNotes: { "2027-03-08": "Monday notes", "2027-03-14": "Sunday notes" },
    };
    state.workouts = ["2027-03-13", "2027-03-14", "2027-03-20", "2027-03-21"].map((date) => ({
      id: date, date, sport: "run", durationMin: 30,
      intent: "easy", source: "manual", sourceName: "Manual",
    }));
    const notes = structuredClone(state.athlete.reviewNotes);
    const sunday = renderToStaticMarkup(<WeeklyReview state={state} onSave={() => {}} />);
    expect(sunday).toContain('value="2027-03-14"');
    expect(sunday).toContain("<strong>60</strong> endurance minutes");
    expect(sunday).toContain("Sunday notes");
    expect(sunday).not.toContain("Monday notes");
    state.profile.weekStartsOn = 1;
    const monday = renderToStaticMarkup(<WeeklyReview state={state} onSave={() => {}} />);
    expect(monday).toContain('value="2027-03-08"');
    expect(monday).toContain("Monday notes");
    expect(state.athlete.reviewNotes).toEqual(notes);
  });
});
