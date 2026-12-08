import {useMemo,useState} from "react";
import type {AppState,Workout} from "../../types";
import {RACE_DISTANCES,raceName,formatRaceTime,parseRaceTime,raceDistance,validRaceResult,validRunningDate,validMileage,validRunningAnchors} from "../../coaching/runningCalibration";
import type {RaceResult,RaceDistance,RunningCalibration,RunningAnchors,MileageReference} from "../../coaching/runningCalibration";
import {RUNNING_POLICY} from "../../coaching/runningPerformance";
import type {RunningPerformance,RunTarget,PaceRange,RaceEstimate} from "../../coaching/runningPerformance";
import "./running-performance.css";

const clock=(sec:number)=>{const n=Math.round(sec);return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");};
const roundPace=(n:number)=>Math.round(n/5)*5;
export function paceRangeText(p:PaceRange){const a=roundPace(p.fast),b=roundPace(p.slow);return clock(a)+(a===b?"":"–"+clock(b))+" /km";}
export function targetHrText(hr:NonNullable<RunTarget["hr"]>){
  return (hr.approximate?"~":"")+(hr.min===undefined?"≤"+hr.max:hr.min+"–"+hr.max)+" bpm";
}
export function targetText(t:RunTarget){
  return [t.pace?paceRangeText(t.pace):"",t.hr?targetHrText(t.hr):""].filter(Boolean).join(" · ");
}
export function RunningTargetLine({target}:{target:RunTarget}){
  const text=targetText(target);
  return <p className="run-target-line">{text?<><strong>{target.qualityOnly?"Work block":target.kind==="strides"?"Easy base":"Suggested"}:</strong> {text}</>:target.cue}</p>;
}
export function RunningTargetCard({target,onProfile}:{target:RunTarget;onProfile?:()=>void}){
  return <section className="run-target-card" aria-label="Suggested running target"><div className="run-target-card-head"><span className="eyebrow">{target.qualityOnly?"SUGGESTED WORK BLOCK":target.kind==="strides"?"SUGGESTED EASY BASE":"SUGGESTED TARGET"}</span>{onProfile&&<button className="text-button" type="button" onClick={onProfile}>Running profile</button>}</div>
    <strong className="run-target-value">{targetText(target)||"By effort"}</strong>
    <p>{target.cue}</p><small>{target.basis}</small>
  </section>;
}
function estimatedSeconds(e:RaceEstimate){
  if(e.kind==="recorded")return e.seconds;
  const step=e.distanceKm<=10?15:e.distanceKm<42.195?60:300;
  return Math.round(e.seconds/step)*step;
}
const estimateLabel=(e:RaceEstimate)=>e.kind==="recorded"?"Recent result":e.kind==="mileage-model"?"Mileage-adjusted estimate":e.kind==="equivalent-only"?"Equivalence only":"Race estimate";
const KINDS=["recovery","easy","aerobic","long","threshold","marathon-pace","vo2max","strides"] as const;
export default function RunningPerformancePanel({performance:p,calibration,onAdd,onEdit,onRemove,onSettings}:{performance:RunningPerformance;calibration:RunningCalibration;onAdd:()=>void;onEdit:(id:string)=>void;onRemove:(id:string)=>void;onSettings:()=>void}){
  return <div className="running-performance">
    <section className="panel running-section" aria-label="Race predictions">
      <header className="running-heading"><div><p className="eyebrow">CURRENT FITNESS</p><h2>Race predictions</h2></div><button className="button secondary" type="button" onClick={onAdd}>Add race result</button></header>
      {!p.reference?<p className="muted">Confirm a recent race or time trial to estimate your race times.</p>:<p className="running-reference">Based on {raceName(p.reference.distanceKm)} · {formatRaceTime(p.reference.timeSec)} · {p.reference.date}</p>}
      <div className="race-prediction-grid">{RACE_DISTANCES.map(distance=>{
        const e=p.estimates.find(x=>x.distanceKm===distance);
        return <article key={distance} className="race-prediction"><span>{raceName(distance)}</span><strong>{e?(e.kind==="recorded"?"":"≈ ")+formatRaceTime(estimatedSeconds(e)):"—"}</strong>
          {e&&<><small>{clock(estimatedSeconds(e)/distance)} /km</small><small className="race-prediction-basis">{estimateLabel(e)}</small>{e.kind!=="recorded"&&<small>From {raceName(e.source.distanceKm)} · {e.source.date}</small>}</>}
        </article>;
      })}</div>
      {p.estimates.some(x=>x.kind==="equivalent-only")&&<p className="tiny muted">Marathon equivalence is optimistic, not a pacing target. Add reliable typical mileage for a marathon estimate.</p>}
      {p.estimates.some(x=>x.kind==="mileage-model")&&<p className="tiny muted">Marathon estimate assumes suitable race preparation and complete mileage; race day may be substantially slower.</p>}
      <div className="running-reference-row"><span>{p.mileage?Math.round(p.mileage.kmPerWeek)+" km/week · "+(p.mileage.basis==="recorded"?"4-week recorded median":"confirmed typical mileage"):"Typical weekly mileage unavailable"}</span>{p.longestKm!==undefined&&<span>Longest recent run: {Number(p.longestKm.toFixed(1))} km</span>}</div>
      <details className="running-disclosure"><summary>Race references ({calibration.races.length})</summary>
        {!calibration.races.length&&<p className="muted">No confirmed race results.</p>}
        {calibration.races.map(r=><div className="running-reference-item" key={r.id}><div><strong>{raceName(r.distanceKm)} · {formatRaceTime(r.timeSec)}</strong><small>{r.date}{p.races.some(x=>x.id===r.id)?" · Used in current estimates":" · Not used in current estimates"}</small></div><button type="button" className="text-button" onClick={()=>onEdit(r.id)}>Edit</button><button type="button" className="text-button" onClick={()=>onRemove(r.id)}>Remove</button></div>)}
      </details>
    </section>
    <section className="panel running-section" aria-label="Running training targets">
      <header className="running-heading"><div><p className="eyebrow">YOUR RUNNING INTENSITY</p><h2>Training targets</h2></div><button className="button secondary" type="button" onClick={onSettings}>HR & mileage</button></header>
      <p className="tiny muted">Pace on flat ground in good conditions. Effort and your known HR cap take priority.</p>
      <div className="running-target-table"><div className="running-target-header"><span>Session</span><span>Pace</span><span>Heart rate</span></div>
        {KINDS.map(k=>{const t=p.targets[k];return <div className="running-target-row" key={k}><div><strong>{t.label}</strong>{k==="strides"&&<small>Easy base only</small>}{k==="vo2max"&&<small>3–5 min reps</small>}{t.qualityOnly&&k!=="vo2max"&&<small>Work block</small>}</div><strong>{t.pace?paceRangeText(t.pace):"By effort"}</strong><span>{t.hr?targetHrText(t.hr):"—"}</span></div>;})}
      </div>
      {p.easy&&<p className="running-reference">Recent easy runs · {p.easy.days} days · {paceRangeText(p.easy.pace)}{p.easy.meanHr?" · "+Math.round(p.easy.meanHr.min)+"–"+Math.round(p.easy.meanHr.max)+" bpm observed":""}</p>}
      {!p.hr&&<p className="tiny muted">Add tested or coach-defined HR references to personalize heart-rate guidance. No age-based HRmax estimate.</p>}
      <details className="running-disclosure"><summary>How it works</summary>
        <p>Race results are confirmed by you and used for {RUNNING_POLICY.raceDays} days, within {RUNNING_POLICY.comparableRaceDays} days of your newest result. Estimates reflect current fitness, not improvement by race day.</p>
        <p>Shorter races use Riegel (exponent 1.07). Marathon uses Vickers &amp; Vertosick’s Model 1 when typical mileage is available. A recent result at the same distance is shown as observed, not predicted. No individual confidence interval is claimed.</p>
        <p>Training pace uses Daniels–Gilbert performance-equivalent oxygen cost, low-intensity effort ranges and an approximate one-hour threshold effort. Recent easy-run pace comes from the middle half of daily medians, not a measured aerobic threshold. HR anchors are your tested or coach-defined values, or approximate fractions of your measured maximum. No HR target for short intervals.</p>
        <p>Targets are suggestions, not source-plan edits. Hills, wind, heat, fatigue and sensor errors can invalidate pace/HR comparisons; use conversational effort for easy runs. Source race-pace blocks take precedence.</p>
        <p><a href="https://doi.org/10.1186/s13102-016-0052-y" target="_blank" rel="noopener noreferrer">Race prediction study</a> · <a href="https://doi.org/10.1186/s40798-022-00438-7" target="_blank" rel="noopener noreferrer">Running intensity review</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/35661059/" target="_blank" rel="noopener noreferrer">Talk test / threshold methods</a> · <a href="https://support.vdoto2.com/v-o2-faq/" target="_blank" rel="noopener noreferrer">Daniels performance calibration</a></p>
      </details>
    </section>
  </div>;
}
function nearestDistance(w:Workout):RaceDistance|undefined{
  if(w.distanceKm===undefined)return;
  return RACE_DISTANCES.find(d=>Math.abs(w.distanceKm!-d)/d<=.03);
}
export function RaceResultForm({state,today,existing,workout,onSave}:{state:AppState;today:string;existing?:RaceResult;workout?:Workout;onSave:(r:RaceResult)=>void}){
  const calibration=state.insights?.runningCalibration;
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]);
  const recent=useMemo(()=>state.workouts.filter(w=>w.sport==="run"&&w.source!=="demo"&&w.date<=today&&validRunningDate(w.date)&&w.date>=new Date(Date.parse(today)-120*86400000).toISOString().slice(0,10)&&!state.insights?.excludedWorkoutIds.includes(w.id)&&nearestDistance(w)!==undefined)
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,40),[state.workouts,state.insights?.excludedWorkoutIds,today]);
  const initialWorkout=workout&&!ignored.has(workout.id)&&workout.source!=="demo"&&workout.sport==="run"&&workout.date<=today?workout:undefined;
  const [workoutId,setWorkoutId]=useState(existing?.workoutId??initialWorkout?.id??"");
  const [date,setDate]=useState(existing?.date??initialWorkout?.date??today);
  const [distance,setDistance]=useState<string>(String(existing?.distanceKm??(initialWorkout?nearestDistance(initialWorkout)??"":"")));
  const [time,setTime]=useState(existing?formatRaceTime(existing.timeSec):initialWorkout&&nearestDistance(initialWorkout)?formatRaceTime(initialWorkout.durationMin*60):"");
  const [confirmed,setConfirmed]=useState(false),[error,setError]=useState("");
  const choose=(id:string)=>{
    setWorkoutId(id);setConfirmed(false);
    const w=recent.find(x=>x.id===id);
    if(w){setDate(w.date);setDistance(String(nearestDistance(w)??""));setTime(formatRaceTime(w.durationMin*60));}
    else{setDate(today);setDistance("");setTime("");}
  };
  return <form className="form running-reference-form" onSubmit={e=>{
    e.preventDefault();
    const d=Number(distance),seconds=parseRaceTime(time);
    const candidate:unknown={id:existing?.id??crypto.randomUUID(),date,distanceKm:d,timeSec:seconds,confirmed,...(workoutId?{workoutId}:{})};
    if(!validRaceResult(candidate)||date>today){setError("Enter a valid distance, date, elapsed time and confirm the effort.");return;}
    if(workoutId&&ignored.has(workoutId)){setError("This activity is excluded. Choose another result.");return;}
    if(workoutId&&state.workouts.some(w=>w.id===workoutId&&w.date!==date)){setError("The reference date must match the selected activity.");return;}
    const duplicate=calibration?.races.find(r=>r.id!==candidate.id&&(r.date===candidate.date&&r.distanceKm===candidate.distanceKm||candidate.workoutId&&candidate.workoutId===r.workoutId));
    if(duplicate&&!window.confirm("Replace the existing reference for this race?"))return;
    try{onSave(candidate);}catch(e){setError(e instanceof Error?e.message:"Could not save the race reference.");}
  }}>
    {!existing&&!initialWorkout&&recent.length>0&&<label>Use a recorded activity (optional)<select value={workoutId} onChange={e=>choose(e.target.value)}><option value="">Enter official result manually</option>{recent.map(w=><option key={w.id} value={w.id}>{w.date} · {w.distanceKm?.toFixed(2)} km · {formatRaceTime(w.durationMin*60)}</option>)}</select></label>}
    {workoutId&&<p className="tiny muted">Check the official elapsed/chip time. A recording's duration can exclude pauses.</p>}
    <label>Race date<input type="date" value={date} max={today} required disabled={!!workoutId} onChange={e=>{setDate(e.target.value);setConfirmed(false);}}/></label>
    <label>Race distance<select value={distance} onChange={e=>{setDistance(e.target.value);setConfirmed(false);}} required><option value="">Choose distance</option>{RACE_DISTANCES.map(d=><option key={d} value={d}>{raceName(d)}</option>)}</select></label>
    <label>Elapsed time (m:ss or h:mm:ss)<input type="text" value={time} placeholder="25:00" required onChange={e=>{setTime(e.target.value);setConfirmed(false);}} /></label>
    <label className="checkbox-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> This was a continuous, race-effort road race or time trial with accurate distance and elapsed time, in representative conditions.</label>
    {error&&<p role="alert" className="alert error">{error}</p>}
    <button type="submit" className="button primary" disabled={!confirmed}>Save race result</button>
  </form>;
}
export type ReferenceSettings={hr?:RunningAnchors;mileage?:MileageReference};
const field=(value:number|undefined)=>value===undefined?"":String(value);
export function RunningSettingsForm({calibration,performance:p,today,onSave}:{calibration:RunningCalibration;performance:RunningPerformance;today:string;onSave:(settings:ReferenceSettings)=>void}){
  const [date,setDate]=useState(calibration.hr?.date??today);
  const [values,setValues]=useState({recoveryCap:field(calibration.hr?.recoveryCap),easyCap:field(calibration.hr?.easyCap),thresholdHr:field(calibration.hr?.thresholdHr),maxHr:field(calibration.hr?.maxHr)});
  const [mileage,setMileage]=useState(field(calibration.mileage?.kmPerWeek)),[mileageDate,setMileageDate]=useState(calibration.mileage?.date??today);
  const [error,setError]=useState("");
  const fields=[["recoveryCap","Recovery HR cap"],["easyCap","Easy / aerobic HR cap"],["thresholdHr","Threshold HR (tested)"],["maxHr","Maximum HR (measured)"]] as const;
  return <form className="form running-reference-form" onSubmit={e=>{
    e.preventDefault();
    const hr=Object.values(values).some(v=>v.trim())?{date,...Object.fromEntries(Object.entries(values).filter(([,v])=>v.trim()).map(([k,v])=>[k,Number(v)]))}:undefined;
    const m=mileage.trim()?{date:mileageDate,kmPerWeek:Number(mileage)}:undefined;
    if(hr&&(!validRunningAnchors(hr)||hr.date>today)||m&&(!validMileage(m)||m.date>today)){setError("Review dates and HR order: recovery ≤ easy < threshold < maximum. Mileage must be valid.");return;}
    try{onSave({hr:hr as RunningAnchors|undefined,mileage:m});}catch(e){setError(e instanceof Error?e.message:"Could not save running settings.");}
  }}>
    <p>Optional. Enter only tested or coach-defined running values. Leave unknown values blank.</p>
    <label>HR reference date<input type="date" max={today} value={date} onChange={e=>setDate(e.target.value)} required/></label>
    <div className="running-form-grid">{fields.map(([key,title])=><label key={key}>{title} (bpm)<input type="number" min={key==="maxHr"?100:60} max="250" step="1" value={values[key]} placeholder="Not set" onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/></label>)}</div>
    <label>Typical running km/week (optional)<input type="number" min="0" max="300" step="0.1" value={mileage} placeholder={p.mileage?.basis==="recorded"?Math.round(p.mileage.kmPerWeek)+" recorded":"Use recorded mileage if sufficient"} onChange={e=>setMileage(e.target.value)}/></label>
    {mileage.trim()&&<label>Mileage reference date<input type="date" max={today} value={mileageDate} onChange={e=>setMileageDate(e.target.value)} required/></label>}
    <p className="tiny muted">Confirm typical marathon-training mileage if your activity history is incomplete. Blank uses the recent recorded median when available.</p>
    {error&&<p role="alert" className="alert error">{error}</p>}
    <button className="button primary" type="submit">Save running references</button>
  </form>;
}
