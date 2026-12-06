import { compactCloudTracks } from "../../coaching/tracks";
import { get, set, del } from "idb-keyval";
import type { AppState } from "../../types";
import { parseBackup, withoutCoachingSync } from "../../lib/storage";
import { accountStorageKey } from "../../lib/accountScope";
const SNAPSHOT_KEY = "trainkit-versioned-snapshots-v1";
export const SNAPSHOT_BUDGET_BYTES = 25 * 1024 * 1024;
const enc = new TextEncoder(),
  dec = new TextDecoder();
const encode = (data: Uint8Array) => {
  let result = "";
  for (const n of data) result += String.fromCharCode(n);
  return btoa(result);
};
const decode = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function key(passphrase: string, salt: Uint8Array, usage: KeyUsage[]) {
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt.buffer as ArrayBuffer,
      iterations: 310000,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    usage,
  );
}
export async function encryptBackup(
  state: AppState,
  passphrase: string,
): Promise<string> {
  if (passphrase.length < 12)
    throw new Error(
      "Use a passphrase of at least 12 characters. Keep it somewhere safe; it cannot be recovered.",
    );
  if (!crypto.subtle)
    throw new Error("Encrypted backups require a secure browser context.");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(passphrase, salt, ["encrypt"]),
    enc.encode(JSON.stringify(withoutCoachingSync(compactCloudTracks(state)))),
  );
  return JSON.stringify({
    format: "trainkit-encrypted",
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: 310000,
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(ciphertext)),
  });
}
export async function decryptBackup(
  text: string,
  passphrase: string,
): Promise<AppState> {
  if (text.length > 70 * 1024 * 1024) throw new Error("Backup is too large.");
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error("This is not a Trainkit encrypted backup.");
  }
  if (
    !v ||
    v.format !== "trainkit-encrypted" ||
    v.version !== 1 ||
    v.kdf !== "PBKDF2-SHA256" ||
    v.iterations !== 310000 ||
    typeof v.salt !== "string" ||
    typeof v.iv !== "string" ||
    typeof v.ciphertext !== "string"
  )
    throw new Error("Unsupported encrypted backup.");
  let plaintext: ArrayBuffer;
  try {
    const salt = decode(v.salt),
      iv = decode(v.iv),
      data = decode(v.ciphertext);
    if (salt.length !== 16 || iv.length !== 12 || data.length < 16)
      throw new Error();
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      await key(passphrase, salt, ["decrypt"]),
      data,
    );
  } catch {
    throw new Error(
      "Could not unlock the backup. Check the passphrase; the file may also be damaged.",
    );
  }
  return parseBackup(dec.decode(plaintext));
}
export interface LocalSnapshot {
  id: string;
  createdAt: string;
  state: AppState;
  preserved?: boolean;
}
interface SnapshotScope {
  writeQueue: Promise<void>;
  generation: number;
}
const scopes = new Map<string, SnapshotScope>();
let nextGeneration = 0;
function snapshotScope(storageKey: string): SnapshotScope {
  let scope = scopes.get(storageKey);
  if (!scope) {
    scope = { writeQueue: Promise.resolve(), generation: ++nextGeneration };
    scopes.set(storageKey, scope);
  }
  return scope;
}
export const snapshotGeneration = () =>
  snapshotScope(accountStorageKey(SNAPSHOT_KEY)).generation;
async function listSnapshotsAt(storageKey: string): Promise<LocalSnapshot[]> {
  const saved: unknown = await get(storageKey);
  if (!Array.isArray(saved)) return [];
  return saved
    .filter((s): s is LocalSnapshot => {
      try {
        return (
          typeof s.id === "string" &&
          typeof s.createdAt === "string" &&
          !!parseBackup(JSON.stringify(s.state))
        );
      } catch {
        return false;
      }
    })
    .slice(0, 10);
}
export async function listSnapshots(): Promise<LocalSnapshot[]> {
  return listSnapshotsAt(accountStorageKey(SNAPSHOT_KEY));
}
export function recordSnapshot(
  state: AppState,
  now = new Date(),
  preserved = false,
): Promise<void> {
  const storageKey = accountStorageKey(SNAPSHOT_KEY);
  const scope = snapshotScope(storageKey);
  const snapshot = parseBackup(JSON.stringify(withoutCoachingSync(compactCloudTracks(state))));
  const epoch = scope.generation;
  scope.writeQueue = scope.writeQueue
    .catch(() => {})
    .then(async () => {
      if (epoch !== scope.generation) return;
      const saved = await listSnapshotsAt(storageKey);
      if (epoch !== scope.generation) return;
      if (
        !preserved &&
        saved[0] &&
        JSON.stringify(saved[0].state) === JSON.stringify(snapshot)
      )
        return;
      // Keep the latest version and hourly history; rapid edits do not evict a whole day's recovery points.
      const hour = now.toISOString().slice(0, 13);
      const history = saved.filter(
        (s) => s.preserved || s.createdAt.slice(0, 13) !== hour,
      );
      const latest: LocalSnapshot = {
        id: crypto.randomUUID(),
        createdAt: now.toISOString(),
        state: snapshot,
        ...(preserved ? { preserved: true } : {}),
      };
      let bytes = new TextEncoder().encode(JSON.stringify(latest)).length;
      if (bytes > SNAPSHOT_BUDGET_BYTES)
        throw new Error(
          "Training data exceeds the 25 MB local recovery budget. Export an encrypted backup to protect this version.",
        );
      const bounded = [latest];
      for (const previous of history) {
        const size = new TextEncoder().encode(JSON.stringify(previous)).length;
        if (bounded.length >= 10 || bytes + size > SNAPSHOT_BUDGET_BYTES)
          continue;
        bounded.push(previous);
        bytes += size;
      }
      try {
        await set(storageKey, bounded);
      } catch {
        // A large retained history may hit an iPhone quota even below our budget.
        // Retry once with the newest version; do not keep a misleading stale history.
        try {
          await set(storageKey, [latest]);
        } catch {
          throw new Error(
            "Local recovery could not be saved: device storage may be full or unavailable. Export an encrypted backup.",
          );
        }
      }
    });
  return scope.writeQueue;
}
export async function restoreSnapshot(id: string): Promise<AppState> {
  const storageKey = accountStorageKey(SNAPSHOT_KEY);
  const scope = snapshotScope(storageKey);
  await scope.writeQueue.catch(() => {});
  const snapshot = (await listSnapshotsAt(storageKey)).find((s) => s.id === id);
  if (!snapshot) throw new Error("That local snapshot is no longer available.");
  return parseBackup(JSON.stringify(snapshot.state));
}
export async function clearSnapshots(): Promise<void> {
  const storageKey = accountStorageKey(SNAPSHOT_KEY);
  const scope = snapshotScope(storageKey);
  scope.generation = ++nextGeneration;
  scope.writeQueue = scope.writeQueue.catch(() => {}).then(() => del(storageKey));
  await scope.writeQueue;
}
