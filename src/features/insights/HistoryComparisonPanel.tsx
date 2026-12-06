import {useMemo,useState} from "react";
import type {AppState,Workout} from "../../types";
import {compareHistoricalRoutes,similarWorkouts,ROUTE_POLICY} from "../../coaching/routeComparison";
import type {ContextComparison} from "../../coaching/routeComparison";
const fmt=(n:number|undefined,digits=1)=>n===undefined?"Not recorded":n.toFixed(digits);
const clock=(sec:number)=>{
  const s=Math.max(0,Math.round(sec));
  return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
};
const pace=(sec:number|undefined)=>sec===undefined?"Not available":clock(sec)+"/km";
const totalPace=(w:Workout)=>w.distanceKm?w.durationMin*60/w.distanceKm:undefined;
function Context({items}:{items:ContextComparison[]}){
  return <details><summary>Comparison context ({items.filter(c=>c.status==="same").length} same labels, {items.filter(c=>c.status==="different").length} different, {items.filter(c=>c.status==="unknown").length} unknown)</summary>
    <div className="table-scroll"><table><thead><tr><th>Context</th><th>Selected</th><th>Previous</th></tr></thead><tbody>{items.map(c=><tr key={c.field}><td>{c.field} · {c.status}</td><td>{c.current??"Not recorded"}</td><td>{c.previous??"Not recorded"}</td></tr>)}</tbody></table></div>
  </details>;
}
export default function HistoryComparisonPanel({state,workout}:{state:AppState;workout:Workout}){
  const [scan,setScan]=useState(false);
  const excluded=state.insights?.excludedWorkoutIds.includes(workout.id);
  const previous=useMemo(()=>similarWorkouts(state,workout),[state,workout]);
  const routes=useMemo(()=>scan&&!excluded?compareHistoricalRoutes(state,workout):undefined,[scan,excluded,state,workout]);
  const currentStart=workout.track?.startMs??0;
  if(excluded)return <section className="panel"><h3>Historical comparisons</h3><p>This activity is excluded from analysis. Include it before comparing history.</p></section>;
  return <section className="panel">
    <h3>Historical comparisons</h3>
    <p>Compare earlier workouts using recorded context and similar volume. Measured pace and heart rate are not used to select similar workouts.</p>
    {previous.length===0?<p>No earlier same-sport activities with sufficiently similar volume were found.</p>:<details><summary>Similar workouts ({previous.length})</summary>
      {previous.map(({workout:old,context})=><div key={old.id}>
        <h4>{old.date} · {old.sourceName}</h4>
        <div className="table-scroll"><table><thead><tr><th>Measurement</th><th>Selected</th><th>Previous</th></tr></thead><tbody>
          <tr><td>Recorded distance</td><td>{fmt(workout.distanceKm,2)} km</td><td>{fmt(old.distanceKm,2)} km</td></tr>
          <tr><td>Recorded duration</td><td>{clock(workout.durationMin*60)}</td><td>{clock(old.durationMin*60)}</td></tr>
          <tr><td>Recorded pace</td><td>{pace(totalPace(workout))}</td><td>{pace(totalPace(old))}</td></tr>
          <tr><td>Recorded mean HR</td><td>{fmt(workout.avgHeartRate,0)}</td><td>{fmt(old.avgHeartRate,0)}</td></tr>
          <tr><td>Reported RPE</td><td>{fmt(workout.rpe)}</td><td>{fmt(old.rpe)}</td></tr>
        </tbody></table></div>
        <Context items={context}/>
      </div>)}
    </details>}
    {workout.track?.points.some(p=>p.latitude!==undefined&&p.longitude!==undefined)?<>
      <h4>Shared GPS route sections</h4>
      <p>Find the longest continuous same-direction shared section, even if the workouts have different distances or starting points.</p>
      {!scan?<button type="button" className="button secondary" onClick={()=>setScan(true)}>Find matching historical routes</button>:null}
      {routes&&<>
        <p className="tiny muted">Checked {routes.scanned} of {routes.eligible} eligible earlier GPS activities (most recent {ROUTE_POLICY.maxHistory} at most). {routes.limited?routes.limited+" comparisons exceeded the search limit. ":""}Candidates require at least {ROUTE_POLICY.minSharedM} m of ordered GPS geometry.</p>
        {routes.matches.length===0?<p>No shared continuous route candidate was found in the searched history. Missing GPS or recording boundaries can prevent a match.</p>:routes.matches.slice(0,5).map(m=>{
          const oldStart=m.workout.track!.startMs,a=m.route.current,b=m.route.previous;
          const currentSeconds=(a.endMs-a.startMs)/1000,oldSeconds=(b.endMs-b.startMs)/1000;
          return <div key={m.workout.id}>
            <h4>{m.workout.date} · {(a.distanceM/1000).toFixed(2)} km shared GPS route</h4>
            <p>Mean GPS alignment separation {m.route.meanSeparationM.toFixed(1)} m. {m.route.ambiguous?"More than one plausible alignment (repeated route); do not interpret the differences as progress.":"One strongest alignment found."}</p>
            <div className="table-scroll"><table><thead><tr><th>Matched section</th><th>Selected</th><th>Previous</th></tr></thead><tbody>
              <tr><td>Elapsed boundaries</td><td>{clock((a.startMs-currentStart)/1000)}–{clock((a.endMs-currentStart)/1000)}</td><td>{clock((b.startMs-oldStart)/1000)}–{clock((b.endMs-oldStart)/1000)}</td></tr>
              <tr><td>Elapsed time</td><td>{clock(currentSeconds)}</td><td>{clock(oldSeconds)}</td></tr>
              <tr><td>GPS-distance elapsed pace</td><td>{pace(currentSeconds*1000/a.distanceM)}</td><td>{pace(oldSeconds*1000/b.distanceM)}</td></tr>
              <tr><td>Recorded-distance coverage</td><td>{Math.round(m.currentMetrics.distanceCoverage*100)}%</td><td>{Math.round(m.previousMetrics.distanceCoverage*100)}%</td></tr>
              <tr><td>HR sample mean (bpm)</td><td>{fmt(m.currentMetrics.avgHeartRate,0)} · {m.currentMetrics.heartRateSamples} samples</td><td>{fmt(m.previousMetrics.avgHeartRate,0)} · {m.previousMetrics.heartRateSamples} samples</td></tr>
              <tr><td>Flagged HR excluded</td><td>{m.currentMetrics.excludedHrSamples}</td><td>{m.previousMetrics.excludedHrSamples}</td></tr>
            </tbody></table></div>
            <Context items={m.context}/>
          </div>;
        })}
        {routes.matches.length>5&&<p>Showing the five longest matches.</p>}
      </>}
      <p className="tiny muted">Local GPS geometry is approximate; nearby parallel paths can match. Stops are included in elapsed time. Missing or questionable sensor data remains missing, and route matching alone does not establish equivalent effort or fitness improvement.</p>
    </>:<p className="tiny muted">Import a recorded GPS track to compare common route sections.</p>}
  </section>;
}
