import { useEffect, useRef, useState } from "react";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import type { AppState } from "../../types";
import { defaultConnections, mergeNativeHealth } from "./model";
import { nativeCall, nativeHealthAvailable, readNativeHealth } from "./bridge";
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

/** Mount once against real loaded state. Network access is never used for health data. */
export function useConnections(
  state: AppState,
  onChange: (next: AppState) => void,
  disabled = false,
  onBackupError?: (message: string) => void,
) {
  const latest = useRef({ state, onChange, disabled, onBackupError });
  latest.current = { state, onChange, disabled, onBackupError };
  const busy = useRef(false);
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
    let active = true;
    const accountEpoch = getAccountScopeEpoch();
    const refresh = async () => {
      const current = latest.current;
      if (
        current.disabled ||
        !current.state.connections?.healthEnabled ||
        !nativeHealthAvailable() ||
        busy.current ||
        document.visibilityState === "hidden"
      )
        return;
      busy.current = true;
      try {
        const result = await readNativeHealth();
        if (!active || accountEpoch !== getAccountScopeEpoch()) return;
        const next = latest.current;
        if (!next.disabled && next.state.connections?.healthEnabled)
          next.onChange(mergeNativeHealth(next.state, result));
      } catch (error) {
        if (!active || accountEpoch !== getAccountScopeEpoch()) return;
        const next = latest.current;
        if (!next.disabled && next.state.connections?.healthEnabled)
          next.onChange({
            ...next.state,
            connections: {
              ...next.state.connections,
              healthStatus: "error",
              healthMessage: String(error).slice(0, 1000),
            },
          });
      } finally {
        busy.current = false;
      }
    };
    const resume = () => {
      void refresh();
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("trainkit-foreground", resume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("trainkit-foreground", resume);
    };
  }, [disabled, state.connections?.healthEnabled]);
}
export function ConnectionsHub({
  state,
  onChange,
  disabled = false,
}: {
  state: AppState;
  onChange: (next: AppState) => void;
  disabled?: boolean;
}) {
  const connection = state.connections ?? defaultConnections();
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
  const refresh = (authorize: boolean) =>
    run(async () => {
      const accountEpoch = getAccountScopeEpoch();
      if (authorize) await nativeCall("authorize");
      if (accountEpoch !== getAccountScopeEpoch()) return;
      const result = await readNativeHealth();
      if (accountEpoch !== getAccountScopeEpoch()) return;
      onChange(mergeNativeHealth(latest.current, result));
      setMessage(
        "Apple Health refresh completed. Existing data remains available when access is limited.",
      );
    });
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
      <section className="panel">
        <h2>Apple Health connection</h2>
        <p>
          {native
            ? "Read running, cycling, swimming, sleep, resting heart rate and HRV (SDNN) on this iPhone. Trainkit refreshes the last 365 days when you open or return to the app."
            : "Automatic Apple Health refresh needs the native iPhone companion. This browser cannot access HealthKit. You can still import an Apple Health export in Your data."}
        </p>
        <p>
          <strong>
            {native
              ? connection.healthEnabled
                ? "Automatic foreground refresh enabled"
                : "Not connected"
              : "Unavailable in this browser"}
          </strong>
        </p>
        <p>
          HealthKit reads stay on this device. Optional encrypted cloud transfer
          runs only when you request it. Different Health sources stay separate.
          Missing readings stay missing; they are never treated as zero.
        </p>
        {connection.lastHealthRefresh && (
          <p>
            Last refresh:{" "}
            {new Date(connection.lastHealthRefresh).toLocaleString()}
          </p>
        )}
        {connection.healthMessage && (
          <p role="status">{connection.healthMessage}</p>
        )}
        {native && (
          <div className="button-row">
            <button
              className="button primary"
              disabled={disabled || busy}
              onClick={() => {
                void refresh(true);
              }}
            >
              {connection.healthEnabled
                ? "Review Health permissions"
                : "Enable Apple Health"}
            </button>
            {connection.healthEnabled && (
              <>
                <button
                  className="button secondary"
                  disabled={disabled || busy}
                  onClick={() => {
                    void refresh(false);
                  }}
                >
                  Refresh now
                </button>
                <button
                  className="button secondary"
                  disabled={disabled || busy}
                  onClick={() =>
                    onChange({
                      ...state,
                      connections: {
                        ...connection,
                        healthEnabled: false,
                        healthStatus: "idle",
                        healthMessage:
                          "Automatic refresh stopped. Previously read data is still on this device. Manage read permissions in Apple Health.",
                      },
                    })
                  }
                >
                  Stop automatic refresh
                </button>
              </>
            )}
          </div>
        )}
        <p className="tiny">
          Apple protects read permissions: Trainkit cannot distinguish denied
          access from no readable samples. Review access in Apple Health →
          profile → Apps → Trainkit. Refresh runs while the app is open;
          background delivery is not enabled.
        </p>
      </section>
      <section className="panel form">
        <h2>Private backup & recovery</h2>
        <p>
          Your training data is stored on this device. Automatic cross-device
          sync is not enabled. Export an encrypted backup or use encrypted
          device transfer; local recovery points cannot protect against device
          loss or clearing browser storage.
        </p>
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
                      "Backup unlocked. Review the replacement before restoring.",
                    );
                  });
              }}
            />
          </label>
        </div>
        <p className="tiny">
          AES-256-GCM with a separate random salt and nonce for each backup;
          PBKDF2-SHA256 derives the key. There is no passphrase recovery.
          Ordinary browser storage and local recovery points are not passphrase
          encrypted.
        </p>
        <h3>Local recovery points</h3>
        <p>
          Automatically keeps the latest saved state and up to nine older hourly
          versions on this device, within a 25 MB recovery budget. Older
          versions are dropped when space is limited.
        </p>
        {snapshots.length ? (
          <ul>
            {snapshots.map((s) => (
              <li key={s.id}>
                {new Date(s.createdAt).toLocaleString()} ·{" "}
                {s.state.workouts.length} workouts{" "}
                <button
                  className="text-button"
                  disabled={disabled || busy}
                  onClick={() => {
                    void run(async () => {
                      setRestoreCandidate(await restoreSnapshot(s.id));
                    });
                  }}
                >
                  Review restore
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
              This backup has {restoreCandidate.workouts.length} workouts,{" "}
              {restoreCandidate.enrollments.length} plans and{" "}
              {restoreCandidate.checkIns.length} check-ins. Current device data
              will be replaced. Automatic Health refresh will be stopped until
              you enable it again.
            </p>
            <button
              className="button primary"
              disabled={disabled || busy}
              onClick={() => {
                void run(async () => {
                  await recordSnapshot(latest.current, new Date(), true);
                  onChange({
                    ...restoreCandidate,
                    connections: {
                      ...(restoreCandidate.connections ?? defaultConnections()),
                      healthEnabled: false,
                      healthStatus: "idle",
                    },
                  });
                  setRestoreCandidate(undefined);
                  setMessage(
                    "Backup restored. The previous state is available in local recovery points.",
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
      </section>
      <NativeCalendar
        state={state}
        onChange={onChange}
        disabled={disabled || busy}
      />
      <CloudTransfer
        state={state}
        disabled={disabled || busy}
        onReview={setRestoreCandidate}
      />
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
