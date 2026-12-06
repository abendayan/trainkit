import { describe, expect, it } from "vitest";
import { explPrescription, knownPrescriptionTotals, validatePrescription } from "./prescriptions";
import { buildExplPlan } from "../lib/expl";
import { buildSchedule } from "../lib/planner";
import { initialState, parseBackup } from "../lib/storage";

const miles = (n: number) => `[[ ${n} * multiplier|number:0 ]] [[ units ]]`;
const lt = `Lactate threshold ${miles(10)} w/ ${miles(5)} @ 15K to half marathon pace`;

describe("structured prescriptions", () => {
  it("retains exact unrounded distances and never invents warmup placement", () => {
    const p = explPrescription(lt, 10)!;
    expect(p).toMatchObject({ purpose: "threshold", coverage: "partial", layout: "within-session", blocks: [{ role: "quality", distanceM: 8046.72, target: { kind: "race-pace", distancesM: [15000, 21097.5] } }] });
    expect(knownPrescriptionTotals(p).distanceComplete).toBe(false);
    expect(explPrescription(lt, 9)).toBeUndefined();
    expect(explPrescription(lt + " p.m.", 10)).toBeUndefined();
    expect(explPrescription(lt.replace(miles(5), miles(20)), 10)).toBeUndefined();
    expect(explPrescription("Run [[ malicious() ]]", 3)).toBeUndefined();
  });
  it("keeps strides, VO2 repetitions and relative recoveries separate", () => {
    const p = explPrescription(`VO2Max ${miles(10)} w/ 6 x 1,000 m @ 5K race pace; jog 50 to 90% interval time between`, 10)!;
    expect(p.blocks[0].between?.workTimeFraction).toEqual({ min: .5, max: .9 });
    expect(knownPrescriptionTotals(p).distanceM).toBe(6000);
    const s = explPrescription(`General aerobic + speed ${miles(8)} w/ 10 x 100m strides`, 8)!;
    expect(knownPrescriptionTotals(s)).toMatchObject({ distanceM: 1000, distanceComplete: false });
  });
  it("validates targets and counts recovery only between repetitions", () => {
    const p = { version: 1, purpose: "intervals", layout: "ordered", coverage: "complete", provenance: "athlete", blocks: [{ role: "quality", movement: "run", durationSec: 60, repetitions: 4, between: { movement: "walk", durationSec: 30 } }] };
    expect(validatePrescription(p, { durationMin: 5.5 })).toBe(true);
    expect(validatePrescription(p, { durationMin: 6 })).toBe(false);
    expect(validatePrescription({ ...p, blocks: [{ ...p.blocks[0], target: { kind: "heart-rate", min: 160, max: 100 } }] })).toBe(false);
    if (validatePrescription(p)) expect(knownPrescriptionTotals(p).durationSec).toBe(330);
  });
  it("carries published blocks through schedule and backup without changing the source instruction", () => {
    const plan = buildExplPlan({ workouts: [{ description: lt, totalDistance: 10 }] }, "Test", "test.json", "personal-test");
    const enrollment = { id: "test", planId: plan.id, startDate: "2026-12-06", trainingDays: [], createdAt: "2026-12-06T00:00:00Z" };
    const state = parseBackup(JSON.stringify({ ...initialState(), personalPlans: [plan], enrollments: [enrollment] }));
    const session = buildSchedule(state.enrollments, state.overrides, state.personalPlans)[0];
    expect(session.prescription).toEqual(plan.sessions[0].prescription);
    expect(session.detail).toContain("15K to half marathon pace");
    const invalid = { ...plan, sessions: [{ ...plan.sessions[0], prescription: { ...plan.sessions[0].prescription, blocks: [{ role: "quality", movement: "run", distanceM: 50000 }] } }] };
    expect(() => parseBackup(JSON.stringify({ ...state, personalPlans: [invalid] }))).toThrow();
  });
});
