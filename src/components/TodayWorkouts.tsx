import type {ScheduledSession,Workout} from "../types";
import {sessionRunningTarget} from "../coaching/runningPerformance";
import type {RunningPerformance} from "../coaching/runningPerformance";
import {RunningTargetLine} from "../features/insights/RunningPerformancePanel";
import type {SessionCompletion} from "../lib/sessionCompletion";
import {completionLabel} from "../lib/sessionCompletion";
import {Check,ArrowRight} from "lucide-react";
import {SportIcon,sportNames} from "./Primitives";
import {formatPace} from "../lib/analytics";
import "./today-workouts.css";
const totals=(w:Workout)=>Math.round(w.durationMin)+" min"+(w.distanceKm===undefined?"":" · "+(w.sport==="swim"?Math.round(w.distanceKm*1000)+" m":w.distanceKm.toFixed(2)+" km")+" · "+formatPace(w.durationMin,w.distanceKm,w.sport));
export default function TodayWorkouts({today,sessions,unlinked,onSession,onReport,onLink,onMove,onLinkWorkout,runningPerformance}:{today:string;sessions:SessionCompletion[];unlinked:Workout[];runningPerformance?:RunningPerformance;onSession:(s:ScheduledSession)=>void;onReport:(w:Workout)=>void;onLink?:(s:ScheduledSession)=>void;onMove?:(s:ScheduledSession)=>void;onLinkWorkout?:(w:Workout)=>void}){
  return <section className="panel today-workouts" aria-label="Today's workouts">
    <header><div><p className="eyebrow">YOUR TRAINING TODAY</p><h2>Today's workouts</h2></div><span className="tiny muted">{sessions.filter(r=>r.kind==="linked-full"||r.kind==="manual-done").length} of {sessions.length} shown sessions completed</span></header>
    {!sessions.length&&!unlinked.length&&<p className="muted">No sessions or included recordings for today.</p>}
    {sessions.map(r=>{const target=r.kind==="planned"&&runningPerformance?sessionRunningTarget(r.session,runningPerformance):undefined;return <article key={r.session.id} className="today-workout-row">
      <div className="today-workout-main">
        <span className={"today-workout-icon "+r.session.sport}><SportIcon sport={r.session.sport}/></span>
        <div><h3>{r.session.title}</h3><p className={"today-workout-status "+(r.kind==="linked-full"||r.kind==="manual-done"?"is-completed":"")}>{(r.kind==="linked-full"||r.kind==="manual-done")&&<Check size={15} aria-hidden="true"/>}{completionLabel(r)}</p>
          {r.session.date!==today&&<p className="tiny muted">Scheduled {r.session.date}</p>}
          {r.workout?<p>{r.workout.date!==today?"Recorded "+r.workout.date+" · ":""}{totals(r.workout)}</p>:<p>{r.session.distanceKm!==undefined?(r.session.sport==="swim"?Math.round(r.session.distanceKm*1000)+" m":r.session.distanceKm.toFixed(1)+" km"):"Distance not specified"}{r.session.durationMin!==undefined?" · "+Math.round(r.session.durationMin)+" min":""}</p>}
          {target&&<RunningTargetLine target={target}/>}
          {r.detail&&(r.kind!=="linked-full"||r.match?.origin==="automatic")&&<p className="tiny muted">{r.detail}</p>}
        </div>
      </div>
      <div className="today-workout-actions">
        {r.workout&&<button className="button primary" type="button" onClick={()=>onReport(r.workout!)}>View analysis <ArrowRight size={15}/></button>}
        {onLink&&(r.session.status!=="skipped"||r.match)&&<button className={r.match?"button secondary":"button primary"} type="button" onClick={()=>onLink(r.session)}>{r.match?"Manage link":"Link workout"}</button>}
        {onMove&&r.kind==="planned"&&!r.session.beforeContinuation&&!r.match&&<button className="button secondary" type="button" onClick={()=>onMove(r.session)}>Reschedule</button>}
        <button className="button secondary" type="button" onClick={()=>onSession(r.session)}>{r.workout?"Plan details":"View workout"} <ArrowRight size={15}/></button>
      </div>
    </article>;})}
    {unlinked.map(w=><article key={w.id} className="today-workout-row">
      <div className="today-workout-main"><span className={"today-workout-icon "+w.sport}><SportIcon sport={w.sport}/></span><div><h3>{sportNames[w.sport]} activity</h3><p className="tiny muted">Recorded · not linked to a shown session</p><p>{totals(w)}</p></div></div>
      <div className="today-workout-actions">{onLinkWorkout&&<button className="button primary" type="button" onClick={()=>onLinkWorkout(w)}>Link to plan</button>}<button className="button secondary" type="button" onClick={()=>onReport(w)}>View analysis <ArrowRight size={15}/></button></div>
    </article>)}
    <p className="tiny muted">Recent one-to-one same-day matches can link automatically. Review automatic links or select recordings yourself. Full links count as completed; partial, replacement and lesson links remain separate.</p>
  </section>;
}
