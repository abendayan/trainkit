import { beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
vi.stubGlobal("crypto", webcrypto);
const memory = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => memory.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    memory.set(key, structuredClone(value));
  }),
  del: vi.fn(async (key: string) => {
    memory.delete(key);
  }),
}));
import { set as idbSet } from "idb-keyval";
import { initialState, parseBackup } from "../../lib/storage";
import { setRequestSession } from "../auth/session";
import {
  mergeNativeHealth,
  normalizeNativeHealth,
  validateConnections,
} from "./model";
import type { NativeSample } from "./model";
import {
  clearSnapshots,
  decryptBackup,
  encryptBackup,
  listSnapshots,
  recordSnapshot,
  restoreSnapshot,
} from "./backup";
const sample = (overrides: Partial<NativeSample> = {}): NativeSample => ({
  id: "unique",
  type: "workout",
  sourceName: "Watch",
  sourceBundle: "com.apple.health",
  start: "2026-12-01T08:00:00Z",
  end: "2026-12-01T08:30:00Z",
  day: "2026-12-01",
  sport: "run",
  durationMin: 30,
  ...overrides,
});
const result = (samples: NativeSample[]) => ({
  samples,
  queriedAt: "2026-12-04T10:00:00Z",
});
beforeEach(() => {
  memory.clear();
  setRequestSession({ userId: "connections-test", sessionId: "test-session", getToken: async () => "test-session-token" });
});
describe("native normalization", () => {
  it("deduplicates HealthKit UUIDs and preserves user annotations across repeat refreshes", () => {
    const first = mergeNativeHealth(
      initialState(),
      result([sample(), sample()]),
    );
    first.workouts[0] = {
      ...first.workouts[0],
      rpe: 7,
      benchmark: "5K",
      notes: "Felt steady",
      intent: "hard",
    };
    const next = mergeNativeHealth(
      first,
      result([sample({ durationMin: 32 })]),
    );
    expect(next.workouts).toHaveLength(1);
    expect(next.workouts[0]).toMatchObject({
      durationMin: 32,
      rpe: 7,
      benchmark: "5K",
      notes: "Felt steady",
      intent: "hard",
    });
    expect(parseBackup(JSON.stringify(next))).toEqual(next);
  });
  it("normalizes workout measurements and retains them when a refresh cannot read them", () => {
    const first = mergeNativeHealth(initialState(), result([
      sample({ avgHeartRate: 145, avgPowerWatts: 240, elevationM: 0 }),
      sample({ id: "bike", sport: "bike", avgPowerWatts: 210, elevationM: 350 }),
      sample({ id: "swim", sport: "swim", swimStrokeCount: 900, poolLengthM: 25 }),
    ]));
    first.workouts[0].notes = "Keep this note";
    first.workouts[0].rpe = 3;
    const next = mergeNativeHealth(first, result([sample({ avgHeartRate: 150 })]));
    expect(next.workouts.find(workout => workout.id === "healthkit-unique")).toMatchObject({avgHeartRate:150,avgPowerWatts:240,elevationM:0,notes:"Keep this note",rpe:3});
    expect(next.workouts.find(workout => workout.sport === "bike")).toMatchObject({avgPowerWatts:210,elevationM:350});
    expect(next.workouts.find(workout => workout.sport === "swim")).toMatchObject({swimStrokeCount:900,poolLengthM:25});
    expect(parseBackup(JSON.stringify(next))).toEqual(next);
    for (const invalid of [
      {avgPowerWatts:3001}, {elevationM:-1}, {swimStrokeCount:4},
      {sport:"swim",swimStrokeCount:1.5}, {sport:"swim",poolLengthM:0},
    ]) expect(() => parseBackup(JSON.stringify({...next,workouts:[{...next.workouts[0],...invalid}]}))).toThrow();
  });
  it("rejects malformed optional workout measurements and fields on recovery samples", () => {
    const invalid: Partial<NativeSample>[] = [
      {avgHeartRate:NaN}, {avgHeartRate:251}, {avgPowerWatts:-1}, {elevationM:-1},
      {swimStrokeCount:500}, {poolLengthM:25},
      {sport:"swim",avgPowerWatts:200}, {sport:"swim",swimStrokeCount:2.5},
      {type:"hrv",value:45,avgHeartRate:50},
    ];
    for (const fields of invalid) {
      const data = normalizeNativeHealth(result([sample(fields)]));
      expect(data.workouts).toEqual([]);
      expect(data.recoveryMetrics).toEqual([]);
    }
  });
  it("unions sleep across midnight and overlapping stages by source, without adding awake gaps", () => {
    const recovery = normalizeNativeHealth(
      result([
        sample({
          id: "sleep1",
          type: "sleep",
          start: "2026-12-01T22:00:00Z",
          end: "2026-12-01T23:30:00Z",
        }),
        sample({
          id: "sleep2",
          type: "sleep",
          start: "2026-12-02T00:15:00Z",
          end: "2026-12-02T06:00:00Z",
          day: "2026-12-02",
        }),
        sample({
          id: "sleep3",
          type: "sleep",
          start: "2026-12-02T01:00:00Z",
          end: "2026-12-02T04:00:00Z",
          day: "2026-12-02",
        }),
        sample({
          id: "ring",
          type: "sleep",
          sourceBundle: "ring.example",
          start: "2026-12-01T22:00:00Z",
          end: "2026-12-02T06:00:00Z",
          day: "2026-12-02",
        }),
        sample({ id: "missing", type: "hrv", value: 0 }),
        sample({ id: "sdnn", type: "hrv", day: "2026-12-02", value: 42 }),
      ]),
    ).recoveryMetrics;
    expect(recovery).toEqual(
      expect.arrayContaining([
        {
          date: "2026-12-02",
          source: "Watch (com.apple.health)",
          sleepMinutes: 435,
          hrvMs: 42,
        },
        {
          date: "2026-12-02",
          source: "Watch (ring.example)",
          sleepMinutes: 480,
        },
      ]),
    );
    expect(recovery?.every((m) => m.hrvMs !== 0)).toBe(true);
  });
  it("keeps missing data missing, reports empty without claiming denied permission", () => {
    const state = mergeNativeHealth(initialState(), result([]));
    expect(state.connections?.healthStatus).toBe("empty");
    expect(state.connections?.healthMessage).toMatch(/may be denied/);
    expect(state.dailyMetrics).toEqual([]);
    expect(state.recoveryMetrics).toEqual([]);
    expect(validateConnections(state.connections)).toBe(true);
    expect(
      validateConnections({ healthEnabled: true, healthStatus: "connected" }),
    ).toBe(false);
  });
  it("rejects invalid civil dates and negative measurements", () => {
    const data = normalizeNativeHealth(
      result([
        sample({ day: "2026-02-30" }),
        sample({ id: "bad", durationMin: -2 }),
        sample({ id: "rhr", type: "restingHeartRate", value: 0 }),
      ]),
    );
    expect(data.workouts).toEqual([]);
    expect(data.dailyMetrics).toEqual([]);
  });
});
describe("encrypted backup", () => {
  it("roundtrips valid data with independent random encryption and rejects wrong passphrase", async () => {
    const state = initialState();
    state.profile.name = "Private name";
    const encrypted = await encryptBackup(state, "long private passphrase");
    expect(encrypted).not.toContain("Private name");
    expect(await decryptBackup(encrypted, "long private passphrase")).toEqual(
      state,
    );
    expect(await encryptBackup(state, "long private passphrase")).not.toBe(
      encrypted,
    );
    await expect(decryptBackup(encrypted, "wrong passphrase")).rejects.toThrow(
      /Could not unlock/,
    );
  });
  it("authenticates modified ciphertext and rejects unsafe envelopes", async () => {
    const envelope = JSON.parse(
      await encryptBackup(initialState(), "long private passphrase"),
    );
    envelope.ciphertext =
      (envelope.ciphertext[0] === "A" ? "B" : "A") +
      envelope.ciphertext.slice(1);
    await expect(
      decryptBackup(JSON.stringify(envelope), "long private passphrase"),
    ).rejects.toThrow(/damaged/);
    envelope.iterations = 1;
    await expect(
      decryptBackup(JSON.stringify(envelope), "long private passphrase"),
    ).rejects.toThrow(/Unsupported/);
    await expect(encryptBackup(initialState(), "short")).rejects.toThrow(
      /12 characters/,
    );
  });
});
describe("versioned local recovery", () => {
  it("keeps latest plus hourly history, restores validated copies and clears all points", async () => {
    const first = initialState();
    first.profile.name = "Earlier";
    await recordSnapshot(first, new Date("2026-12-01T10:00:00Z"));
    const second = { ...first, profile: { ...first.profile, name: "Later" } };
    await recordSnapshot(second, new Date("2026-12-01T11:00:00Z"));
    const snapshots = await listSnapshots();
    expect(snapshots).toHaveLength(2);
    const restored = await restoreSnapshot(snapshots[1].id);
    expect(restored.profile.name).toBe("Earlier");
    restored.profile.name = "Changed";
    expect((await restoreSnapshot(snapshots[1].id)).profile.name).toBe(
      "Earlier",
    );
    await clearSnapshots();
    expect(await listSnapshots()).toEqual([]);
  });
  it("retains a pre-restore point through subsequent saves in the same hour", async () => {
    const state = initialState();
    state.profile.name = "Before restore";
    await recordSnapshot(state, new Date("2026-12-01T10:00:00Z"), true);
    await recordSnapshot(initialState(), new Date("2026-12-01T10:01:00Z"));
    expect((await listSnapshots()).map((s) => s.state.profile.name)).toEqual([
      "",
      "Before restore",
    ]);
  });
});

