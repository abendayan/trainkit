import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import type { AppState } from "../../types";
import { defaultConnections } from "./model";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import HealthCloudConnection from "./HealthCloudConnection";
import CoachingSyncPanel from "./CoachingSyncPanel";
import CoachingDeliverySettings from "./CoachingDeliverySettings";
import type {DeliveryController} from "./useCoachingDelivery";
import type {CoachingSyncController} from "./useCoachingSync";
import { mergeHealthCloud, pauseHealthCloud, readHealthCloud, currentHealthReadEpoch } from "./healthCloud";
import { createHealthRefresh, parseNativeHealthStatus, registerHealthRefresh } from "./healthRefresh";
import { captureRequestSession } from "../auth/session";
import {
  clearSnapshots,
  decryptBackup,
  encryptBackup,
  listSnapshots,
  recordSnapshot,
  restoreSnapshot,
  snapshotGeneration,
} from "./backup";
import type { LocalSnapshot } from "./backup";
import CloudTransfer from "./CloudTransfer";
import NativeCalendar from "./NativeCalendar";
export { default as NativeCalendar } from "./NativeCalendar";
export { clearSyncPairing } from "./cloud";
export {
  defaultConnections,
  validateConnections,
  normalizeNativeHealth,
  mergeNativeHealth,
} from "./model";
export type { ConnectionsState } from "./model";
export {
  clearSnapshots,
  recordSnapshot,
  listSnapshots,
  restoreSnapshot,
} from "./backup";

