import { beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { get, set, del } from "idb-keyval";
import {
  accountStorageKey,
  configureAccountScope,
  getAccountScopeEpoch,
} from "./accountScope";
import { createStateSaver, initialState, loadState, saveState } from "./storage";
import {
  clearSnapshots,
  listSnapshots,
  recordSnapshot,
  restoreSnapshot,
  snapshotGeneration,
} from "../features/connections/backup";
import {
  clearSyncPairing,
  getSyncPairing,
  saveSyncPairing,
} from "../features/connections/cloud";

vi.stubGlobal("crypto", webcrypto);
vi.mock("idb-keyval", () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
const memory = new Map<string, unknown>();
const stateKey = "trainkit-state-v1";
const snapshotsKey = "trainkit-versioned-snapshots-v1";
const pairingKey = "trainkit-private-sync-pairing-v1";
const namedState = (name: string) => ({
  ...initialState(),
  profile: { ...initialState().profile, name },
});
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => {
  memory.clear();
  configureAccountScope(null);
  vi.mocked(get).mockReset().mockImplementation(async (key) => memory.get(String(key)));
  vi.mocked(set).mockReset().mockImplementation(async (key, value) => {
    memory.set(String(key), structuredClone(value));
  });
  vi.mocked(del).mockReset().mockImplementation(async (key) => {
    memory.delete(String(key));
  });
});

describe("account local storage", () => {
  it("advances the callback fence only when the configured account changes", async () => {
    memory.set(stateKey, namedState("Legacy"));
    const epoch = getAccountScopeEpoch();
    configureAccountScope(null);
    expect(getAccountScopeEpoch()).toBe(epoch);
    await expect(loadState()).rejects.toThrow(/Sign in/);
    configureAccountScope("account-a");
    expect(getAccountScopeEpoch()).toBeGreaterThan(epoch);
    const accountEpoch = getAccountScopeEpoch();
    configureAccountScope("account-a");
    expect(getAccountScopeEpoch()).toBe(accountEpoch);
    expect(await loadState()).toEqual(initialState());
    await saveState(namedState("Alice"));
    expect(memory.get(stateKey)).toEqual(namedState("Legacy"));
    configureAccountScope(null);
    expect(getAccountScopeEpoch()).toBeGreaterThan(accountEpoch);
    await expect(loadState()).rejects.toThrow(/Sign in/);
  });

  it("requires an account for every local data operation", async () => {
    expect(() => accountStorageKey(stateKey)).toThrow(/Sign in/);
    expect(() => configureAccountScope(" ")).toThrow(/account ID/);
    await expect(loadState()).rejects.toThrow(/Sign in/);
    await expect(saveState(initialState())).rejects.toThrow(/Sign in/);
    await expect(listSnapshots()).rejects.toThrow(/Sign in/);
    expect(() => recordSnapshot(initialState())).toThrow(/Sign in/);
    await expect(restoreSnapshot("missing")).rejects.toThrow(/Sign in/);
    await expect(clearSnapshots()).rejects.toThrow(/Sign in/);
    await expect(getSyncPairing()).rejects.toThrow(/Sign in/);
    await expect(saveSyncPairing("a".repeat(64))).rejects.toThrow(/Sign in/);
    await expect(clearSyncPairing()).rejects.toThrow(/Sign in/);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("isolates state, recovery history and pairing, leaving legacy data untouched", async () => {
    const legacy = [
      [stateKey, namedState("Legacy")],
      [snapshotsKey, [{ id: "legacy", createdAt: "2026-12-01T10:00:00Z", state: namedState("Legacy") }]],
      [pairingKey, "f".repeat(64)],
    ] as const;
    for (const [key, value] of legacy) memory.set(key, structuredClone(value));
    configureAccountScope("account:a");
    const firstKey = accountStorageKey(stateKey);
    expect(await loadState()).toEqual(initialState());
    expect(await listSnapshots()).toEqual([]);
    expect(await getSyncPairing()).toBeUndefined();
    await saveState(namedState("Alice"));
    await recordSnapshot(namedState("Alice"));
    await saveSyncPairing("a".repeat(64));

    configureAccountScope("account%3Aa");
    expect(accountStorageKey(stateKey)).not.toBe(firstKey);
    expect(await loadState()).toEqual(initialState());
    expect(await listSnapshots()).toEqual([]);
    expect(await getSyncPairing()).toBeUndefined();
    await saveState(namedState("Bob"));
    await recordSnapshot(namedState("Bob"));
    await saveSyncPairing("b".repeat(64));
    await clearSnapshots();
    await clearSyncPairing();
    expect((await loadState()).profile.name).toBe("Bob");
    expect(await listSnapshots()).toEqual([]);
    expect(await getSyncPairing()).toBeUndefined();

    configureAccountScope("account:a");
    expect((await loadState()).profile.name).toBe("Alice");
    expect((await listSnapshots())[0].state.profile.name).toBe("Alice");
    expect(await getSyncPairing()).toBe("a".repeat(64));
    for (const [key, value] of legacy) expect(memory.get(key)).toEqual(value);
  });

  it("keeps queued snapshots and restores bound to their originating account", async () => {
    configureAccountScope("async-a");
    const pendingRead = deferred<unknown>();
    vi.mocked(get).mockImplementationOnce(() => pendingRead.promise);
    const savingA = recordSnapshot(namedState("Alice"));
    // Allow the queued operation to start its read, then switch during the await.
    await Promise.resolve();
    await Promise.resolve();
    configureAccountScope("async-b");
    await recordSnapshot(namedState("Bob"));
    pendingRead.resolve(undefined);
    await savingA;
    expect((await listSnapshots())[0].state.profile.name).toBe("Bob");

    configureAccountScope("async-a");
    const snapshots = await listSnapshots();
    const restoringA = restoreSnapshot(snapshots[0].id);
    configureAccountScope("async-b");
    expect((await restoringA).profile.name).toBe("Alice");
    expect((await listSnapshots())[0].state.profile.name).toBe("Bob");
  });

  it("serializes clearing and subsequent snapshots within the captured account", async () => {
    configureAccountScope("clear-a");
    const generationA = snapshotGeneration();
    const pendingRead = deferred<unknown>();
    vi.mocked(get).mockImplementationOnce(() => pendingRead.promise);
    const oldSave = recordSnapshot(namedState("Old Alice"));
    await Promise.resolve();
    await Promise.resolve();
    const clearingA = clearSnapshots();
    const newSave = recordSnapshot(namedState("New Alice"));
    expect(snapshotGeneration()).not.toBe(generationA);
    configureAccountScope("clear-b");
    const generationB = snapshotGeneration();
    expect(generationB).not.toBe(generationA);
    await recordSnapshot(namedState("Bob"));
    pendingRead.resolve(undefined);
    await Promise.all([oldSave, clearingA, newSave]);
    expect(snapshotGeneration()).toBe(generationB);
    expect((await listSnapshots())[0].state.profile.name).toBe("Bob");
    configureAccountScope("clear-a");
    expect((await listSnapshots()).map((s) => s.state.profile.name)).toEqual(["New Alice"]);
  });

  it("captures state and pairing write keys before their asynchronous completion", async () => {
    const writes: Array<() => void> = [];
    vi.mocked(set).mockImplementation((key, value) => new Promise<void>((resolve) => {
      writes.push(() => {
        memory.set(String(key), structuredClone(value));
        resolve();
      });
    }));
    configureAccountScope("write-a");
    const stateWrite = saveState(namedState("Alice"));
    const pairingWrite = saveSyncPairing("a".repeat(64));
    configureAccountScope("write-b");
    writes.forEach((complete) => complete());
    await Promise.all([stateWrite, pairingWrite]);
    expect(await loadState()).toEqual(initialState());
    expect(await getSyncPairing()).toBeUndefined();
    configureAccountScope("write-a");
    expect((await loadState()).profile.name).toBe("Alice");
    expect(await getSyncPairing()).toBe("a".repeat(64));
  });

  it("binds a queued state saver before an account switch or sign out", async () => {
    configureAccountScope("queued-a");
    const saveAlice = createStateSaver();
    configureAccountScope("queued-b");
    await saveAlice(namedState("Alice"));
    expect(await loadState()).toEqual(initialState());
    configureAccountScope(null);
    await saveAlice(namedState("Alice final save"));
    expect(() => createStateSaver()).toThrow(/Sign in/);
    configureAccountScope("queued-a");
    expect((await loadState()).profile.name).toBe("Alice final save");
  });
});
