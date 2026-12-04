import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchExplCatalog, importExplPlan, parseExplPlan } from "./expl";
import { initialState, parseBackup } from "./storage";
import { buildSchedule } from "./planner";

const data = {
  raceType: "Test",
  raceDistance: 5,
  workouts: [
    { description: "Rest or cross-training", totalDistance: 0 },
    {
      description: "Easy [[ 5 * multiplier|number:0 ]] [[ units ]]",
      totalDistance: 5,
    },
    { description: "AM easy / PM tempo", totalDistance: 8 },
    { description: "Run [[ malicious() ]]", totalDistance: 3 },
    { description: "Race", totalDistance: 6.2 },
  ],
};
afterEach(() => vi.unstubAllGlobals());
describe("EXPL plans", () => {
  it("keeps cross-training alternatives and optional off-days as recovery gaps", () => {
    const { plan, enrollment } = parseExplPlan({ workouts: [
      { description: "Rest or Cross-Train", totalDistance: 0 },
      { description: "Off: Crosstrain / Strength OK", totalDistance: 0 },
      { description: "Easy [[ 1 * multiplier|number:0 ]] [[ units ]]", totalDistance: 1 },
    ] }, "Rest gaps", "test.json", "2027-03-03");
    expect(plan.sessions).toHaveLength(1);
    expect(plan.sessions[0]).toMatchObject({ dayOffset: 2, detail: "Easy 1.6 km" });
    expect(buildSchedule([enrollment], {}, [plan]).map(s => s.date)).toEqual(["2027-03-03"]);
  });
  it("preserves daily positions and ends on the race date without executing expressions", () => {
    const { plan, enrollment } = parseExplPlan(
      data,
      "Example",
      "example.json",
      "2026-05-10",
    );
    expect(enrollment.startDate).toBe("2026-05-06");
    expect(enrollment.trainingDays).toEqual([]);
    expect(plan.sessions).toHaveLength(4);
    expect(plan.sessions[0]).toMatchObject({
      week: 1,
      sequence: 1,
      dayOffset: 1,
      detail: "Easy 8.0 km",
    });
    expect(plan.sessions[0].distanceKm).toBeCloseTo(8.04672);
    expect(plan.sessions[1].title).toMatch(/day total/i);
    expect(plan.sessions[2].detail).toContain("[[ malicious() ]]");
    expect(plan.sourceNote).toMatch(/could not be converted/);
    const scheduled = buildSchedule([enrollment], {}, [plan]);
    expect(scheduled.map((s) => s.date)).toEqual([
      "2026-05-07",
      "2026-05-08",
      "2026-05-09",
      "2026-05-10",
    ]);
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...initialState(),
          personalPlans: [plan],
          enrollments: [enrollment],
        }),
      ),
    ).not.toThrow();
  });
  it("anchors goal races before recovery and permits an explicit final-day anchor", () => {
    const short = {
      workouts: [
        { description: "Easy", totalDistance: 3 },
        {
          description: "5K goal race [[9 * multiplier|number:0]] [[units]]",
          totalDistance: 9,
        },
        { description: "Recovery", totalDistance: 2 },
      ],
    };
    const goal = parseExplPlan(short, "5K", "5k.json", "2027-05-01");
    expect(goal.enrollment.startDate).toBe("2027-04-30");
    expect(goal.plan.summary).toMatch(/goal event/);
    expect(goal.plan.sessions[1].distanceKm).toBeCloseTo(9 * 1.609344);
    expect(
      buildSchedule([goal.enrollment], {}, [goal.plan]).map((s) => s.date),
    ).toEqual(["2027-04-30", "2027-05-01", "2027-05-02"]);
    const final = parseExplPlan(short, "5K", "5k.json", "2027-05-01", "final");
    expect(final.enrollment.startDate).toBe("2027-04-29");
    expect(final.plan.summary).toMatch(/final day/);
    expect(
      buildSchedule([final.enrollment], {}, [final.plan]).at(-1)?.date,
    ).toBe("2027-05-01");
  });
  it("rejects malformed plans and path traversal", () => {
    expect(() =>
      parseExplPlan(data, "Example", "../bad.json", "2026-05-10"),
    ).toThrow();
    expect(() =>
      parseExplPlan(data, "Example", "ok.json", "2026-02-30"),
    ).toThrow();
    expect(() =>
      parseExplPlan(
        { workouts: [{ description: "x", totalDistance: -1 }] },
        "Example",
        "ok.json",
        "2026-05-10",
      ),
    ).toThrow();
    expect(() =>
      parseExplPlan(
        { workouts: [{ description: "Rest", totalDistance: 0 }] },
        "Example",
        "ok.json",
        "2026-05-10",
      ),
    ).toThrow();
  });
  it("rejects invalid fixed-day backups and accepts RPE zero", () => {
    const { plan } = parseExplPlan(
      data,
      "Example",
      "example.json",
      "2026-05-10",
    );
    const state = initialState();
    state.workouts = [
      {
        id: "w",
        sport: "run",
        date: "2026-05-01",
        durationMin: 10,
        rpe: 0,
        source: "manual",
        sourceName: "Manual",
        intent: "easy",
      },
    ];
    expect(() => parseBackup(JSON.stringify(state))).not.toThrow();
    const invalid = {
      ...plan,
      sessions: plan.sessions.map((session, index) =>
        index === 1
          ? { ...session, dayOffset: plan.sessions[0].dayOffset }
          : session,
      ),
    };
    expect(() =>
      parseBackup(JSON.stringify({ ...state, personalPlans: [invalid] })),
    ).toThrow();
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...state,
          personalPlans: [{ ...plan, totalDays: 2 }],
        }),
      ),
    ).toThrow();
  });
  it("uses only same-origin proxy and validates catalog", async () => {
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes("plans.json")
              ? { plans: [{ name: "Example", file: "example.json" }] }
              : data,
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchExplCatalog()).toEqual([
      { name: "Example", file: "example.json" },
    ]);
    await importExplPlan("example.json", "Example", "2026-05-10");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/expl?file=plans.json",
      "/api/expl?file=example.json",
    ]);
    await expect(
      importExplPlan("../bad.json", "Bad", "2026-05-10"),
    ).rejects.toThrow();
  });
});
