import { useEffect, useRef, useState } from "react";
import type { AppState } from "../../types";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { captureRequestSession } from "../auth/session";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import { deleteHealthCloud, invalidateHealthCloudReads, mergeHealthCloud, readHealthCloud } from "./healthCloud";

type NativeHealthStatus = {
  available: boolean; enabled: boolean; status: string; pending: boolean;
  backgroundDeliveryEnabled: boolean; lastSyncedAt: string | null;
  lastError: string | null; message: string;
};

export default function HealthCloudConnection({ state, onChange, disabled }: {
  state: AppState; onChange: (state: AppState) => void; disabled: boolean;
}) {
  const native = nativeHealthAvailable();
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<NativeHealthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const latest = useRef({ state, onChange });
  latest.current = { state, onChange };
  useEffect(() => {
    if (!native || disabled) return;
    let active = true;
    const epoch = getAccountScopeEpoch();
    const refresh = () => { void nativeCall<NativeHealthStatus>("healthSyncStatus").then(value => {
      if (active && epoch === getAccountScopeEpoch()) setStatus(value);
    }).catch(() => { if (active) setMessage("Open the iPhone app again to check Health sync."); }); };
    refresh();
    const interval = window.setInterval(refresh, 10000);
    window.addEventListener("trainkit-foreground", refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("trainkit-foreground", refresh); };
  }, [native, disabled]);
  const run = async (action: "refresh" | "enableHealthSync" | "disableHealthSync" | "syncHealthNow" | "delete") => {
    const session = captureRequestSession();
    setBusy(true); setMessage("");
    try {
      if (action === "delete") {
        if (!window.confirm("Delete all Apple Health records synced to your Trainkit cloud account? This stops uploads on all connected devices until you explicitly reconnect. Plans, manual logs and Apple Health itself are kept.")) return;
        invalidateHealthCloudReads();
        if (native) setStatus(await nativeCall<NativeHealthStatus>("deleteCloudHealth", { userId: session.userId, sessionId: session.sessionId }));
        else await deleteHealthCloud();
        invalidateHealthCloudReads();
      } else if (action !== "refresh") {
        setStatus(await nativeCall<NativeHealthStatus>(action, { userId: session.userId, sessionId: session.sessionId }));
      }
      session.assertCurrent();
      if (action !== "disableHealthSync") {
        const snapshot = await readHealthCloud();
        session.assertCurrent();
        latest.current.onChange(mergeHealthCloud(latest.current.state, snapshot));
      }
      setConsent(false);
      setMessage(action === "delete" ? "Cloud Health records deleted. Reconnect explicitly on a device to start a new sync."
        : action === "disableHealthSync" ? "Uploads stopped on this iPhone. Previously synced records remain available; use Delete cloud Health records to remove them."
          : action === "enableHealthSync" ? "Health sync enabled. The initial history may take a little time; new records upload when iOS allows."
            : "Your account's latest synced Health records are available in Progress and Recovery.");
    } catch (reason) {
      try { session.assertCurrent(); setMessage(reason instanceof Error ? reason.message : "Health sync could not finish. Try again."); } catch { /* Account changed. */ }
    } finally { try { session.assertCurrent(); setBusy(false); } catch { /* Old account unmounted. */ } }
  };
  const syncedAt = status?.lastSyncedAt ?? state.connections?.healthCloud?.lastSyncedAt;
  return <section className="panel">
    <h2>Apple Health · synced to your account</h2>
    <p>{native
      ? "Connect once to automatically sync running, cycling, swimming, sleep, resting heart rate and HRV (SDNN) from this iPhone to your private Trainkit account. See the same Health records on the website."
      : "Health records from your connected iPhone appear here and in Progress and Recovery. This browser can read your synced records, but cannot access Apple Health directly. You can also import a Health export below."}</p>
    {native && <p><strong>{status?.enabled ? status.status === "syncing" ? "Syncing…" : status.pending ? "Updates waiting to sync" : "Automatic sync enabled" : "Not connected for automatic upload"}</strong></p>}
    {syncedAt && <p>Last successful upload: {new Date(syncedAt).toLocaleString()}</p>}
    {status?.lastError && <p role="status">{status.lastError}</p>}
    {native && !status?.enabled && <>
      <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled || busy} onChange={event => setConsent(event.target.checked)} />
        I agree to automatic upload of the Health data listed above to my private Trainkit account at trainkit.dev, including background updates. I can stop uploads or delete synced records here.</label>
      <p className="tiny muted">Trainkit uses private Vercel backend storage to provide training and recovery features. Health data is not used for advertising, and Trainkit never writes to Apple Health. Apple asks separately which types you allow it to read.</p>
    </>}
    <div className="button-row">
      {native && !status?.enabled && <button className="button primary" disabled={disabled || busy || !consent || status?.available === false} onClick={() => void run("enableHealthSync")}>Connect Apple Health & sync</button>}
      {native && status?.enabled && <>
        <button className="button primary" disabled={disabled || busy} onClick={() => void run("syncHealthNow")}>Sync now</button>
        <button className="button secondary" disabled={disabled || busy} onClick={() => void run("disableHealthSync")}>Stop uploads on this iPhone</button>
      </>}
      <button className="button secondary" disabled={disabled || busy} onClick={() => void run("refresh")}>Refresh synced records</button>
      <button className="text-button danger" disabled={disabled || busy} onClick={() => void run("delete")}>Delete cloud Health records</button>
    </div>
    <p className="tiny muted">{native ? "iOS schedules background delivery; locked Health data, force-quitting, connectivity or expired sign-in can delay updates. Opening Trainkit retries. Empty results can mean no data or limited/denied read access; review access in Apple Health → profile → Apps → Trainkit. " : "The initial sync starts on your iPhone after you opt in. "}Sources stay separate, and missing readings stay missing. Deleting cloud Health records also removes this feed's copies from Trainkit analysis after refresh; manual logs and separate imports stay.</p>
    {state.connections?.healthCloudPaused && <p>Automatic downloads are paused on this device. Refresh synced records to resume.</p>}
    {busy && <p role="status">Updating Health sync…</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
