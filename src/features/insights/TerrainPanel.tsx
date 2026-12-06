import {useMemo} from "react";
import type {Workout} from "../../types";
import {terrainAnalysis,summarizeTerrain,TERRAIN_POLICY} from "../../coaching/terrain";
import type {TerrainWindow,TerrainRun} from "../../coaching/terrain";
import {reviewedWindows} from "../../coaching/segmentation";

const km=(m:number)=>(m/1000).toFixed(2)+" km";
const pct=(v:number)=>(v>0?"+":"")+v.toFixed(1)+"%";
const elapsed=(s:number)=>{
  const n=Math.round(s);
  return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");
};
const names={uphill:"Uphill",level:"Near-level",downhill:"Downhill"} as const;
export default function TerrainPanel({workout}:{workout:Workout}){
  const track=workout.track!;
  const report=useMemo(()=>terrainAnalysis(track,workout.sport),[track,workout.sport]);
  const summary=useMemo(()=>summarizeTerrain(report),[report]);
  const reviewed=useMemo(()=>reviewedWindows(workout),[workout]);
  const time=(ms:number)=>elapsed((ms-track.startMs)/1000);
  const describe=(w:TerrainWindow|undefined)=>w?pct(w.gradePct)+" over "+Math.round(w.distanceM)+" m · "+time(w.startMs)+"–"+time(w.endMs):"Not observed in usable windows";
  const sustained=(r:TerrainRun|undefined)=>r?km(r.distanceM)+" at "+pct(r.meanGradePct)+" mean grade":"Not observed in usable windows";
  return <section className="panel">
    <h3>Terrain and gradient</h3>
    {!summary.windows?<p>Not enough continuous recorded elevation and distance for a reliable terrain summary. Missing terrain is not classified as flat.</p>:<>
      <p><strong>{km(summary.coveredDistanceM)}</strong> analyzed{workout.distanceKm!==undefined?" of "+workout.distanceKm.toFixed(2)+" km recorded":""} · {elapsed(summary.coveredSeconds)} covered time.</p>
      <p className="tiny muted">Distance basis: {report.source==="gps-horizontal"?"GPS horizontal distance":"device-recorded distance (approximate horizontal distance)"}. Slope is an estimate over sustained windows, not a grade-adjusted effort calculation.</p>
      <div className="table-scroll"><table><thead><tr><th>Terrain</th><th>Distance</th><th>Time</th><th>Mean grade</th></tr></thead><tbody>
        {summary.byDirection.map(d=><tr key={d.direction}><td>{names[d.direction]}</td><td>{km(d.distanceM)}</td><td>{elapsed(d.seconds)}</td><td>{d.meanGradePct===undefined?"—":pct(d.meanGradePct)}</td></tr>)}
      </tbody></table></div>
      <h4>Notable slopes</h4>
      <p>Steepest uphill window: {describe(summary.steepestUphill)}</p>
      <p>Steepest downhill window: {describe(summary.steepestDownhill)}</p>
      <p>Longest continuous uphill: {sustained(summary.longestUphill)}</p>
      <p>Longest continuous downhill: {sustained(summary.longestDownhill)}</p>
      {reviewed.length>0&&<details><summary>Terrain in reviewed workout blocks</summary>
        {reviewed.map(w=>{
          const s=summarizeTerrain(report,w);
          return <div key={w.startMs+":"+w.endMs}><strong>{w.role} · {time(w.startMs)}–{time(w.endMs)}</strong>
            {s.windows?<p>{km(s.coveredDistanceM)} analyzed · {s.byDirection.map(d=>names[d.direction]+" "+km(d.distanceM)).join(" · ")}</p>:<p>No complete terrain windows in this block.</p>}
          </div>;
        })}
        <p className="tiny muted">Only terrain windows fully inside a reviewed block are included.</p>
      </details>}
      <details><summary>Grade windows ({report.windows.length.toLocaleString()})</summary>
        <div className="table-scroll"><table><thead><tr><th>Elapsed</th><th>Distance</th><th>Grade</th><th>Terrain</th></tr></thead><tbody>{report.windows.slice(0,100).map((w,i)=><tr key={i}><td>{time(w.startMs)}–{time(w.endMs)}</td><td>{Math.round(w.distanceM)} m</td><td>{pct(w.gradePct)}</td><td>{names[w.direction]}</td></tr>)}</tbody></table></div>
        {report.windows.length>100&&<p className="tiny muted">Showing first 100 windows; summaries include all usable windows.</p>}
      </details>
    </>}
    <details><summary>Analysis method and limitations</summary><p>Net elevation change divided by recorded distance over {TERRAIN_POLICY.windowM} m windows (at least {TERRAIN_POLICY.minTailM} m at a contiguous section's end). Grades of at least +{TERRAIN_POLICY.flatGradePct}% are uphill; at most −{TERRAIN_POLICY.flatGradePct}% are downhill. Gaps, recording boundaries and low-accuracy elevation are not bridged. {report.withheldWindows>0?report.withheldWindows+" extreme-grade windows withheld. ":""}These are descriptive thresholds; device elevation can be noisy. No claim is made about equivalent flat-ground pace or physiological effort.</p></details>
  </section>;
}
