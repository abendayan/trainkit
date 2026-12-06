import { useMemo,useState } from "react";
import type { AppState,ScheduledSession,Workout } from "../../types";
import type { SegmentRole,SegmentReview,SegmentWindow } from "../../coaching/segmentation";
import { segmentRoles,proposeSegments,reviewSegments,reviewedWindows,summarizeSegment,recordedLapWindows,recordedHealthWindows,trackEnd,distanceSpans } from "../../coaching/segmentation";
import { analyzeTrackQuality } from "../../coaching/trackQuality";
import { effectivePrescription } from "./model";
const titles:Record<SegmentRole,string>={warmup:"Warm-up",main:"Main / aerobic",quality:"Quality / intervals",recovery:"Recovery",cooldown:"Cool-down"};
const clock=(sec:number)=>{
  const s=Math.max(0,Math.round(sec));
  return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(n=>String(n).padStart(2,"0")).join(":");
};
const pace=(sec:number)=>Math.floor(Math.round(sec)/60)+":"+String(Math.round(sec)%60).padStart(2,"0")+"/km";
export default function SegmentPanel({state,schedule,workout,onSave}:{
  state:AppState;schedule:ScheduledSession[];workout:Workout;onSave:(review:SegmentReview)=>void;
}){
  const track=workout.track!;
  const [role,setRole]=useState<SegmentRole>("quality");
  const [from,setFrom]=useState(""),[to,setTo]=useState("");
  const [error,setError]=useState("");
  const match=state.insights?.matches.find(m=>m.workoutId===workout.id);
  const session=schedule.find(s=>s.id===match?.sessionId&&s.sport===workout.sport);
  const prescription=session?effectivePrescription(state,session)?.prescription:undefined;
  const quality=useMemo(()=>analyzeTrackQuality(track,workout.sport),[track,workout.sport]);
  const spans=useMemo(()=>distanceSpans(track,workout.sport,quality),[track,workout.sport,quality]);
  const proposed=useMemo(()=>proposeSegments(workout,prescription),[workout,prescription]);
  const reviewed=useMemo(()=>reviewedWindows(workout),[workout]);
  const laps=useMemo(()=>recordedLapWindows(track),[track]);
  const healthWindows=useMemo(()=>recordedHealthWindows(track),[track]);
  const last=trackEnd(track);
  const length=(last-track.startMs)/1000;
  const add=(windows:SegmentWindow[])=>{
    try {onSave(reviewSegments(workout,windows));setError("");}
    catch(e){setError(e instanceof Error?e.message:"Could not save the reviewed blocks.");}
  };
  const time=(ms:number)=>clock((ms-track.startMs)/1000);
  const measurements=(w:Pick<SegmentWindow,"startMs"|"endMs">)=>{
    const s=summarizeSegment(track,workout.sport,w,quality,spans);
    const parts=[clock(s.elapsedSec)+" elapsed"];
    if(s.measuredDistanceM!==undefined)parts.push((s.measuredDistanceM/1000).toFixed(2)+" km measured ("+Math.round(s.distanceCoverage*100)+"% time covered)");
    if(s.recordedDistancePaceSecKm!==undefined)parts.push(pace(s.recordedDistancePaceSecKm)+" measured-interval pace");
    if(s.avgHeartRate!==undefined)parts.push(Math.round(s.avgHeartRate)+" bpm sample mean ("+s.heartRateSamples+" readings)");
    if(s.excludedHrSamples)parts.push(s.excludedHrSamples+" HR readings excluded");
    if(s.avgPowerWatts!==undefined)parts.push(Math.round(s.avgPowerWatts)+" W sample mean");
    return parts.join(" · ");
  };
  return <section className="panel">
    <h3>Workout blocks</h3>
    <p>Identify what was actually run or ridden. Recorded laps, source-based candidates and your confirmed blocks are different kinds of evidence.</p>
    <p className="tiny muted">{session?"Matched session: "+session.title:"Match this activity to a planned session for prescription-based candidates."} {prescription?"Source: "+prescription.purpose+" · "+prescription.coverage+" instructions.":"No structured prescription available."}</p>
    {reviewed.length>0&&<><h4>Reviewed blocks</h4><ol>{reviewed.map((w,i)=><li key={w.startMs+":"+w.endMs}><strong>{titles[w.role]} · {time(w.startMs)}–{time(w.endMs)}</strong><p>{measurements(w)}</p><button type="button" className="text-button" onClick={()=>add(reviewed.filter((_,j)=>j!==i))}>Remove label</button></li>)}</ol></>}
    {workout.segmentReview?.windows.length&&!reviewed.length?<p role="status">The recording changed; the previous reviewed blocks are not applied. Review the current recording again.</p>:null}
    {proposed.length>0?<details open={reviewed.length===0}>
      <summary>Prescription-based candidates ({proposed.length})</summary>
      <p className="tiny muted">Candidates need confirmation. Faster laps do not prove threshold intensity; terrain and effort can change the interpretation. Ordered boundaries can be estimated from recorded distances.</p>
      {proposed.every((w,i)=>i===0||w.startMs>=proposed[i-1].endMs)&&!reviewed.length&&<button type="button" className="button secondary" onClick={()=>add(proposed.map(({startMs,endMs,role})=>({startMs,endMs,role})))}>Confirm all candidate blocks</button>}
      <ol>{proposed.slice(0,100).map((w,i)=><li key={i}><strong>{titles[w.role]} · {time(w.startMs)}–{time(w.endMs)}</strong><p>{w.reason}</p><p>{measurements(w)}</p><button type="button" className="text-button" disabled={reviewed.some(r=>r.startMs<w.endMs&&r.endMs>w.startMs)} onClick={()=>add([...reviewed,{startMs:w.startMs,endMs:w.endMs,role:w.role}])}>Confirm this block</button></li>)}</ol>
      {proposed.length>100&&<p className="tiny muted">Showing the first 100 candidates.</p>}
    </details>:<p>No reliable automatic block candidate from the available prescription and recording. Mark the actual boundaries below.</p>}
    {healthWindows.length>0&&<details open>
      <summary>Recorded Apple Health laps and segments ({healthWindows.length})</summary>
      <p className="tiny muted">These are source-recorded time intervals, not inferred workout roles. Segments can overlap. Confirm a label only when you know which block it represents.</p>
      <ol>{healthWindows.slice(0,100).map((e,i)=><li key={i}>
        <strong>{e.legacy?"Legacy lap":e.kind==="activity"?"Activity part":e.kind==="lap"?"Lap":"Segment"} {i+1} · {time(e.startMs)}–{time(e.endMs)}</strong>
        <p>{measurements(e)}</p>
        {e.distanceM!==undefined&&<p>Source recorded distance: {(e.distanceM/1000).toFixed(2)} km</p>}
        <button type="button" className="text-button" onClick={()=>{setFrom(String((e.startMs-track.startMs)/1000));setTo(String((e.endMs-track.startMs)/1000));}}>Use boundaries</button>
      </li>)}</ol>
      {healthWindows.length>100&&<p className="tiny muted">Showing the first 100 intervals.</p>}
    </details>}
    {laps.length>0&&<details><summary>Recorded laps ({laps.length})</summary><ol>{laps.slice(0,100).map(l=><li key={l.index}><strong>Lap {l.index+1} · {time(l.startMs)}–{time(l.endMs)}</strong> {l.distanceM===undefined?"":(l.distanceM/1000).toFixed(2)+" km"} {l.durationSec===undefined?"":clock(l.durationSec)+" recorded timer"} <button type="button" className="text-button" onClick={()=>{setFrom(String((l.startMs-track.startMs)/1000));setTo(String((l.endMs-track.startMs)/1000));}}>Use boundaries</button></li>)}</ol>{laps.length>100&&<p className="tiny muted">Showing first 100 laps.</p>}</details>}
    <div className="form">
      <h4>Label an actual block</h4>
      <label>Role<select value={role} onChange={e=>setRole(e.target.value as SegmentRole)}>{segmentRoles.map(r=><option key={r} value={r}>{titles[r]}</option>)}</select></label>
      <div className="form-grid">
        <label>Start (elapsed seconds)<input type="number" min="0" max={length} step=".001" value={from} onChange={e=>setFrom(e.target.value)} /></label>
        <label>End (elapsed seconds)<input type="number" min="0" max={length} step=".001" value={to} onChange={e=>setTo(e.target.value)} /></label>
      </div>
      <p className="tiny muted">Recording length: {clock(length)} ({length} s). Blocks cannot overlap. Unlabeled time remains unknown.</p>
      <button type="button" className="button secondary" disabled={!from.trim()||!to.trim()||!Number.isFinite(Number(from))||!Number.isFinite(Number(to))||Number(from)<0||Number(to)>length||Number(to)<=Number(from)} onClick={()=>add([...reviewed,{role,startMs:track.startMs+Math.round(Number(from)*1000),endMs:track.startMs+Math.round(Number(to)*1000)}])}>Save reviewed block</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <p className="tiny muted">Measured distance may be partial. Pace is withheld below 90% recorded-distance time coverage, and is not a moving-time estimate. Heart rate excludes flagged readings and uses observed sample means; raw samples are not edited.</p>
  </section>;
}
