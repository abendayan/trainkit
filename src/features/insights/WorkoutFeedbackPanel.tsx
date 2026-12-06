import {useMemo,useState} from "react";
import type {Workout,ScheduledSession,AppState} from "../../types";
import {feedbackOptions,buildFeedback,feedbackQuestions} from "../../coaching/feedback";
import type {FeedbackDraft,WorkoutFeedback,FeedbackQuestion} from "../../coaching/feedback";
import {analyzeTrackQuality} from "../../coaching/trackQuality";
import {effectivePrescription} from "./model";

const labels:Record<string,string>={
  "as-planned":"Followed the plan","modified":"Changed the workout","stopped-early":"Stopped early","unplanned":"Unplanned session",
  "none":"None","under-5-min":"Less than 5 more minutes","5-to-15-min":"5–15 more minutes","over-15-min":"More than 15 minutes",
  "whole-session":"Whole session","quality-block":"Quality block","no-notable-impact":"No notable impact",
  "occurred":"Yes","trusted":"Seemed reliable","suspect":"Suspected inaccurate readings","no-issues":"No issues",
  "mild-issues":"Mild issues","significant-issues":"Significant issues",
};
const pretty=(s:string)=>labels[s]??s.replace(/-/g," ").replace(/^./,c=>c.toUpperCase());
const questions:Record<FeedbackQuestion,string>={
  sensor:"Did the flagged sensor readings seem reliable?",
  execution:"Did you complete the intended workout or change it?",
  rpe:"How hard did the session feel?",
  reserve:"How much more work could you have done at the same effort?",
  conditions:"Did the weather, wind or terrain affect the session?",
  fueling:"How did your energy and fueling feel during the session?",
};
type SingleKey="execution"|"reserve"|"reserveScope"|"effortPattern"|"wind"|"terrain"|"stops"|"energy"|"gut"|"hrSensor"|"gpsSensor"|"powerSensor";
const controls:Record<SingleKey,{label:string;options:readonly string[]}>={
  execution:{label:"How did you execute the workout?",options:feedbackOptions.execution},
  reserve:{label:"Remaining reserve at the same effort",options:feedbackOptions.reserve},
  reserveScope:{label:"Reserve refers to",options:feedbackOptions.reserveScope},
  effortPattern:{label:"Effort throughout the session",options:feedbackOptions.effortPattern},
  wind:{label:"Wind impact",options:feedbackOptions.wind},
  terrain:{label:"Terrain impact",options:feedbackOptions.terrain},
  stops:{label:"Did you stop during the session?",options:feedbackOptions.stops},
  energy:{label:"Energy during the session",options:feedbackOptions.energy},
  gut:{label:"Fueling / stomach tolerance",options:feedbackOptions.gut},
  hrSensor:{label:"Heart-rate sensor",options:feedbackOptions.sensor},
  gpsSensor:{label:"GPS sensor",options:feedbackOptions.sensor},
  powerSensor:{label:"Power sensor",options:feedbackOptions.sensor},
};

