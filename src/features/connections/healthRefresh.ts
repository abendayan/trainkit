import type { HealthCloudSnapshot } from "./healthCloud";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { captureRequestSession } from "../auth/session";

export type NativeHealthStatus = {
  available: boolean; enabled: boolean; status: string; pending: boolean;
  backgroundDeliveryEnabled: boolean; lastSyncedAt: string | null;
  lastError: string | null; message: string;
  lastAttemptAt?: string|null;
  uploadedSamples?: number; skippedSamples?: number;
  historyImportComplete?: boolean; historyStart?: string; workoutMetricsEnabled?: boolean;
  recentWorkoutsReady?: boolean;
  detailSyncEnabled?: boolean; detailSyncBusy?: boolean; detailSyncRoute?: boolean;
  detailSyncConsentId?: string|null; detailSyncHistoryDays?: number;
  detailUploadedWorkouts?: number; detailLastSyncedAt?: string|null; detailLastError?: string|null;
};
export type HealthRefreshProgress = {
  nativeStatus: NativeHealthStatus | null;
  downloading: boolean; retrying: boolean; error: string | null;
  lastDownloadedAt: string | null; recordCount: number | null;
};
export const emptyHealthProgress = (): HealthRefreshProgress => ({
  nativeStatus: null, downloading: false, retrying: false, error: null,
  lastDownloadedAt: null, recordCount: null,
});
export const healthImportInProgress = (status: NativeHealthStatus | null) => !!status?.enabled &&
  ((status.status === "syncing" && status.detailSyncBusy !== true) || status.pending || status.historyImportComplete === false);

// New native builds expose an independently acknowledged recent-workout lane.
// Keep the original wait behavior for older installed app versions.
const deferHealthDownload = (status: NativeHealthStatus | null) =>
  status?.recentWorkoutsReady === undefined ? healthImportInProgress(status) :
    !!status.enabled && status.status === "syncing" && !status.recentWorkoutsReady;

/** Native bridge data is checked before it influences scheduling or rendering. */
export function parseNativeHealthStatus(value: unknown): NativeHealthStatus {
  if (!value || typeof value !== "object") throw new Error("Could not check Health upload progress.");
  const status = value as NativeHealthStatus;
  if (typeof status.available !== "boolean" || typeof status.enabled !== "boolean" ||
      typeof status.pending !== "boolean" || typeof status.status !== "string" ||
      !(status.lastSyncedAt === null || typeof status.lastSyncedAt === "string") ||
      !(status.lastError === null || typeof status.lastError === "string") ||
      (status.historyImportComplete !== undefined && typeof status.historyImportComplete !== "boolean") ||
      (status.recentWorkoutsReady !== undefined && typeof status.recentWorkoutsReady !== "boolean") ||
      (status.workoutMetricsEnabled !== undefined && typeof status.workoutMetricsEnabled !== "boolean") ||
      (status.historyStart !== undefined && (typeof status.historyStart !== "string" || !Number.isFinite(Date.parse(status.historyStart)))) ||
      [status.detailSyncEnabled,status.detailSyncBusy,status.detailSyncRoute].some(v=>v!==undefined&&typeof v!=="boolean") ||
      [status.lastAttemptAt,status.detailSyncConsentId,status.detailLastSyncedAt,status.detailLastError].some(v=>v!==undefined&&v!==null&&typeof v!=="string") ||
      (status.detailSyncHistoryDays!==undefined&&![7,28,84].includes(status.detailSyncHistoryDays)) ||
      [status.uploadedSamples, status.skippedSamples,status.detailUploadedWorkouts].some(count => count !== undefined && (!Number.isSafeInteger(count) || count < 0)))
    throw new Error("Could not check Health upload progress.");
  return status;
}

type Options = {
  current: () => boolean;
  allowed: () => boolean;
  visible: () => boolean;
  status?: () => Promise<NativeHealthStatus>;
  read: () => Promise<HealthCloudSnapshot>;
  apply: (snapshot: HealthCloudSnapshot) => void;
  publish: (progress: HealthRefreshProgress) => void;
};

// A stopped React effect may still have a fetch in flight. Serialize across remounts
// as well as triggers so account transitions and Strict Mode cannot double-page a feed.
let readTail: Promise<void> = Promise.resolve();
function exclusiveRead(current: () => boolean, read: Options["read"]) {
  const result = readTail.then(() => {
    if (!current()) throw new Error("Health download was cancelled.");
    return read();
  });
  readTail = result.then(() => undefined, () => undefined);
  return result;
}