/** Mount once against the verified account: recovery points and cloud Health reads. */
export function useConnections(
  state: AppState,
  onChange: Dispatch<SetStateAction<AppState>>,
  disabled = false,
  onBackupError?: (message: string) => void,
) {
  const latest = useRef({ state, onChange, disabled, onBackupError });
  latest.current = { state, onChange, disabled, onBackupError };
  useEffect(() => {
    if (disabled) return;
    const accountEpoch = getAccountScopeEpoch();
    const epoch = snapshotGeneration();
    const meaningful = !!(
      state.profile.name ||
      state.profile.weeklyBudgetMin !== 300 ||
      state.profile.daysAvailable.join(",") !== "1,2,3,4,5,6,0" ||
      state.planning ||
      state.insights ||
      state.athlete ||
      state.connections?.healthEnabled ||
      state.enrollments.length ||
      state.workouts.length ||
      state.checkIns.length ||
      state.dailyMetrics.length ||
      state.recoveryMetrics?.length ||
      state.personalPlans?.length ||
      Object.keys(state.overrides).length
    );
    if (!meaningful) return;
    const timer = setTimeout(() => {
      if (accountEpoch === getAccountScopeEpoch() && epoch === snapshotGeneration())
        void recordSnapshot(state).catch((error) => {
          const message =
            error instanceof Error
              ? error.message
              : "Local recovery could not be saved. Export an encrypted backup.";
          if (accountEpoch !== getAccountScopeEpoch()) return;
          latest.current.onBackupError?.(message);
          window.dispatchEvent(
            new CustomEvent("trainkit-recovery-error", { detail: message }),
          );
        });
    }, 1200);
    return () => clearTimeout(timer);
  }, [state, disabled]);
  useEffect(() => {
    if (disabled) return;
    let active = true;
    const accountEpoch = getAccountScopeEpoch();
    const session = captureRequestSession();
    const native = nativeHealthAvailable();
    const isCurrent = () => {
      try { session.assertCurrent(); } catch { return false; }
      return active && accountEpoch === getAccountScopeEpoch() && !latest.current.disabled;
    };
    const controller = createHealthRefresh({
      current: isCurrent,
      allowed: () => !latest.current.state.connections?.healthCloudPaused,
      visible: () => document.visibilityState !== "hidden",
      status: native ? async () => {
        session.assertCurrent();
        const result = await nativeCall<unknown>("healthSyncStatus", { userId: session.userId, sessionId: session.sessionId });
        session.assertCurrent();
        return parseNativeHealthStatus(result);
      } : undefined,
      read: readHealthCloud,
      apply: snapshot => {
        if (!isCurrent()) return;
        const next = latest.current;
        const epoch=currentHealthReadEpoch();
        const merged=mergeHealthCloud(next.state,snapshot);
        // A detailed import or athlete edit may have been queued after the
        // aggregate download. Merge against the actual current state.
        next.onChange(current => !isCurrent()||currentHealthReadEpoch()!==epoch
          ? current : current===next.state?merged:mergeHealthCloud(current,snapshot));
      },
      publish: progress => registration.publish(progress),
    });
    const registration = registerHealthRefresh(accountEpoch, controller.request);
    const resume = () => controller.trigger();
    const completed = () => {
      // Native event detail is a hint only: the controller rechecks account and status.
      if (isCurrent()) controller.trigger();
    };
    controller.trigger();
    const interval = window.setInterval(() => native ? controller.poll() : controller.trigger(), native ? 4000 : 300000);
    const periodic = native ? window.setInterval(resume, 300000) : undefined;
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("trainkit-foreground", resume);
    window.addEventListener("online", resume);
    window.addEventListener("trainkit-health-sync", completed);
    return () => {
      active = false; controller.stop(); registration.remove();
      window.clearInterval(interval); if (periodic) window.clearInterval(periodic);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("trainkit-foreground", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("trainkit-health-sync", completed);
    };
  }, [disabled]);
}
export function ConnectionsHub({
  state,
  onChange,
  disabled = false,
  coachingSync,coachingDelivery,initialSection="health",
}: {
  state: AppState;
  onChange: (next: AppState) => void;
  disabled?: boolean;
  coachingSync?: CoachingSyncController;
  coachingDelivery?: DeliveryController;
  initialSection?: string;
}) {
  const [section, setSection] = useState(initialSection);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [passphrase, setPassphrase] = useState(""),
    [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]),
    [restoreCandidate, setRestoreCandidate] = useState<AppState>();
  const latest = useRef(state);
  latest.current = state;
  const native = nativeHealthAvailable();
  useEffect(() => {
    const failed = (event: Event) =>
      setMessage(
        event instanceof CustomEvent && typeof event.detail === "string"
          ? event.detail
          : "Local recovery points could not be saved. Export an encrypted backup to protect your changes.",
      );
    window.addEventListener("trainkit-recovery-error", failed);
    return () => window.removeEventListener("trainkit-recovery-error", failed);
  }, []);
  useEffect(() => {
    void listSnapshots()
      .then(setSnapshots)
      .catch(() => setMessage("Local recovery points could not be read."));
  }, [state]);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const exportBackup = () =>
    run(async () => {
      const accountEpoch = getAccountScopeEpoch();
      const encrypted = await encryptBackup(latest.current, passphrase);
      if (accountEpoch !== getAccountScopeEpoch()) return;
      if (native) await nativeCall("shareBackup", { text: encrypted });
      else {
        const url = URL.createObjectURL(
          new Blob([encrypted], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = `trainkit-${new Date().toISOString().slice(0, 10)}.encrypted.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setPassphrase("");
      setMessage(
        "Encrypted backup prepared. Save it and keep the passphrase separately.",
      );
    });
  return (
    <div className="connections-hub">
      <div className="section-switcher" role="group" aria-label="Connection settings">
        {[["health", "Apple Health"], ["coaching", "Coaching sync"], ["delivery", "Coaching delivery"], ["calendar", "Calendar"], ["backup", "Backups"], ["transfer", "Device transfer"]].map(([id, label]) => <button key={id} aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>)}
      </div>
      {section === "health" && <HealthCloudConnection state={state} onChange={onChange} disabled={disabled || busy} />}
      {section === "coaching" && coachingSync && <CoachingSyncPanel state={state} controller={coachingSync} disabled={disabled || busy}/>}
      {section === "delivery" && coachingDelivery && <CoachingDeliverySettings controller={coachingDelivery} disabled={disabled || busy}/>}
      {section === "backup" && <section className="panel form">
        <h2>Backups & recovery</h2>
        <p>
          Plans, logs and check-ins are stored on this device. Apple Health summaries and opted-in detailed recordings sync separately when connected. Export an encrypted backup or use encrypted
          device transfer; local recovery points cannot protect against device
          loss or clearing browser storage.
        </p>
        <p>Use a passphrase to protect a new backup, or enter a backup’s existing passphrase to unlock it. Keep it safe; Trainkit cannot recover a forgotten passphrase.</p>
        <label>
          Backup passphrase (at least 12 characters)
          <input
            type="password"
            autoComplete="new-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            disabled={disabled || busy}
          />
        </label>
        <div className="button-row">
          <button
            className="button primary"
            disabled={disabled || busy || passphrase.length < 12}
            onClick={() => {
              void exportBackup();
            }}
          >
            Export encrypted backup
          </button>
          <label className="button secondary file-button">
            Unlock backup
            <input
              type="file"
              accept=".json,application/json"
              disabled={disabled || busy || !passphrase}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file)
                  void run(async () => {
                    if (file.size > 70 * 1024 * 1024)
                      throw new Error("Backup is too large.");
                    setRestoreCandidate(
                      await decryptBackup(await file.text(), passphrase),
                    );
                    setPassphrase("");
                    setMessage(
                      "Backup unlocked. Review its contents before replacing your current data.",
                    );
                  });
              }}
            />
          </label>
        </div>
        <details className="advanced-section"><summary>How backup protection works</summary>
        <p className="tiny">
          AES-256-GCM with a separate random salt and nonce for each backup;
          PBKDF2-SHA256 derives the key. There is no passphrase recovery.
          Ordinary browser storage and local recovery points are not passphrase
          encrypted.
        </p>
        </details>
        <h3>Local recovery points</h3>
        <p>
          Trainkit keeps your latest saved data and up to nine earlier hourly copies on this device. These copies use up to 25 MB. The oldest are removed when space runs low.
        </p>
        {snapshots.length ? (
          <ul>
            {snapshots.map((s) => (
              <li key={s.id}>
                {new Date(s.createdAt).toLocaleString()} ·{" "}
                {s.state.workouts.length} {s.state.workouts.length === 1 ? "workout" : "workouts"}{" "}
                <button
                  className="text-button"
                  disabled={disabled || busy}
                  onClick={() => {
                    void run(async () => {
                      setRestoreCandidate(await restoreSnapshot(s.id));
                    });
                  }}
                >
                  Review backup
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>No recovery points yet. They appear after changes are saved.</p>
        )}
        {!!snapshots.length && (
          <button
            className="button secondary"
            disabled={disabled || busy}
            onClick={() => {
              void run(async () => {
                await clearSnapshots();
                setSnapshots([]);
                setMessage(
                  "Local recovery history deleted. Future changes create new recovery points.",
                );
              });
            }}
          >
            Delete recovery history
          </button>
        )}
        {restoreCandidate && (
          <div role="region" aria-label="Confirm backup restore">
            <h3>Replace current training data?</h3>
            <p>
              This backup has {restoreCandidate.workouts.length} {restoreCandidate.workouts.length === 1 ? "workout" : "workouts"},{" "}
              {restoreCandidate.enrollments.length} {restoreCandidate.enrollments.length === 1 ? "plan" : "plans"} and{" "}
              {restoreCandidate.checkIns.length} {restoreCandidate.checkIns.length === 1 ? "check-in" : "check-ins"}. Current device data
              will be replaced. Automatic Health refresh and coaching sync will be stopped until
              you enable them again.
            </p>
            <button
              className="button primary"
              disabled={disabled || busy}
              onClick={() => {
                void run(async () => {
                  const account = captureRequestSession();
                  await recordSnapshot(latest.current, new Date(), true);
                  account.assertCurrent();
                  coachingSync?.stop();
                  await pauseHealthCloud();
                  account.assertCurrent();
                  onChange({
                    ...restoreCandidate,
                    connections: {
                      ...(restoreCandidate.connections ?? defaultConnections()),
                      healthEnabled: false,
                      healthCloudPaused: true,
                      healthStatus: "idle",
                    },
                  });
                  setRestoreCandidate(undefined);
                  setMessage(
                    "Backup restored. Your previous data is saved in local recovery points on this device.",
                  );
                });
              }}
            >
              Restore this backup
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setRestoreCandidate(undefined)}
            >
              Cancel
            </button>
          </div>
        )}
      </section>}
      {section === "calendar" && <NativeCalendar
        state={state}
        onChange={onChange}
        disabled={disabled || busy}
      />}
      {section === "transfer" && <CloudTransfer
        state={state}
        disabled={disabled || busy}
        onReview={candidate => { setRestoreCandidate(candidate); setSection("backup"); }}
      />}
      {message && (
        <p role="status" className="alert">
          {message}
        </p>
      )}
      {busy && <p role="status">Working…</p>}
    </div>
  );
}
export default ConnectionsHub;
