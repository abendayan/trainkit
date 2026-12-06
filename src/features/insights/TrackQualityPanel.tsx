import { useMemo } from "react";
import type { Sport } from "../../types";
import type { WorkoutTrack } from "../../coaching/tracks";
import { analyzeTrackQuality } from "../../coaching/trackQuality";
import type { QualityCode } from "../../coaching/trackQuality";
const labels={heartRate:"Heart rate",gps:"GPS",distance:"Distance",power:"Power",speed:"Speed"};
const reasons: Record<QualityCode,string>={
  "outside-hr-bounds":"Heart rate outside analysis bounds",
  "hr-spike":"Isolated heart-rate spike or dip",
  "hr-abrupt-change":"Abrupt heart-rate change",
  "hr-clock-conflict":"Conflicting readings at the same time",
  "gps-poor-accuracy":"Low reported GPS accuracy",
  "gps-speed":"Unusually large GPS displacement",
  "gps-clock-conflict":"Conflicting locations at the same time",
  "distance-reset":"Cumulative distance decreased",
  "distance-overlap":"Overlapping distance quantity intervals",
  "sampling-gap":"Sampling gap",
};
const elapsed=(ms:number)=>{
  const s=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(s/3600),Math.floor((s%3600)/60),s%60].map(n=>String(n).padStart(2,"0")).join(":");
};
export default function TrackQualityPanel({track,sport}:{track:WorkoutTrack;sport:Sport}){
  const report=useMemo(()=>analyzeTrackQuality(track,sport),[track,sport]);
  const available=Object.entries(report.metrics).filter(([,v])=>v.samples>0);
  const issues=report.flags.filter(f=>f.level!=="gap"),gaps=report.flags.filter(f=>f.level==="gap");
  return <section className="panel">
    <h3>Recording quality</h3>
    <p>{issues.length ? issues.length.toLocaleString()+" measurement flags to review." : "No measurement flags under the current checks."} {gaps.length ? gaps.length.toLocaleString()+" sampling gaps." : "No large gaps detected within available segments."}</p>
    <p className="tiny muted">Missing measurements remain unknown. These checks are conservative engineering heuristics (version {report.policyVersion}), not proof of sensor failure. The original samples are unchanged.</p>
    <div className="table-scroll"><table><thead><tr><th>Stream</th><th>Samples</th><th>Invalid</th><th>Suspect</th><th>Gaps</th></tr></thead><tbody>
      {Object.entries(report.metrics).map(([k,v])=><tr key={k}><td>{labels[k as keyof typeof labels]}</td><td>{v.samples ? v.samples.toLocaleString() : "Not recorded"}</td><td>{v.samples?v.invalidSamples:"—"}</td><td>{v.samples?v.suspectSamples:"—"}</td><td>{v.samples?v.gapCount:"—"}</td></tr>)}
    </tbody></table></div>
    {available.length===0&&<p>No supported measurement streams are available for these checks.</p>}
    {report.flags.length>0&&<details><summary>Review flags ({report.flags.length.toLocaleString()})</summary>
      <ul>{report.flags.slice(0,100).map((f,i)=><li key={f.metric+":"+f.code+":"+f.pointIndex+":"+i}>{elapsed(f.timeMs-track.startMs)} · {labels[f.metric]} · {reasons[f.code]} ({f.level})</li>)}</ul>
      {report.flags.length>100&&<p className="tiny muted">Showing the first 100 flags; totals include every flag.</p>}
    </details>}
    <details><summary>How these checks work</summary><p>Heart rate is screened for extreme values, sharp short-lived changes and conflicts. GPS is checked against broad sport-specific speed bounds and recorded accuracy where available. Timing checks distinguish gaps from explicit recording segments, and distance checks flag resets and overlapping intervals. No pace or physiological result is corrected automatically.</p></details>
  </section>;
}