describe("explicit encrypted device transfer", () => {
  it("roundtrips a snapshot between devices without putting plaintext or passphrases on the wire", async () => {
    const {
      createSyncPairing,
      uploadCloudVersion,
      listCloudVersions,
      readCloudVersion,
      saveSyncPairing,
      getSyncPairing,
      clearSyncPairing,
    } = await import("./cloud");
    const pairing = createSyncPairing();
    expect(pairing).toMatch(/^[a-f0-9]{64}$/);
    let stored = "";
    const id = "af57d349-0f6b-4128-b062-091b1da32635";
    const fetchMock = vi.fn(async (input: string, options: RequestInit) => {
      expect((options.headers as Record<string, string>).Authorization).toBe(
        "Bearer test-session-token",
      );
      expect((options.headers as Record<string, string>)["X-Trainkit-Pairing"]).toBe(pairing);
      expect(options.credentials).toBe("same-origin");
      expect(options.redirect).toBe("error");
      if (options.method === "PUT") {
        stored = String(options.body);
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (input.includes("?id=")) return new Response(stored, { status: 200 });
      return new Response(
        JSON.stringify({
          versions: [
            { id, uploadedAt: "2026-12-04T10:00:00Z", size: stored.length },
          ],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const state = initialState();
    state.profile.name = "Private device A";
    await saveSyncPairing(pairing);
    expect(await getSyncPairing()).toBe(pairing);
    await uploadCloudVersion(pairing, state, "separate long passphrase");
    expect(stored).not.toContain("Private device A");
    expect(stored).not.toContain("separate long passphrase");
    await clearSyncPairing();
    expect(await getSyncPairing()).toBeUndefined();
    // A second device has only the manually copied pairing code + passphrase.
    const versions = await listCloudVersions(pairing);
    expect(
      await readCloudVersion(
        pairing,
        versions[0].id,
        "separate long passphrase",
      ),
    ).toEqual(state);
    await expect(
      readCloudVersion(pairing, id, "wrong passphrase"),
    ).rejects.toThrow(/Could not unlock/);
  });
  it("reports offline, unconfigured, protected deployments and invalid codes without mutating local state", async () => {
    const { listCloudVersions } = await import("./cloud");
    const code = "a".repeat(64);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 503 })),
    );
    await expect(listCloudVersions(code)).rejects.toThrow(/not configured/);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    await expect(listCloudVersions(code)).rejects.toThrow(
      /verified email/,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network");
      }),
    );
    await expect(listCloudVersions(code)).rejects.toThrow(
      /local data is unchanged/,
    );
    await expect(listCloudVersions("not-a-code")).rejects.toThrow(
      /pairing code/,
    );
  });
});