/** One reader, coalesced triggers, and delayed retries; stopping fences every continuation. */
export function createHealthRefresh(options: Options) {
  let stopped = false, running = false, wanted = false, manual = false, retry = 0;
  let uploadVersion: string | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let progress = emptyHealthProgress();
  const waiters = new Set<{ resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const current = () => !stopped && options.current();
  const publish = (patch: Partial<HealthRefreshProgress>) => {
    if (!current()) return;
    progress = { ...progress, ...patch }; options.publish(progress);
  };
  const settle = (error?: Error) => {
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      if (error) waiter.reject(error); else waiter.resolve();
    }
    waiters.clear();
  };
  const scheduleRetry = () => {
    if (retryTimer || retry >= 5 || !current()) return;
    const delay = [1500, 3000, 6000, 12000, 20000][retry++];
    publish({ retrying: true });
    retryTimer = setTimeout(() => { retryTimer = undefined; void tick(); }, delay);
  };
  const tick = async () => {
    if (!current() || running || retryTimer || !options.visible()) return;
    running = true;
    let failed = false;
    try {
      if (options.status) {
        const status = await options.status();
        if (!current()) return;
        const version = `${status.lastSyncedAt ?? ""}/${status.uploadedSamples ?? ""}/${status.historyImportComplete ?? ""}/${status.recentWorkoutsReady ?? ""}/${status.status}`;
        if (uploadVersion !== version) { wanted = true; uploadVersion = version; }
        publish({ nativeStatus: status });
        if (deferHealthDownload(status)) return;
      }
      if ((!manual && !options.allowed()) || !wanted) return;
      wanted = false;
      publish({ downloading: true, retrying: false, error: null });
      const snapshot = await exclusiveRead(current, options.read);
      if (!current()) return;
      // Recheck pause/account after the network await; explicit refresh resumes downloads.
      if (!manual && !options.allowed()) return;
      options.apply(snapshot);
      retry = 0;
      publish({ lastDownloadedAt: new Date().toISOString(), recordCount: snapshot.records.length, error: null });
      if (!wanted) { manual = false; settle(); }
    } catch (reason) {
      if (!current()) return;
      failed = true; wanted = true;
      const error = reason instanceof Error && reason.message ? reason : new Error("Health download could not finish. Your saved records are unchanged.");
      publish({ error: error.message });
      if (retry >= 5) { wanted = false; manual = false; settle(error); publish({ retrying: false }); }
      else scheduleRetry();
    } finally {
      running = false;
      publish({ downloading: false });
      if (!failed && wanted && current() && (manual || options.allowed()) && !deferHealthDownload(progress.nativeStatus)) {
        // A trigger received during a read gets one follow-up, never a parallel read.
        if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = undefined; void tick(); }, 250);
      }
    }
  };
  return {
    poll: () => { void tick(); },
    trigger: () => { if (current()) { wanted = true; retry = 0; void tick(); } },
    request: () => {
      if (!current()) return Promise.reject(new Error("Your account changed. Try again from your current account."));
      wanted = true; manual = true; retry = 0;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
      const promise = new Promise<void>((resolve, reject) => {
        const waiter = { resolve, reject, timer: setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error(deferHealthDownload(progress.nativeStatus)
            ? "Health history is still uploading. Import and download will continue automatically while Trainkit is open."
            : "Health download is taking longer than expected. Automatic retries will continue; your saved records are unchanged."));
        }, 60000) };
        waiters.add(waiter);
      });
      void tick(); return promise;
    },
    stop: () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      settle(new Error("Health download was cancelled because your account or connection changed."));
    },
  };
}

let registered: { epoch: number; request: () => Promise<void>; progress: HealthRefreshProgress } | null = null;
export const HEALTH_PROGRESS_EVENT = "trainkit-health-download-progress";
export function registerHealthRefresh(epoch: number, request: () => Promise<void>) {
  const connection = { epoch, request, progress: emptyHealthProgress() };
  registered = connection;
  return {
    publish: (progress: HealthRefreshProgress) => {
      if (registered !== connection || epoch !== getAccountScopeEpoch()) return;
      connection.progress = progress;
      window.dispatchEvent(new CustomEvent(HEALTH_PROGRESS_EVENT));
    },
    remove: () => { if (registered === connection) registered = null; },
  };
}
export function currentHealthProgress(): HealthRefreshProgress {
  return registered?.epoch === getAccountScopeEpoch() ? registered.progress : emptyHealthProgress();
}
export async function requestHealthCloudRefresh(): Promise<void> {
  const session = captureRequestSession();
  const connection = registered;
  if (!connection || connection.epoch !== getAccountScopeEpoch())
    throw new Error("Health downloads are not ready yet. Reopen the connection panel and retry.");
  await connection.request();
  session.assertCurrent();
}