export default function WorkoutFeedbackPanel({state,schedule,workout,onSave}:{state:AppState;schedule:ScheduledSession[];workout:Workout;onSave:(feedback:WorkoutFeedback|undefined,rpe:number|undefined)=>void}){
  const [draft,setDraft]=useState<FeedbackDraft>(()=>{
    const {version:_,reportedAt:__,...rest}=workout.feedback??{version:1,reportedAt:""};
    return rest;
  });
  const [rpe,setRpe]=useState(workout.rpe===undefined?"":String(workout.rpe));
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const match=state.insights?.matches.find(m=>m.workoutId===workout.id);
  const session=schedule.find(s=>s.id===match?.sessionId);
  const prescription=session?effectivePrescription(state,session)?.prescription:undefined;
  const flags=useMemo(()=>workout.track?analyzeTrackQuality(workout.track,workout.sport).flags.filter(f=>f.level!=="gap"):[],[workout.track,workout.sport]);
  const qualityBlock=prescription?.blocks.some(b=>b.role==="quality");
  const prompts=feedbackQuestions(workout,{matchedPrescription:!!session,qualityBlock,hrFlags:flags.some(f=>f.metric==="heartRate"),gpsFlags:flags.some(f=>f.metric==="gps"),powerFlags:flags.some(f=>f.metric==="power")});
  const select=(key:SingleKey)=>{
    const {label,options}=controls[key];
    return <label key={key}>{label}<select value={draft[key]??""} onChange={e=>{
      const value=e.target.value||undefined;
      setDraft(prev=>{
        const next={...prev,[key]:value};
        if(key==="reserve"&&!value)next.reserveScope=undefined;
        if(key==="stops"&&value!=="occurred")next.stopReasons=undefined;
        return next;
      });setNotice("");
    }}><option value="">Not answered</option>{options.map(v=><option key={v} value={v}>{pretty(v)}</option>)}</select></label>;
  };
  const tags=(key:"weather"|"stopReasons",options:readonly string[])=>{
    const selected:readonly string[]=draft[key]??[];
    return <fieldset><legend>{key==="weather"?"Weather experienced (optional)":"Reasons for stops (optional)"}</legend>
      {options.map(v=><label key={v} className="checkbox-label"><input type="checkbox" checked={selected.includes(v)} onChange={e=>{
        const next=e.target.checked?[...selected,v]:selected.filter(x=>x!==v);
        setDraft(prev=>({...prev,[key]:next.length?next:undefined}));setNotice("");
      }}/>{pretty(v)}</label>)}
    </fieldset>;
  };
  const save=()=>{
    try{
      const n=rpe.trim()===""?undefined:Number(rpe);
      if(n!==undefined&&(!Number.isFinite(n)||n<0||n>10))throw new Error("RPE must be between 0 and 10.");
      const feedback=buildFeedback({...draft,comment:draft.comment?.trim()||undefined},new Date());
      onSave(feedback,n);setError("");setNotice("Workout feedback saved.");
    }catch(e){setError(e instanceof Error?e.message:"Could not save feedback.");}
  };
  return <section className="panel">
    <h3>How did the workout feel?</h3>
    <p>Optional athlete-reported context. Unanswered fields stay unknown; your recorded measurements and plan are not changed.</p>
    {prompts.length>0&&<div className="info-strip"><strong>Useful follow-up questions</strong><ul>{prompts.slice(0,3).map(q=><li key={q}>{questions[q]}</li>)}</ul></div>}
    <form className="form" onSubmit={e=>{e.preventDefault();save();}}>
      <label>Overall perceived effort (RPE, 0–10)<input type="number" min="0" max="10" step=".5" value={rpe} onChange={e=>{setRpe(e.target.value);setNotice("");}}/></label>
      {select("execution")}{select("reserve")}{draft.reserve&&select("reserveScope")}
      {select("effortPattern")}
      <details open={prompts.includes("sensor")||undefined}><summary>Recording reliability</summary>
        {select("hrSensor")}{select("gpsSensor")}{workout.sport!=="swim"&&select("powerSensor")}
      </details>
      <details open={prompts.includes("conditions")||undefined}><summary>Conditions and interruptions</summary>
        {workout.sport!=="swim"&&<>{select("wind")}{select("terrain")}</>}
        {tags("weather",feedbackOptions.weather)}{select("stops")}{draft.stops==="occurred"&&tags("stopReasons",feedbackOptions.stopReasons)}
      </details>
      <details open={prompts.includes("fueling")||undefined}><summary>Energy and fueling</summary>{select("energy")}{select("gut")}</details>
      <label>Additional context (optional)<textarea value={draft.comment??""} maxLength={2000} rows={3} onChange={e=>{setDraft(p=>({...p,comment:e.target.value}));setNotice("");}}/></label>
      {workout.feedback&&<p className="tiny muted">Last reported {new Date(workout.feedback.reportedAt).toLocaleString()}.</p>}
      <button className="button primary" type="submit">Save workout feedback</button>
      {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    </form>
  </section>;
}
