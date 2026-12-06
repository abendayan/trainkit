import { useEffect, useRef, useState } from "react";
import type { AppState, Workout } from "../../types";
import { attachNativeTrack, canReadNativeTrack, trackCoverage, validateNativeTrackResult } from "../../coaching/tracks";
import type { NativeTrackResult } from "../../coaching/tracks";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import { captureRequestSession } from "../auth/session";

export default function NativeWorkoutTrackImport({ state, workout, onChange, disabled }: {
  state: AppState; workout: Workout; onChange: (next: AppState) => void; disabled?: boolean;
}) {
  const [route, setRoute] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<NativeTrackResult>();
  const [error, setError] = useState("");
  const active = useRef(true);
  const capturedAccount = useRef<ReturnType<typeof captureRequestSession> | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (!nativeHealthAvailable() || !canReadNativeTrack(workout) || disabled) return null;
  const read = async () => {
    setBusy(true); setError(""); setResult(undefined); capturedAccount.current = null;
    try {
      const account = captureRequestSession();
      const value = await nativeCall<unknown>("readWorkoutTrack", {userId: account.userId, sessionId: account.sessionId, workoutId: workout.id, includeRoute: route});
      account.assertCurrent();
      if (!active.current) return;
      if (!validateNativeTrackResult(workout,value)) throw new Error("Trainkit could not verify the raw recording for this workout.");
      capturedAccount.current = account;
      setResult(value);
    } catch(e) {
      if (active.current) setError(e instanceof Error ? e.message : "Could not read the workout track.");
    } finally { if (active.current) setBusy(false); }
  };
  const save = () => {
    if (!result || !capturedAccount.current) return;
    try {
      capturedAccount.current.assertCurrent();
      if (state.workouts.find(w => w.id === workout.id)?.track &&
          !window.confirm("Replace the raw recording for this workout? Its summary, notes and plan match will stay.")) return;
      onChange(attachNativeTrack(state,workout.id,result));
      setResult(undefined);
    } catch(e) { setError(e instanceof Error ? e.message : "Could not save the workout track."); }
  };
  const coverage = result ? trackCoverage(result.track) : undefined;
  return <section className="panel form">
    <h3>Read original Apple Health samples</h3>
    <p>Import recorded sensor series, lap/segment events, and activity-part summaries for this activity directly from the iPhone. This is separate from automatic Health summary sync.</p>
    <label className="checkbox-label"><input type="checkbox" checked={route} disabled={busy}
      onChange={e => {setRoute(e.target.checked); setResult(undefined);}} /> Include precise GPS route, if available</label>
    <button type="button" className="button secondary" onClick={() => void read()} disabled={busy}>{busy ? "Reading Apple Health…" : "Read workout measurements"}</button>
    {result && coverage && <div className="form">
      <strong>{coverage.points.toLocaleString()} sample entries · {coverage.events} recorded workout events</strong>
      <p>{coverage.heartRate.toLocaleString()} HR · {coverage.distance.toLocaleString()} distance · {coverage.speed.toLocaleString()} speed · {coverage.gps.toLocaleString()} GPS · {coverage.power.toLocaleString()} power · {coverage.steps.toLocaleString()} step samples · {coverage.runningForm.toLocaleString()} form samples.</p>
      {result.warnings.length > 0 && <ul>{result.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
      <button type="button" className="button primary" onClick={save}>Save reviewed measurements locally</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <p className="tiny muted">Permission or recording gaps remain missing. Quantity samples retain their original time intervals. Raw data, including any route, stays in local training data and explicit backups or transfers; it is not automatically uploaded to the Health cloud feed.</p>
  </section>;
}
