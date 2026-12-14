import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHealthRefresh, parseNativeHealthStatus } from "./healthRefresh";
import type { NativeHealthStatus } from "./healthRefresh";

const ready = (): NativeHealthStatus => ({
  available: true, enabled: true, status: "ready", pending: false,
  backgroundDeliveryEnabled: true, lastSyncedAt: "2026-12-05T08:00:00Z",
  lastError: null, message: "Ready", historyImportComplete: true, uploadedSamples: 12,
});
const snapshot = () => ({ records: [], lastSyncedAt: "2026-12-05T08:00:00Z" });
const flush = async () => { for (let step = 0; step < 10; step++) await Promise.resolve(); };
const setup = (extra: Partial<Parameters<typeof createHealthRefresh>[0]> = {}) => {
  const read = vi.fn().mockResolvedValue(snapshot());
  const apply = vi.fn(), publish = vi.fn();
  const controller = createHealthRefresh({ current: () => true, allowed: () => true, visible: () => true, read, apply, publish, ...extra });
  return { controller, read, apply, publish };
};
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("automatic Health download coordinator", () => {
  it("polls only native status during history import, then downloads once when it settles", async () => {
    let status: NativeHealthStatus = { ...ready(), status: "syncing", pending: true, historyImportComplete: false };
    const nativeStatus = vi.fn(async () => status);
    const { controller, read, apply } = setup({ status: nativeStatus });
    controller.trigger(); await flush();
    for (let step = 0; step < 8; step++) { controller.poll(); await flush(); }
    expect(nativeStatus).toHaveBeenCalledTimes(9);
    expect(read).not.toHaveBeenCalled();
    status = ready();
    controller.poll(); await flush();
    expect(read).toHaveBeenCalledTimes(1); expect(apply).toHaveBeenCalledTimes(1);
    controller.poll(); await flush();
    expect(read).toHaveBeenCalledTimes(1);
    controller.stop();
  });
  it("downloads acknowledged recent workouts while historic HealthKit pages are still uploading", async () => {
    let status: NativeHealthStatus = { ...ready(), status: "syncing", pending: true, historyImportComplete: false, recentWorkoutsReady: false };
    const { controller, read, apply } = setup({ status: async () => status });
    controller.trigger(); await flush();
    expect(read).not.toHaveBeenCalled();
    status = { ...status, recentWorkoutsReady: true };
    controller.poll(); await flush();
    expect(read).toHaveBeenCalledTimes(1); expect(apply).toHaveBeenCalledTimes(1);
    status = { ...status, uploadedSamples: 13 };
    controller.poll(); await flush();
    expect(read).toHaveBeenCalledTimes(2);
    controller.stop();
  });
  it("can refresh acknowledged data when an unfinished native history import is paused", async () => {
    const { controller, read, apply } = setup({ status: async () => ({
      ...ready(), status: "waiting", historyImportComplete: false, pending: true, recentWorkoutsReady: false,
    }) });
    controller.trigger(); await flush();
    expect(read).toHaveBeenCalledTimes(1); expect(apply).toHaveBeenCalledTimes(1);
    controller.stop();
  });
  it("retries a racing snapshot shortly after failure without waiting five minutes", async () => {
    const { controller, read, apply, publish } = setup();
    read.mockRejectedValueOnce(new Error("Health records changed during sync. Retry shortly."));
    controller.trigger(); await flush();
    expect(publish.mock.calls.some(([progress]) => progress.retrying)).toBe(true);
    await vi.advanceTimersByTimeAsync(1499); expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(read).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(1);
    controller.stop();
  });
  it("coalesces requests received while a reader is active and waits for their follow-up snapshot", async () => {
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    const { controller, read, apply } = setup();
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    controller.trigger(); await flush();
    const manual = controller.request();
    controller.trigger(); controller.poll();
    expect(read).toHaveBeenCalledTimes(1);
    finish(snapshot()); await flush();
    let complete = false; void manual.then(() => { complete = true; });
    await flush(); expect(complete).toBe(false);
    await vi.advanceTimersByTimeAsync(250); await manual;
    expect(read).toHaveBeenCalledTimes(2); expect(apply).toHaveBeenCalledTimes(2);
    controller.stop();
  });
  it("never applies an old-account response or retries it", async () => {
    let current = true;
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    const { controller, read, apply } = setup({ current: () => current });
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const manual = controller.request();
    const cancelled = expect(manual).rejects.toThrow("cancelled");
    await flush(); current = false; controller.stop();
    finish(snapshot()); await flush(); await cancelled;
    await vi.advanceTimersByTimeAsync(60000);
    expect(apply).not.toHaveBeenCalled(); expect(read).toHaveBeenCalledTimes(1);
  });
  it("keeps one reader across a remount with an old request still in flight", async () => {
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    const first = setup();
    first.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    first.controller.trigger(); await flush(); first.controller.stop();
    const second = setup(); second.controller.trigger(); await flush();
    expect(first.read).toHaveBeenCalledTimes(1); expect(second.read).not.toHaveBeenCalled();
    finish(snapshot()); await flush();
    expect(first.apply).not.toHaveBeenCalled(); expect(second.read).toHaveBeenCalledTimes(1);
    expect(second.apply).toHaveBeenCalledTimes(1); second.controller.stop();
  });
  it("fences in-flight automatic reads after pause; an explicit refresh can resume", async () => {
    let allowed = true;
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    const { controller, read, apply } = setup({ allowed: () => allowed });
    read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    controller.trigger(); await flush(); allowed = false;
    finish(snapshot()); await flush(); expect(apply).not.toHaveBeenCalled();
    controller.trigger(); await flush(); expect(read).toHaveBeenCalledTimes(1);
    await controller.request(); expect(apply).toHaveBeenCalledTimes(1);
    controller.stop();
  });
  it("bounds download retries and preserves a visible error", async () => {
    const { controller, read, publish } = setup();
    read.mockRejectedValue(new Error("Network unavailable"));
    const completion = expect(controller.request()).rejects.toThrow("Network unavailable");
    await flush(); await vi.advanceTimersByTimeAsync(50000); await completion;
    expect(read).toHaveBeenCalledTimes(6);
    controller.poll(); await flush(); expect(read).toHaveBeenCalledTimes(6);
    expect(publish.mock.lastCall?.[0]).toMatchObject({ error: "Network unavailable", retrying: false });
    controller.stop();
  });
  it("does not claim download completion while initial history is still importing", async () => {
    const { controller, read } = setup({ status: async () => ({ ...ready(), historyImportComplete: false }) });
    const completion = expect(controller.request()).rejects.toThrow("still uploading");
    await flush(); await vi.advanceTimersByTimeAsync(60000); await completion;
    expect(read).not.toHaveBeenCalled(); controller.stop();
  });
  it("validates native progress hints before scheduling with them", () => {
    expect(() => parseNativeHealthStatus({ ...ready(), uploadedSamples: -1 })).toThrow("progress");
    expect(() => parseNativeHealthStatus({ ...ready(), historyImportComplete: "yes" })).toThrow("progress");
    expect(() => parseNativeHealthStatus({ ...ready(), recentWorkoutsReady: "yes" })).toThrow("progress");
    expect(() => parseNativeHealthStatus({ ...ready(), historyStart: "tomorrow" })).toThrow("progress");
  });
});
