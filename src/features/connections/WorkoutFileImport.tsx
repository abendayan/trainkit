import { useRef, useState } from "react";
import type { AppState, Workout } from "../../types";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { applyTrackImport, trackCoverage, trackMatches } from "../../coaching/tracks";
import { importTcxFile } from "../../lib/tcx";
import { importFitFile } from "../../lib/fit";
import { FileUp } from "lucide-react";

const label = (w: Workout) => w.date + " · " + w.sport + " · " + w.durationMin.toFixed(1) + " min" + (w.distanceKm === undefined ? "" : " · " + w.distanceKm.toFixed(2) + " km") + " · " + w.sourceName;
export default function WorkoutFileImport({ state, onChange, disabled }: {
  state: AppState; onChange: (next: AppState) => void; disabled?: boolean;
}) {
  const [candidate, setCandidate] = useState<Workout>();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const epoch = useRef(getAccountScopeEpoch());
  const candidates = candidate ? state.workouts.filter(w => trackMatches(w, candidate)) : [];
  const existing = candidate ? state.workouts.find(w => w.id === candidate.id) : undefined;
  const coverage = candidate?.track ? trackCoverage(candidate.track) : undefined;
  const read = async (file: File) => {
    setBusy(true); setError(""); setNotice(""); setCandidate(undefined); setTarget("");
    try {
      const workout = await (/\.fit$/i.test(file.name) ? importFitFile(file) : importTcxFile(file));
      if (getAccountScopeEpoch() === epoch.current) setCandidate(workout);
    } catch (e) {
      if (getAccountScopeEpoch() === epoch.current) setError(e instanceof Error ? e.message : "Could not read the workout file.");
    } finally {
      if (getAccountScopeEpoch() === epoch.current) setBusy(false);
    }
  };
  const save = () => {
    if (!candidate || !target || disabled || getAccountScopeEpoch() !== epoch.current) return;
    try {
      const targetId = target === "new" ? undefined : target;
      if (targetId && state.workouts.find(w => w.id === targetId)?.track &&
          !window.confirm("Replace the existing raw track for this activity? Your workout totals and notes will stay.")) return;
      onChange(applyTrackImport(state, candidate, targetId));
      setCandidate(undefined); setTarget(""); setError("");
      setNotice(targetId ? "Raw track attached to the existing activity." : "Recorded activity and raw track imported.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the workout track."); }
  };
  return <section className="panel form">
    <h3>Import a recorded workout (TCX or FIT)</h3>
    <p>Keep original timestamped heart rate, location, elevation, distance, speed, power and cadence when recorded. Review the match before attaching to an existing Apple Health activity to avoid duplicate mileage.</p>
    <label className="button secondary file-button"><FileUp size={16} /> {busy ? "Reading locally…" : "Choose TCX or FIT file"}
      <input type="file" accept=".tcx,.fit,application/xml,text/xml,application/octet-stream" disabled={disabled || busy} onChange={e => {
        const file = e.target.files?.[0]; e.currentTarget.value = ""; if (file) void read(file);
      }} />
    </label>
    {candidate && coverage && <div className="form">
      <strong>{label(candidate)}</strong>
      <p>{coverage.points.toLocaleString()} recorded points · {coverage.heartRate.toLocaleString()} HR · {coverage.gps.toLocaleString()} GPS · {coverage.power.toLocaleString()} power · {coverage.cadence.toLocaleString()} cadence · {coverage.elevation.toLocaleString()} elevation.</p>
      <label>Save recording as
        <select value={target} onChange={e => setTarget(e.target.value)} disabled={disabled}>
          <option value="">Choose an action</option>
          {!existing && <option value="new">New activity{candidates.length ? " (may duplicate mileage)" : ""}</option>}
          {candidates.filter(w => !existing || w.id === existing.id).map(w => <option key={w.id} value={w.id}>Attach to {label(w)}</option>)}
        </select>
      </label>
      {existing && !candidates.some(w => w.id === existing.id) && <p role="alert">This recording already exists but its totals or clock no longer match. Review the existing activity before importing again.</p>}
      <div className="button-row">
        <button className="button primary" disabled={disabled || !target} onClick={save}>Save reviewed recording</button>
        <button className="button secondary" onClick={() => { setCandidate(undefined); setTarget(""); }}>Cancel</button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <p className="tiny muted">FIT import supports standard single-session activity files. Developer-specific fields and multi-session files are not imported. FIT dates use the recorded local clock offset when present, otherwise UTC.</p>
    <p className="tiny muted">Imported track data stays in your account-scoped local training data, including raw GPS coordinates. Your chosen backups and encrypted device transfers include it. It is not automatically sent to the Apple Health cloud feed. The initial raw-track storage budget is 15 MB; no samples are silently downsampled.</p>
  </section>;
}
