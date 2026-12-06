import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, parseBackup } from "../../lib/storage";
import { setRequestSession } from "../auth/session";
import { deleteHealthCloud, invalidateHealthCloudReads, isHealthSnapshotChanged, mergeHealthCloud, readHealthCloud } from "./healthCloud";
import type { NativeSample } from "./model";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const record = (n = 1): NativeSample => ({ id: id(n), type: "workout", sourceName: "Watch", sourceBundle: "com.apple.health", start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:30:00Z", day: "2026-12-01", sport: "run", durationMin: 30 });
const page = (records: NativeSample[], extra: Record<string, unknown> = {}) => ({ records, generation: id(100), revision: id(101), recordCount: records.length, lastSyncedAt: "2026-12-05T08:00:00Z", nextCursor: null, ...extra });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
beforeEach(() => {
  vi.stubGlobal("window", { __trainkitNative: false });
  setRequestSession({ userId: "user_a", sessionId: "session_a", getToken: async () => "token_a" });
  invalidateHealthCloudReads();
});
afterEach(() => { setRequestSession(null); vi.unstubAllGlobals(); });

describe("account Health feed", () => {
  it("reads every page of one revision before returning a complete snapshot", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(page([record()], { recordCount: 2, nextCursor: "next" })))
      .mockResolvedValueOnce(response(page([record(2)], { recordCount: 2 })));
    vi.stubGlobal("fetch", fetcher);
    const snapshot = await readHealthCloud();
    expect(snapshot.records).toHaveLength(2);
    expect(fetcher.mock.calls[1][0]).toBe("/api/health?cursor=next");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe("Bearer token_a");
    expect(fetcher.mock.calls[0][1].cache).toBe("no-store");
  });
  it("restarts a changing snapshot without combining different revisions", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(page([record()], { recordCount: 2, nextCursor: "next" })))
      .mockResolvedValueOnce(response({ error: "changed" }, 409))
      .mockResolvedValueOnce(response(page([record(3)], { revision: id(102) })));
    vi.stubGlobal("fetch", fetcher);
    expect((await readHealthCloud()).records.map(sample => sample.id)).toEqual([id(3)]);
  });
  it("exposes a descriptive retryable error when all snapshot attempts change", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({}, 409)));
    try { await readHealthCloud(); throw new Error("Expected snapshot conflict"); }
    catch (error) {
      expect(isHealthSnapshotChanged(error)).toBe(true);
      expect((error as Error).message).toContain("Health records changed during sync");
    }
    expect(isHealthSnapshotChanged(new Error("offline"))).toBe(false);
  });
  it("rejects an incomplete or malformed page instead of removing existing records", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(page([record()], { recordCount: 2 }))));
    await expect(readHealthCloud()).rejects.toThrow("incomplete");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(page([{ ...record(), durationMin: -1 }]))));
    await expect(readHealthCloud()).rejects.toThrow("invalid snapshot");
  });
  it("validates optional workout measurements before applying the complete cloud snapshot", async () => {
    const run = {...record(),avgHeartRate:145,avgPowerWatts:230,elevationM:0};
    const swim: NativeSample = {...record(2),sport:"swim",swimStrokeCount:1000,poolLengthM:25};
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(response(page([run,swim]))));
    const snapshot = await readHealthCloud();
    const first = mergeHealthCloud(initialState(),snapshot);
    expect(first.workouts[0]).toMatchObject({avgHeartRate:145,avgPowerWatts:230,elevationM:0});
    expect(first.workouts[1]).toMatchObject({swimStrokeCount:1000,poolLengthM:25});
    const enriched = mergeHealthCloud(first,{records:[{...record(),avgHeartRate:150},swim],lastSyncedAt:null});
    expect(enriched.workouts[0]).toMatchObject({avgHeartRate:150,avgPowerWatts:230,elevationM:0});
    for (const invalid of [
      {...record(),avgHeartRate:"145"}, {...record(),avgPowerWatts:3001},
      {...record(),swimStrokeCount:100}, {...swim,swimStrokeCount:1.5},
      {...swim,elevationM:0}, {...record(),type:"hrv",value:50,avgHeartRate:50},
    ]) {
      vi.stubGlobal("fetch",vi.fn().mockResolvedValue(response(page([invalid as NativeSample]))));
      await expect(readHealthCloud()).rejects.toThrow("invalid snapshot");
    }
  });
  it("fences a same-account download when deletion or restore starts", async () => {
    let finish!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { finish = resolve; })));
    const download = readHealthCloud();
    await Promise.resolve(); await Promise.resolve();
    invalidateHealthCloudReads();
    finish(response(page([record()])));
    await expect(download).rejects.toThrow("sharing changed");
  });
  it("rejects a response that arrives after an account switch", async () => {
    let finish!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { finish = resolve; })));
    const download = readHealthCloud();
    await Promise.resolve(); await Promise.resolve();
    setRequestSession({ userId: "user_b", sessionId: "session_b", getToken: async () => "token_b" });
    finish(response(page([record()])));
    await expect(download).rejects.toThrow("account changed");
  });
  it("fences downloads started while cloud deletion is still in flight", async () => {
    let finishDelete!: (value: Response) => void;
    let finishDownload!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn((_url, options) => new Promise(resolve => {
      if (options.method === "DELETE") finishDelete = resolve;
      else finishDownload = resolve;
    })));
    const deletion = deleteHealthCloud();
    await Promise.resolve(); await Promise.resolve();
    const download = readHealthCloud();
    await Promise.resolve(); await Promise.resolve();
    finishDelete(response({ deleted: true }));
    await deletion;
    finishDownload(response(page([record()])));
    await expect(download).rejects.toThrow("sharing changed");
  });
  it("preserves an explicitly saved native track during aggregate refresh", () => {
    const sample = record();
    const state = mergeHealthCloud(initialState(), { records:[sample], lastSyncedAt:null });
    const startMs = Date.parse(sample.start);
    state.workouts[0].track = {version:1,format:"healthkit",startMs,points:[{timeMs:startMs,segment:0,heartRate:140,sampleEndMs:startMs+1000}],laps:[],seriesSources:{heartRate:"associated:com.apple.health"}};
    const refreshed = mergeHealthCloud(state,{records:[{...sample,avgHeartRate:145}],lastSyncedAt:null});
    expect(refreshed.workouts[0].track).toEqual(state.workouts[0].track);
    expect(parseBackup(JSON.stringify(refreshed)).workouts[0].track).toEqual(state.workouts[0].track);
  });
  it("applies deletions only to cloud-owned records and preserves local annotations and manual logs", () => {
    const first = mergeHealthCloud(initialState(), { records: [record()], lastSyncedAt: null });
    first.workouts[0].notes = "Comfortable";
    first.workouts[0].rpe = 3;
    first.workouts.push({ ...first.workouts[0], id: "manual", source: "manual" });
    first.dailyMetrics.push({ date: "2026-12-01", source: "separate import", restingHeartRate: 52 });
    const refreshed = mergeHealthCloud(first, { records: [{ ...record(), durationMin: 32 }], lastSyncedAt: null });
    expect(refreshed.workouts.find(workout => workout.id.startsWith("healthkit-"))).toMatchObject({ durationMin: 32, notes: "Comfortable", rpe: 3 });
    const deleted = mergeHealthCloud(refreshed, { records: [], lastSyncedAt: null });
    expect(deleted.workouts.map(workout => workout.id)).toEqual(["manual"]);
    expect(deleted.dailyMetrics).toHaveLength(1);
    expect(parseBackup(JSON.stringify(deleted))).toEqual(deleted);
  });
  it("canonicalizes earlier uppercase HealthKit UUIDs without duplicating workouts or losing annotations", () => {
    const sample = { ...record(), id: "abcdefab-1234-4000-8000-abcdefabcdef" };
    const state = initialState();
    state.workouts = [{ id: `healthkit-${sample.id.toUpperCase()}`, sport: "run", date: sample.day, durationMin: 30, source: "apple-health", sourceName: "Watch", intent: "easy", notes: "Old native annotation" }];
    const merged = mergeHealthCloud(state, { records: [sample], lastSyncedAt: null });
    expect(merged.workouts).toHaveLength(1);
    expect(merged.workouts[0]).toMatchObject({ id: `healthkit-${sample.id}`, notes: "Old native annotation", intent: "easy" });
  });
  it("enriches legacy projections with incomplete cloud ownership while retaining metrics and annotations", () => {
    const sample = {...record(),id:"abcdefab-1234-4000-8000-abcdefabcdef"};
    const state = initialState();
    state.workouts = [{id:`healthkit-${sample.id.toUpperCase()}`,sport:"run",date:sample.day,durationMin:30,distanceKm:5,avgPowerWatts:210,elevationM:0,source:"apple-health",sourceName:"Watch",intent:"easy",rpe:3,notes:"Legacy annotation",benchmark:"5K"}];
    state.connections = {healthEnabled:true,healthStatus:"ready",healthCloud:{workoutIds:[],dailyKeys:[],recoveryKeys:[]}};
    const merged = mergeHealthCloud(state,{records:[{...sample,avgHeartRate:145}],lastSyncedAt:null});
    expect(merged.workouts).toHaveLength(1);
    expect(merged.workouts[0]).toMatchObject({id:`healthkit-${sample.id}`,distanceKm:5,avgHeartRate:145,avgPowerWatts:210,elevationM:0,intent:"easy",rpe:3,notes:"Legacy annotation",benchmark:"5K"});
    expect(merged.connections?.healthCloud?.workoutIds).toEqual([`healthkit-${sample.id}`]);
    expect(parseBackup(JSON.stringify(merged))).toEqual(merged);
  });
});
