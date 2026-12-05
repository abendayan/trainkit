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
        if (!window.confirm("Delete all Apple Health records synced to your Trainkit cloud account? This stops uploads on all connected devices until you explicitly reconnect. Plans, manual logs and Apple Health itself are kept.")) return;
        invalidateHealthCloudReads();
        if (native) {
          const result = await nativeCall<unknown>("deleteCloudHealth", { userId: session.userId, sessionId: session.sessionId });
          session.assertCurrent(); setStatus(parseNativeHealthStatus(result));
        } else await deleteHealthCloud();
        invalidateHealthCloudReads();
      } else if (action !== "refresh") {
        const result = await nativeCall<unknown>(action, { userId: session.userId, sessionId: session.sessionId });
        session.assertCurrent(); setStatus(parseNativeHealthStatus(result));
      }
      session.assertCurrent();
      if (action !== "disableHealthSync") await requestHealthCloudRefresh();
      session.assertCurrent();
      setConsent(false);
      setMessage(action === "delete" ? "Cloud Health records deleted. Reconnect explicitly on a device to start a new sync."
        : action === "disableHealthSync" ? "Uploads stopped on this iPhone. Previously synced records remain available; use Delete cloud Health records to remove them."
          : action === "updateHealthWorkoutAccess" ? "Health access updated and available workout measurements downloaded. Missing readings can mean the source did not record them or read access is limited."
            : "The latest uploaded Health snapshot has been downloaded. Future uploads and downloads continue automatically.");
    } catch (reason) {
      try { session.assertCurrent(); setMessage(reason instanceof Error && reason.message ? reason.message : "Health sync could not finish. Automatic retries will continue."); } catch { /* Account changed. */ }
    } finally { try { session.assertCurrent(); setBusy(false); } catch { /* Old account unmounted. */ } }
  };
  const syncedAt = status?.lastSyncedAt ?? state.connections?.healthCloud?.lastSyncedAt;
  const importing = healthImportInProgress(status);
  const cloudCount = state.connections?.healthCloud?.workoutIds.length ?? 0;
  return <section className="panel">
    <h2>Apple Health · synced to your account</h2>
    <p>{native
      ? "Connect once to automatically sync running, cycling, swimming, sleep, resting heart rate and HRV (SDNN) from this iPhone to your private Trainkit account. This includes all available workout history and the past year of recovery readings. Workouts include heart rate, running/cycling power, climbing, swim strokes and pool length when recorded and allowed. See the same Health records on the website."
      : "Health records from your connected iPhone appear here and in Progress and Recovery. This browser can read your synced records, but cannot access Apple Health directly. You can also import a Health export below."}</p>
    {native && <p role="status"><strong>{status
      ? status.enabled ? status.status === "syncing" ? "Uploading Health history and updates…" : importing ? "Health upload is waiting to continue" : "Automatic upload enabled" : "Not connected for automatic upload"
      : "Checking iPhone Health upload status…"}</strong></p>}
    {native && status?.enabled && <>
      {status.workoutMetricsEnabled === false && <p>Workout measurement access has not been added to this connection yet. Use Update Health access & measurements to allow it and import older workout history.</p>}
      {status.historyImportComplete === false && <p>Initial history is still importing. It continues automatically in batches; keep Trainkit open for the fastest catch-up. Downloads wait for upload to settle.</p>}
      {(status.uploadedSamples !== undefined || status.skippedSamples !== undefined) && <p>
        {status.uploadedSamples !== undefined ? `${status.uploadedSamples.toLocaleString()} Health records uploaded (including rechecks)` : "Upload count unavailable"}
        {status.skippedSamples !== undefined ? ` · ${status.skippedSamples.toLocaleString()} unsupported or empty records skipped` : ""}.
      </p>}
    </>}
    {syncedAt && <p>Last successful upload: {new Date(syncedAt).toLocaleString()}</p>}
    {status?.lastError && <p role="status">Upload: {status.lastError}</p>}
    <p role="status">{progress.downloading ? "Downloading a complete Health snapshot…" : progress.retrying ? "Download waiting to retry automatically…" : importing ? "Download will run automatically after upload finishes." : "Automatic downloads check for uploaded Health updates."}</p>
    <p>{cloudCount.toLocaleString()} cloud workouts available on this device{progress.recordCount !== null ? ` · ${progress.recordCount.toLocaleString()} total Health records in the last download` : ""}.</p>
    {progress.lastDownloadedAt && <p>Last complete download: {new Date(progress.lastDownloadedAt).toLocaleString()}</p>}
    {progress.error && <p role="status">Download: {progress.error}</p>}
    {native && !status?.enabled && <>
      <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled || busy} onChange={event => setConsent(event.target.checked)} />
        I agree to automatic upload of the Health data and workout measurements listed above to my private Trainkit account at trainkit.dev, including background updates. I can stop uploads or delete synced records here.</label>
      <p className="tiny muted">Trainkit uses private Vercel backend storage to provide training and recovery features. Health data is not used for advertising, and Trainkit never writes to Apple Health. Apple asks separately which types you allow it to read.</p>
    </>}
    <div className="button-row">
      {native && !status?.enabled && <button className="button primary" disabled={disabled || busy || !consent || !status || status.available === false} onClick={() => void run("enableHealthSync")}>Connect Apple Health & sync</button>}
      {native && status?.enabled && <>
        <button className="button primary" disabled={disabled || busy} onClick={() => void run("syncHealthNow")}>Sync now</button>
        <button className="button secondary" disabled={disabled || busy} onClick={() => void run("updateHealthWorkoutAccess")}>Update Health access & measurements</button>
        <button className="button secondary" disabled={disabled || busy} onClick={() => void run("disableHealthSync")}>Stop uploads on this iPhone</button>
      </>}
      <button className="button secondary" disabled={disabled || busy} onClick={() => void run("refresh")}>Refresh synced records</button>
      <button className="text-button danger" disabled={disabled || busy} onClick={() => void run("delete")}>Delete cloud Health records</button>
    </div>
    {native && status?.enabled && <p className="tiny muted">Update Health access & measurements reviews Apple Health read permissions and backfills older workouts and their recorded measurements. Your existing connection and records are kept.</p>}
    <p className="tiny muted">{native ? "iOS schedules background delivery; locked Health data, force-quitting, connectivity or expired sign-in can delay updates. Opening Trainkit retries. Empty results can mean no data or limited/denied read access; review access in Apple Health → profile → Apps → Trainkit. " : "The initial sync starts on your iPhone after you opt in. "}Sources stay separate, and missing readings stay missing. Deleting cloud Health records also removes this feed's copies from Trainkit analysis after refresh; manual logs and separate imports stay.</p>
    {state.connections?.healthCloudPaused && <p>Automatic downloads are paused on this device. Refresh synced records to resume.</p>}
    {busy && <p role="status">Updating Health sync and waiting for the downloaded snapshot…</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
