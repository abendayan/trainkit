import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { readLegacyDeviceBackup } from "./previousDeviceBackup";

export default function LegacyRecovery() {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const download = async () => {
    if (!confirmed || busy) return;
    const epoch = getAccountScopeEpoch();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const text = await readLegacyDeviceBackup(confirmed);
      if (!active.current || epoch !== getAccountScopeEpoch()) return;
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `trainkit-previous-device-${new Date().toISOString().slice(0, 10)}.json`;
      try { anchor.click(); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setMessage("Backup downloaded. Review it privately and import it in Your data only if it belongs to you.");
    } catch (reason) {
      if (active.current && epoch === getAccountScopeEpoch())
        setError(reason instanceof Error ? reason.message : "The previous device backup could not be downloaded. Retry in the original browser and device.");
    } finally {
      if (active.current && epoch === getAccountScopeEpoch()) setBusy(false);
    }
  };

  return <section className="panel" aria-labelledby="legacy-recovery-title">
    <h2 id="legacy-recovery-title">Previous device data</h2>
    <p>Data saved before accounts has no account owner. Only download it if you used Trainkit on this device, and verify that it belongs to you before importing it into your account. On a shared device, it may belong to someone else.</p>
    <label className="course-confirmation">
      <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
      I used Trainkit on this device before accounts
    </label>
    <p className="tiny muted">This downloads a plain JSON backup containing personal training data. Nothing is assigned to your account, uploaded or deleted.</p>
    <button type="button" className="button secondary" disabled={!confirmed || busy} onClick={() => void download()}>
      <Download size={16} /> {busy ? "Preparing backup…" : "Download previous device backup"}
    </button>
    {error ? <p className="alert error" role="alert">{error}</p> : null}
    {message ? <p className="alert" role="status">{message}</p> : null}
  </section>;
}
