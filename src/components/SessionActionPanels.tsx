import {useMemo,useState} from "react";
import type {AppState,ScheduledSession,Workout} from "../types";
import type {SessionMatch} from "../features/insights/model";
import {compatibleVolume,sessionLinkCandidates,suggestedLinkOutcome,workoutPlanCandidates} from "../lib/sessionLinking";
import type {SessionLinkInput} from "../lib/sessionLinking";
import {quickMoveDates,quickMovePreview} from "../lib/quickMove";
import type {QuickMovePreview} from "../lib/quickMove";
import {civilDay,dateString} from "../lib/planner";
import {SportIcon,sportNames} from "./Primitives";
import {formatPace} from "../lib/analytics";
import "./session-actions.css";

const pretty=(date:string)=>new Date(date+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});
const distance=(km:number,sport:Workout["sport"])=>sport==="swim"?Math.round(km*1000)+" m":Number(km.toFixed(2))+" km";
const planned=(s:ScheduledSession)=>[s.distanceKm===undefined?"":distance(s.distanceKm,s.sport),s.durationMin===undefined?"":Math.round(s.durationMin)+" min"].filter(Boolean).join(" · ")||"No published distance or duration";
const actual=(w:Workout)=>[Math.round(w.durationMin)+" min",w.distanceKm===undefined?"":distance(w.distanceKm,w.sport),w.distanceKm===undefined?"":formatPace(w.durationMin,w.distanceKm,w.sport)].filter(Boolean).join(" · ");
const clock=(w:Workout)=>w.startDate&&Number.isFinite(Date.parse(w.startDate))?new Date(w.startDate).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"}):"";
const outcomeLabels={full:"Completed in full",partial:"Partially completed",substitution:"Replacement / substitution"} as const;
const message=(e:unknown)=>e instanceof Error?e.message:"The workout changed. Review the current details and try again.";
function RecordingChoice({workout:w,session:s,selected,onSelect}:{workout:Workout;session:ScheduledSession;selected:boolean;onSelect:()=>void}){
  return <button type="button" className={"session-choice"+(selected?" selected":"")} aria-pressed={selected} onClick={onSelect}>
    <SportIcon sport={w.sport}/><span><strong>{w.benchmark||sportNames[w.sport]+" activity"}</strong>
      <small>{pretty(w.date)}{clock(w)?" · "+clock(w):""} · {w.sourceName}</small><small>{actual(w)}</small>
      <small>{w.sport!==s.sport?"Different sport · substitution":w.date!==s.date?"Different date · review manually":compatibleVolume(s,w)?"Same day · compatible volume":"Same day · review target or volume"}</small></span>
    <span className="session-choice-indicator" aria-hidden="true">{selected?"✓":"○"}</span>
  </button>;
}
export function SessionLinkPanel({state,session,today,initialWorkoutId,onSave,onRemove,onReport,onLog,busy=false}:{state:AppState;session:ScheduledSession;today:string;initialWorkoutId?:string;onSave:(input:SessionLinkInput)=>void;onRemove:(expected:SessionMatch)=>void;onReport:(id:string)=>void;onLog:()=>void;busy?:boolean}){
  const current=state.insights?.matches.find(m=>m.sessionId===session.id);
  const linked=state.workouts.find(w=>w.id===current?.workoutId);
  const candidates=useMemo(()=>sessionLinkCandidates(state,session,today),[state,session,today]);
  const sameDay=candidates.filter(w=>w.date===session.date&&w.sport===session.sport);
  const initial=candidates.find(w=>w.id===(initialWorkoutId??current?.workoutId))??(!current&&sameDay.length===1?sameDay[0]:undefined);
  const [selectedId,setSelectedId]=useState(initial?.id??"");
  const [outcome,setOutcome]=useState<SessionMatch["outcome"]|"">(initial&&current?.workoutId===initial.id?current.outcome:initial?suggestedLinkOutcome(session,initial):"");
  const [more,setMore]=useState(false),[query,setQuery]=useState(""),[limit,setLimit]=useState(20),[error,setError]=useState("");
  const selected=candidates.find(w=>w.id===selectedId);
  const search=query.trim().toLowerCase();
  const extras=candidates.filter(w=>!(w.date===session.date&&w.sport===session.sport)).filter(w=>!search||[w.date,w.sourceName,w.benchmark??"",sportNames[w.sport]].join(" ").toLowerCase().includes(search));
  const select=(w:Workout)=>{setSelectedId(w.id);setOutcome(current?.workoutId===w.id?current.outcome:suggestedLinkOutcome(session,w));setError("");};
  return <form className="form session-action-panel" onSubmit={e=>{e.preventDefault();if(!selected||!outcome||busy)return;try{onSave({sessionId:session.id,workoutId:selected.id,outcome,expected:current});setError("");}catch(err){setError(message(err));}}}>
    <div className="session-action-target"><SportIcon sport={session.sport}/><div><strong>{session.title}</strong><p>{pretty(session.date)} · {planned(session)}</p></div></div>
    {current&&<div className="info-strip"><strong>{current.origin==="automatic"?"Automatically linked · review or confirm":"Linked recording"}</strong><p>{linked?pretty(linked.date)+" · "+actual(linked):"The linked recording is not currently available."}</p><p>{outcomeLabels[current.outcome]}. {current.origin==="automatic"?"The day, sport and recorded volume matched; actual execution is not verified.":"The recording is kept even if the link is removed."}</p>
      <div className="button-row">{linked&&<button className="button secondary" type="button" onClick={()=>onReport(linked.id)}>View analysis</button>}<button className="button secondary danger" type="button" disabled={busy} onClick={()=>{if(window.confirm("Remove this link? The recorded workout is kept and will not be automatically linked again."))try{onRemove(current);setError("");}catch(err){setError(message(err));}}}>Unlink workout</button></div></div>}
    <div><h3>Recordings on this day</h3><p className="tiny muted">Choose the actual activity for this planned workout. Activities linked to another session or excluded from analysis are not offered.</p>
      {sameDay.length>1&&<p className="info-strip">Multiple same-sport recordings are available. Select the correct workout using its start time, distance and duration.</p>}
      {sameDay.length?<div className="session-choices">{sameDay.map(w=><RecordingChoice key={w.id} workout={w} session={session} selected={selectedId===w.id} onSelect={()=>select(w)}/>)}</div>:<p>No available {sportNames[session.sport].toLowerCase()} recording on {pretty(session.date)}.</p>}
    </div>
    {selected&&!(selected.date===session.date&&selected.sport===session.sport)&&!more&&<div><h3>Selected recording</h3><RecordingChoice workout={selected} session={session} selected onSelect={()=>select(selected)}/></div>}
    <button type="button" className="button secondary" aria-expanded={more} onClick={()=>setMore(x=>!x)}>{more?"Hide other recordings":"Find another date or sport"}</button>
    {more&&<div className="form"><label>Search by date, sport or recording source<input value={query} onChange={e=>{setQuery(e.target.value);setLimit(20);}} placeholder="e.g. 2026-12-06, running, Watch"/></label>
      <div className="session-choices">{extras.slice(0,limit).map(w=><RecordingChoice key={w.id} workout={w} session={session} selected={selectedId===w.id} onSelect={()=>select(w)}/>)}</div>
      {!extras.length&&<p>No other matching recordings.</p>}{extras.length>limit&&<button className="button secondary" type="button" onClick={()=>setLimit(n=>n+20)}>Show more recordings</button>}</div>}
    {selected&&<div className="session-link-confirm"><h3>Confirm link</h3>
      <p><strong>Planned:</strong> {planned(session)}<br/><strong>Recorded:</strong> {actual(selected)}</p>
      {selected.date!==session.date&&<p className="info-strip">The recording date differs from the planned date. Linking it will not move the calendar booking.</p>}
      {session.progression==="skills"&&<p className="info-strip">A recording does not advance your swimming lesson. Confirm lesson progress separately.</p>}
      {!compatibleVolume(session,selected)&&selected.sport===session.sport&&<p className="tiny muted">The target and recorded volume are different or not fully known. Review whether you completed the full workout.</p>}
      <fieldset><legend>How did you complete this workout?</legend><div className="session-outcomes">
        {(["full","partial","substitution"] as const).filter(o=>selected.sport===session.sport||o==="substitution").map(o=><label key={o}><input type="radio" name="link-outcome" checked={outcome===o} onChange={()=>setOutcome(o)}/>{outcomeLabels[o]}</label>)}
      </div></fieldset>
      <button className="button primary" type="submit" disabled={busy||!outcome}>{current?.origin==="automatic"&&current.workoutId===selected.id?"Confirm link":current?"Save link":"Link workout"}</button>
      <p className="tiny muted">A full same-sport link counts as completed. Partial and replacement links remain distinct. This does not change the original workout prescription or independently saved calendar status.</p>
    </div>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {!current&&<button type="button" className="text-button" disabled={busy} onClick={onLog}>No recording? Log workout manually</button>}
  </form>;
}
export function WorkoutPlanPicker({state,schedule,workout,today,onChoose,onRemove,busy=false}:{state:AppState;schedule:ScheduledSession[];workout:Workout;today:string;onChoose:(s:ScheduledSession)=>void;onRemove:(m:SessionMatch)=>void;busy?:boolean}){
  const current=state.insights?.matches.find(m=>m.workoutId===workout.id);
  const linked=current?schedule.find(s=>s.id===current.sessionId):undefined;
  const choices=useMemo(()=>workoutPlanCandidates(state,schedule,workout,today),[state,schedule,workout,today]);
  const sameDay=choices.filter(s=>s.date===workout.date&&s.sport===workout.sport);
  const [more,setMore]=useState(false),[query,setQuery]=useState(""),[limit,setLimit]=useState(20),[error,setError]=useState("");
  const extras=choices.filter(s=>!(s.date===workout.date&&s.sport===workout.sport)).filter(s=>!query.trim()||[s.date,s.title,sportNames[s.sport]].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const choice=(s:ScheduledSession)=><button type="button" className="session-choice" key={s.id} onClick={()=>onChoose(s)} disabled={busy}><SportIcon sport={s.sport}/><span><strong>{s.title}</strong><small>{pretty(s.date)} · {planned(s)}</small><small>{s.sport===workout.sport?compatibleVolume(s,workout)?"Compatible volume":"Review volume":"Different sport · substitution"}</small></span><span aria-hidden="true">›</span></button>;
  return <div className="form session-action-panel"><div className="session-action-target"><SportIcon sport={workout.sport}/><div><strong>{workout.benchmark||sportNames[workout.sport]+" activity"}</strong><p>{pretty(workout.date)} · {actual(workout)}</p></div></div>
    {current?<>{linked?<div className="info-strip"><p>Already linked to {linked.title}.</p>{choice(linked)}</div>:<div className="info-strip"><p>This recording is linked to a session no longer on the calendar. Remove that link before choosing another.</p><button type="button" className="button secondary danger" disabled={busy} onClick={()=>{if(window.confirm("Remove the old plan link? Your recording is kept."))try{onRemove(current);}catch(e){setError(message(e));}}}>Remove old link</button></div>}</>:<>
      <h3>Planned workouts on this day</h3>
      {sameDay.length>1&&<p className="info-strip">Multiple planned workouts match this sport and day. Choose which one you performed.</p>}
      {sameDay.length?<div className="session-choices">{sameDay.map(choice)}</div>:<p>No available same-day, same-sport session.</p>}
      <button type="button" className="button secondary" aria-expanded={more} onClick={()=>setMore(x=>!x)}>{more?"Hide other planned workouts":"Choose another date or sport"}</button>
      {more&&<><label>Find planned workout<input value={query} onChange={e=>{setQuery(e.target.value);setLimit(20);}} placeholder="Date or workout title"/></label><div className="session-choices">{extras.slice(0,limit).map(choice)}</div>{!extras.length&&<p>No available sessions.</p>}{extras.length>limit&&<button type="button" className="button secondary" onClick={()=>setLimit(n=>n+20)}>Show more</button>}</>}
    </>}{error&&<p className="alert error" role="alert">{error}</p>}
  </div>;
}
export function QuickMovePanel({state,schedule,session,today,onMove,busy=false}:{state:AppState;schedule:ScheduledSession[];session:ScheduledSession;today:string;onMove:(preview:QuickMovePreview)=>void;busy?:boolean}){
  const [target,setTarget]=useState(()=>session.date<today?today:dateString(civilDay(session.date)!+86400000));
  const [error,setError]=useState("");
  const preview=useMemo(()=>{try{return {value:quickMovePreview(state,schedule,session.id,target,today)};}catch(e){return {error:message(e)};}},[state,schedule,session.id,target,today]);
  const options=quickMoveDates(session,today);
  return <form className="form session-action-panel" onSubmit={e=>{e.preventDefault();if(!preview.value||busy)return;try{onMove(preview.value);setError("");}catch(err){setError(message(err));}}}>
    <div className="session-action-target"><SportIcon sport={session.sport}/><div><strong>{session.title}</strong><p>Currently {pretty(session.date)} · {planned(session)}</p></div></div>
    <h3>Move to</h3><div className="quick-move-days" role="group" aria-label="Quick reschedule dates">{options.map(date=>{
      const count=schedule.filter(s=>s.id!==session.id&&s.date===date&&s.status!=="skipped"&&!s.beforeContinuation).length+(state.athlete?.strength??[]).filter(b=>b.date===date&&b.status!=="skipped").length;
      return <button type="button" key={date} data-draft-change aria-pressed={target===date} className={target===date?"selected":""} onClick={()=>{setTarget(date);setError("");}}><strong>{date===today?"Today":date===dateString(civilDay(today)!+86400000)?"Tomorrow":pretty(date)}</strong><small>{date.slice(5)} · {count?count+" scheduled":"Open"}</small></button>;
    })}</div>
    <label>Or pick any date<input type="date" value={target} min={today} required onChange={e=>{setTarget(e.target.value);setError("");}}/></label>
    {preview.value&&<div className="session-link-confirm"><h3>{pretty(target)}</h3>
      {preview.value.destination.length?<><p>Already on this day:</p><div className="session-destination">{preview.value.destination.map(d=><div key={d.kind+":"+d.id}><strong>{d.title}</strong><small>{d.kind} · {d.status.replace(/-/g," ")}</small></div>)}</div></>:<p>No other scheduled or included recorded training on this date.</p>}
      {preview.value.warnings.length>0&&<div className="info-strip"><strong>Review before moving</strong><ul>{preview.value.warnings.map(w=><li key={w}>{w}</li>)}</ul></div>}
      <p className="tiny muted">Only this workout moves. Its distance, source instructions, saved time block, fueling plan and other sessions stay unchanged. Existing external calendar events are not edited.</p>
    </div>}
    {(error||preview.error)&&<p className="alert error" role="alert">{error||preview.error}</p>}
    <button className="button primary" type="submit" disabled={!preview.value||busy}>{preview.value?.warnings.length?"Confirm move to ":"Move workout to "}{civilDay(target)===null?"selected date":pretty(target)}</button>
  </form>;
}
