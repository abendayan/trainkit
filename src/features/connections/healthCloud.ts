import type { AppState } from "../../types";
import { captureRequestSession } from "../auth/session";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import { defaultConnections, mergeNativeHealth, normalizeNativeHealth, validNativeWorkoutMeasurements } from "./model";
import type { NativeSample } from "./model";

export interface HealthCloudSnapshot {
  records: NativeSample[];
  lastSyncedAt: string | null;
  readEpoch?: number;
}
let readEpoch = 0;
export const currentHealthReadEpoch = () => readEpoch;
export const invalidateHealthCloudReads = () => { readEpoch++; };
export async function pauseHealthCloud(): Promise<void> {
  invalidateHealthCloudReads();
  if (nativeHealthAvailable()) {
    const session = captureRequestSession();
    await nativeCall("disableHealthSync", { userId: session.userId, sessionId: session.sessionId });
    session.assertCurrent();
  }
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const endpoint = () => nativeHealthAvailable() ? "https://trainkit.dev/api/health" : "/api/health";

async function request(session: ReturnType<typeof captureRequestSession>, method: string, query = "") {
  const authorization = await session.authorization();
  const response = await fetch(endpoint() + query, {
    method, headers: { Authorization: authorization }, cache: "no-store",
    credentials: nativeHealthAvailable() ? "omit" : "same-origin", redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  session.assertCurrent();
  if (!response.ok) {
    if (response.status === 409) throw new SnapshotChanged();
    throw new Error(response.status === 401 || response.status === 403
      ? "Sign in again to read your synced Health records."
      : "Health sync could not reach your account. Your saved records are unchanged; try again later.");
  }
  const text = await response.text();
  session.assertCurrent();
  if (text.length > 2 * 1024 * 1024) throw new Error("Health sync returned an oversized page.");
  return JSON.parse(text) as unknown;
}
class SnapshotChanged extends Error {
  constructor() { super("Health records changed during sync. Retry shortly."); }
}
export const isHealthSnapshotChanged = (error: unknown): boolean => error instanceof SnapshotChanged;

function validRecord(value: unknown): value is NativeSample {
  if (!value || typeof value !== "object") return false;
  const r = value as NativeSample;
  if (typeof r.id !== "string" || !uuid.test(r.id) || !["workout", "sleep", "restingHeartRate", "hrv"].includes(r.type) ||
      typeof r.sourceName !== "string" || r.sourceName.length > 150 || typeof r.sourceBundle !== "string" || r.sourceBundle.length > 140 ||
      typeof r.day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(r.day) || !Number.isFinite(Date.parse(r.day)) || new Date(r.day).toISOString().slice(0, 10) !== r.day ||
      !Number.isFinite(Date.parse(r.start)) || !Number.isFinite(Date.parse(r.end)) || Date.parse(r.end) < Date.parse(r.start) || !validNativeWorkoutMeasurements(r)) return false;
  if (r.type === "workout") return ["run", "bike", "swim"].includes(r.sport ?? "") && typeof r.durationMin === "number" && Number.isFinite(r.durationMin) && r.durationMin > 0 && r.durationMin <= 10080 &&
    (r.distanceKm === undefined || (Number.isFinite(r.distanceKm) && r.distanceKm > 0 && r.distanceKm <= 10000));
  if (r.type === "sleep") return Date.parse(r.end) > Date.parse(r.start) && Date.parse(r.end) - Date.parse(r.start) <= 86400000;
  return typeof r.value === "number" && Number.isFinite(r.value) && r.value > 0 && r.value <= (r.type === "hrv" ? 1000 : 300);
}

/** Complete the stable revision before applying any page to local analysis. */
export async function readHealthCloud(): Promise<HealthCloudSnapshot> {
  const session = captureRequestSession();
  const epoch = readEpoch;
  const assertCurrent = () => {
    session.assertCurrent();
    if (epoch !== readEpoch) throw new Error("Health sharing changed during this download. Refresh again.");
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const records: NativeSample[] = [];
      const seen = new Set<string>();
      const cursors = new Set<string>();
      let cursor: string | null = null;
      let revision: string | undefined, generation: string | undefined, count: number | undefined;
      let lastSyncedAt: string | null = null;
      for (let page = 0; page < 201; page++) {
        const data = await request(session, "GET", cursor ? `?cursor=${encodeURIComponent(cursor)}` : "") as Record<string, unknown>;
        assertCurrent();
        if (!data || !uuid.test(String(data.generation)) || !uuid.test(String(data.revision)) || !Number.isInteger(data.recordCount) || Number(data.recordCount) < 0 || Number(data.recordCount) > 100000 ||
            !Array.isArray(data.records) || data.records.length > 1000 || !data.records.every(validRecord) ||
            (data.nextCursor !== null && (typeof data.nextCursor !== "string" || !data.nextCursor || data.nextCursor.length > 2000)) ||
            (data.lastSyncedAt !== null && (typeof data.lastSyncedAt !== "string" || !Number.isFinite(Date.parse(data.lastSyncedAt)))))
          throw new Error("Health sync returned an invalid snapshot. Your records are unchanged.");
        if (revision && (data.revision !== revision || data.generation !== generation || data.recordCount !== count)) throw new SnapshotChanged();
        revision = String(data.revision); generation = String(data.generation); count = Number(data.recordCount);
        lastSyncedAt = data.lastSyncedAt as string | null;
        for (const record of data.records as NativeSample[]) {
          if (seen.has(record.id)) throw new Error("Health sync returned duplicate records.");
          seen.add(record.id); records.push(record);
        }
        if (records.length > 100000 || records.length > count) throw new Error("Health snapshot exceeds its expected size.");
        cursor = data.nextCursor as string | null;
        if (cursor === null) {
          if (records.length !== count) throw new Error("Health snapshot is incomplete. Retry to keep your records consistent.");
          return { records, lastSyncedAt, readEpoch: epoch };
        }
        if (cursors.has(cursor)) throw new Error("Health sync pagination did not advance.");
        cursors.add(cursor);
      }
      throw new Error("Health sync exceeded its page limit.");
    } catch (error) {
      if (!(error instanceof SnapshotChanged) || attempt === 2) throw error;
    }
  }
  throw new Error("Health records changed during sync. Retry shortly.");
}

export async function deleteHealthCloud(): Promise<void> {
  invalidateHealthCloudReads();
  await request(captureRequestSession(), "DELETE");
  // Also fence downloads that began while the deletion was in flight.
  invalidateHealthCloudReads();
}

const metricKey = (metric: { date: string; source: string }) => `${metric.date}\0${metric.source}`;

/** Only replace records previously owned by the cloud feed; manual logs survive. */
export function mergeHealthCloud(state: AppState, snapshot: HealthCloudSnapshot): AppState {
  if (snapshot.readEpoch !== undefined && snapshot.readEpoch !== readEpoch)
    throw new Error("Health sharing changed during this download. Refresh again.");
  const queriedAt = snapshot.lastSyncedAt ?? new Date().toISOString();
  const result = { samples: snapshot.records, queriedAt };
  const normalized = normalizeNativeHealth(result);
  const previous = state.connections?.healthCloud;
  const workoutIds = new Set(normalized.workouts.map(workout => workout.id));
  const oldWorkoutIds = new Set(previous?.workoutIds ?? []);
  const oldDaily = new Set(previous?.dailyKeys ?? []), oldRecovery = new Set(previous?.recoveryKeys ?? []);
  // Earlier companions used uppercase UUID strings; preserve annotations while
  // converging only known HealthKit identities, leaving XML/manual imports alone.
  const canonicalId = (id: string) => /^healthkit-[a-f0-9-]{36}$/i.test(id) && uuid.test(id.slice(10)) ? `healthkit-${id.slice(10).toLowerCase()}` : id;
  const canonicalOldIds = new Set([...oldWorkoutIds].map(canonicalId));
  const canonical = new Map<string, AppState["workouts"][number]>();
  for (const workout of state.workouts) {
    const id = workout.source === "apple-health" ? canonicalId(workout.id) : workout.id;
    const old = canonical.get(id);
    canonical.set(id, old ? {
      ...old, ...workout, id,
      intent: workout.intent === "unspecified" ? old.intent : workout.intent,
      rpe: workout.rpe ?? old.rpe, notes: workout.notes ?? old.notes,
      benchmark: workout.benchmark ?? old.benchmark,
    } : { ...workout, id });
  }
  const base = {
    ...state,
    workouts: [...canonical.values()].filter(workout => !canonicalOldIds.has(workout.id) || workoutIds.has(workout.id) || workout.source !== "apple-health"),
    dailyMetrics: state.dailyMetrics.filter(metric => !oldDaily.has(metricKey(metric))),
    recoveryMetrics: (state.recoveryMetrics ?? []).filter(metric => !oldRecovery.has(metricKey(metric))),
  };
  const merged = mergeNativeHealth(base, result);
  return {
    ...merged,
    connections: {
      ...(state.connections ?? defaultConnections()),
      healthCloudPaused: false,
      healthCloud: {
        workoutIds: [...workoutIds], dailyKeys: normalized.dailyMetrics.map(metricKey),
        recoveryKeys: (normalized.recoveryMetrics ?? []).map(metricKey),
        ...(snapshot.lastSyncedAt ? { lastSyncedAt: snapshot.lastSyncedAt } : {}),
      },
    },
  };
}
