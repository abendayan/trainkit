import WorkoutCloudPanel from "./WorkoutCloudPanel";
import {removeCloudCache} from "./trackCloud";
import {refreshWorkoutCloud} from "./useCloudWorkoutTracks";
import NativeWorkoutDetailsPanel from "./NativeWorkoutDetailsPanel";
import {stopNativeDetails} from "./useNativeWorkoutDetailSync";
import { useEffect, useState } from "react";
import type { AppState } from "../../types";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { captureRequestSession } from "../auth/session";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import { deleteHealthCloud, invalidateHealthCloudReads } from "./healthCloud";
import {
  currentHealthProgress, HEALTH_PROGRESS_EVENT, healthImportInProgress,
  parseNativeHealthStatus, requestHealthCloudRefresh,
} from "./healthRefresh";
import type { NativeHealthStatus } from "./healthRefresh";

export default function HealthCloudConnection({ state, disabled }: {
  state: AppState; onChange: (state: AppState) => void; disabled: boolean;
}) {
  const native = nativeHealthAvailable();
  const [consent, setConsent] = useState(false);
  const [progress, setProgress] = useState(currentHealthProgress);
  const [status, setStatus] = useState<NativeHealthStatus | null>(progress.nativeStatus);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const epoch = getAccountScopeEpoch();
    const update = () => {
      if (epoch !== getAccountScopeEpoch()) return;
      const value = currentHealthProgress();
      setProgress(value);
      if (value.nativeStatus) setStatus(value.nativeStatus);
    };
    update();
    window.addEventListener(HEALTH_PROGRESS_EVENT, update);
    return () => window.removeEventListener(HEALTH_PROGRESS_EVENT, update);
  }, []);
  const run = async (action: "refresh" | "enableHealthSync" | "disableHealthSync" | "syncHealthNow" | "updateHealthWorkoutAccess" | "delete") => {
    const session = captureRequestSession();
    setBusy(true); setMessage("");
    try {
      if (action === "delete") {
        if (!window.confirm("Delete all Apple Health summaries and detailed recordings synced to your Trainkit account? Uploads will stop on all connected devices until you reconnect. Your plans, manual logs and records in Apple Health will be kept.")) return;
        stopNativeDetails();
        invalidateHealthCloudReads();
        if (native) {
          const result = await nativeCall<unknown>("deleteCloudHealth", { userId: session.userId, sessionId: session.sessionId });
          session.assertCurrent(); setStatus(parseNativeHealthStatus(result));
        } else await deleteHealthCloud();
        session.assertCurrent();await removeCloudCache().catch(()=>{});refreshWorkoutCloud();
        invalidateHealthCloudReads();
      } else if (action !== "refresh") {
        if(action==="disableHealthSync"){stopNativeDetails();invalidateHealthCloudReads();}
        const result = await nativeCall<unknown>(action, { userId: session.userId, sessionId: session.sessionId });
        session.assertCurrent(); setStatus(parseNativeHealthStatus(result));
      }
      session.assertCurrent();
      if (action !== "disableHealthSync") await requestHealthCloudRefresh();
      session.assertCurrent();
      setConsent(false);
      setMessage(action === "delete" ? "Synced Health records deleted. Connect Apple Health again on your iPhone to resume syncing."
        : action === "disableHealthSync" ? "Uploads stopped on this iPhone. Previously synced records remain available; use Delete cloud Health records to remove them."
          : action === "updateHealthWorkoutAccess" ? "Health access updated. Available workout measurements have been downloaded. Some readings may be missing if they were not recorded or shared with Trainkit."
            : "Your synced Health records are up to date on this device. New records will download automatically.");
    } catch (reason) {
      try { session.assertCurrent(); setMessage(reason instanceof Error && reason.message ? reason.message : "Health sync could not finish. Automatic retries will continue."); } catch { /* Account changed. */ }
    } finally { try { session.assertCurrent(); setBusy(false); } catch { /* Old account unmounted. */ } }
  };
  const syncedAt = status?.lastSyncedAt ?? state.connections?.healthCloud?.lastSyncedAt;
  const importing = healthImportInProgress(status);
  const cloudIds = new Set(state.connections?.healthCloud?.workoutIds ?? []);
  const cloudCount = cloudIds.size;
  const syncedWorkouts = state.workouts.filter(workout => cloudIds.has(workout.id));
  const running = syncedWorkouts.filter(workout => workout.sport === "run");
  const powerSports = syncedWorkouts.filter(workout => workout.sport !== "swim");
  const hasMetric = (value: number | undefined) => typeof value === "number" && Number.isFinite(value);
  const coverage = [
    ["Heart rate", syncedWorkouts.filter(w => hasMetric(w.avgHeartRate)).length, syncedWorkouts.length],
    ["Power (run/bike)", powerSports.filter(w => hasMetric(w.avgPowerWatts)).length, powerSports.length],
    ["Running cadence", running.filter(w => hasMetric(w.avgCadence)).length, running.length],
    ["Running form", running.filter(w => hasMetric(w.runningStrideLengthM) || hasMetric(w.runningGroundContactTimeMs) || hasMetric(w.runningVerticalOscillationCm)).length, running.length],
    ["Active energy", syncedWorkouts.filter(w => hasMetric(w.activeEnergyKcal)).length, syncedWorkouts.length],
  ] as const;
  return <section className="panel">
    <h2>Apple Health</h2>
    <p>{native
      ? "Connect your iPhone to sync Apple Health records to your private Trainkit account. You can view them here and on the Trainkit website."
      : "Connect Apple Health in Trainkit on your iPhone to see your activities in Progress and your measurements in Recovery. This browser can show synced records. To import a file instead, open Import files below."}</p>
    {native && <>
      <p>Trainkit reads running, cycling and swimming workouts, plus sleep, resting heart rate and heart rate variability (HRV, measured as SDNN). It imports all available workout history and the past year of recovery readings.</p>
      <details>
        <summary>Workout measurements included</summary>
        <p>When recorded and shared with Trainkit:</p>
        <ul>
          <li>Heart rate and power averages and ranges; active and resting energy.</li>
          <li>Speed, climbing, descent, steps and cadence.</li>
          <li>Running stride length, ground contact time and vertical oscillation.</li>
          <li>Swimming stroke count and pool length.</li>
        </ul>
      </details>
    </>}
    {native && <p role="status"><strong>{status
      ? status.enabled ? status.status === "syncing" ? "Syncing Health records…" : importing ? "Health import is waiting to resume" : "Automatic sync is on" : "Apple Health is not connected"
      : "Checking your Apple Health connection…"}</strong></p>}
    {native && status?.enabled && <>
      {status.workoutMetricsEnabled === false && <p>To add workout measurements to this connection, choose Update Health access. Trainkit will also check older workouts for these readings.</p>}
      {status.historyImportComplete === false && <p>Your Health history is still importing. Keep Trainkit open to help it finish sooner. Records will appear here after the upload finishes.</p>}
      {(status.uploadedSamples !== undefined || status.skippedSamples !== undefined) && <p>
        {status.uploadedSamples !== undefined ? `${status.uploadedSamples.toLocaleString()} Health record uploads (may include the same record more than once)` : "Upload count unavailable"}
        {status.skippedSamples !== undefined ? ` · ${status.skippedSamples.toLocaleString()} unsupported or empty records skipped` : ""}.
      </p>}
    </>}
    {syncedAt && <p>Last successful upload: {new Date(syncedAt).toLocaleString()}</p>}
    {status?.lastError && <p role="status">Upload: {status.lastError}</p>}
    <p role="status">{progress.downloading ? "Downloading your synced Health records…" : progress.retrying ? "The download will retry automatically." : importing ? "Your records will download after the upload finishes." : "This device checks automatically for new synced Health records."}</p>
    <p>{cloudCount.toLocaleString()} synced workouts saved on this device{progress.recordCount !== null ? ` · ${progress.recordCount.toLocaleString()} Health records in the last download` : ""}.</p>
    {syncedWorkouts.length > 0 && <details open={syncedWorkouts.every(w => w.avgHeartRate === undefined)}>
      <summary>Synced workout measurement coverage</summary>
      <ul>{coverage.filter(([, , total]) => total > 0).map(([label, count, total]) =>
        <li key={label}>{label}: {count.toLocaleString()} of {total.toLocaleString()} workouts</li>)}</ul>
      <p className="tiny muted">Counts reflect measurements stored in Trainkit, not permission grants. Missing readings may be unavailable in Apple Health, unshared, or ambiguous. On iPhone, Update Health access rechecks existing workouts without deleting them.</p>
    </details>}
    {progress.lastDownloadedAt && <p>Last complete download: {new Date(progress.lastDownloadedAt).toLocaleString()}</p>}
    {progress.error && <p role="status">Download: {progress.error}</p>}
    {native && !status?.enabled && <>
      <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled || busy} onChange={event => setConsent(event.target.checked)} />
        I agree to automatically upload the Health data and workout measurements described above to my private Trainkit account at trainkit.dev, including updates in the background. I can stop uploads or delete synced records here.</label>
      <p className="tiny muted">Trainkit stores these records privately on Vercel to provide training and recovery features. Health data is not used for advertising. Trainkit only reads Apple Health; it does not change your Health records. Apple will ask which data you want to share.</p>
    </>}
    <div className="button-row">
      {native && !status?.enabled && <button className="button primary" disabled={disabled || busy || !consent || !status || status.available === false} onClick={() => void run("enableHealthSync")}>Connect Apple Health & sync</button>}
      {native && status?.enabled && <>
        <button className="button primary" disabled={disabled || busy} onClick={() => void run("syncHealthNow")}>Sync now</button>
        <button className="button secondary" disabled={disabled || busy} onClick={() => void run("updateHealthWorkoutAccess")}>Update Health access</button>
        <button className="button secondary" disabled={disabled || busy} onClick={() => void run("disableHealthSync")}>Stop uploads on this iPhone</button>
      </>}
      <button className="button secondary" disabled={disabled || busy} onClick={() => void run("refresh")}>Refresh synced records</button>
      <button className="text-button danger" disabled={disabled || busy} onClick={() => void run("delete")}>Delete cloud Health records</button>
    </div>
    {native && <NativeWorkoutDetailsPanel state={state} disabled={disabled||busy} />}
    <WorkoutCloudPanel state={state} disabled={disabled||busy} />
    {native && status?.enabled && <p className="tiny muted">Update Health access lets you review permissions and import measurements from older workouts, including energy, cadence and running form. Your existing records are kept.</p>}
    <details>
      <summary>Sync delays and missing readings</summary>
      <p>{native ? "Updates may be delayed when your iPhone is locked, Trainkit has been force-quit, the internet is unavailable, or you need to sign in again. Open Trainkit to retry. If readings are missing, review access in Apple Health → profile → Apps → Trainkit. " : "Syncing starts after you connect Apple Health in Trainkit on your iPhone. "}Trainkit keeps each data source separate and leaves missing readings blank.</p>
      <p>Deleting cloud Health records removes their synced copies from Trainkit analysis after the next refresh. Manual logs and records imported separately are kept.</p>
    </details>
    {state.connections?.healthCloudPaused && <p>Automatic downloads are paused on this device. Refresh synced records to resume.</p>}
    {busy && <p role="status">Updating your Apple Health connection…</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