describe("bounded recovery storage", () => {
  it("drops older history to keep the newest version within the 25 MB budget", async () => {
    const state = initialState();
    state.workouts = Array.from({ length: 1000 }, (_, i) => ({
      id: `large-${i}`,
      sport: "run",
      date: "2026-12-01",
      durationMin: 30,
      intent: "unspecified",
      source: "manual",
      sourceName: "Manual",
      notes: "x".repeat(9000),
    }));
    for (let i = 0; i < 3; i++) {
      state.profile.name = `version-${i}`;
      await recordSnapshot(state, new Date(`2026-12-0${i + 1}T10:00:00Z`));
    }
    const snapshots = await listSnapshots();
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0].state.profile.name).toBe("version-2");
    expect(
      new TextEncoder().encode(JSON.stringify(snapshots)).length,
    ).toBeLessThan(25 * 1024 * 1024);
  });
  it("retries a storage quota failure once with latest-only, then gives an export action if unavailable", async () => {
    const state = initialState();
    state.profile.name = "Keep newest";
    vi.mocked(idbSet).mockRejectedValueOnce(new Error("QuotaExceededError"));
    await recordSnapshot(state);
    expect((await listSnapshots())[0].state.profile.name).toBe("Keep newest");
    state.profile.name = "Storage failed";
    vi.mocked(idbSet)
      .mockRejectedValueOnce(new Error("QuotaExceededError"))
      .mockRejectedValueOnce(new Error("QuotaExceededError"));
    await expect(recordSnapshot(state)).rejects.toThrow(
      /Export an encrypted backup/,
    );
    expect((await listSnapshots())[0].state.profile.name).toBe("Keep newest");
  });
});
