import {useMemo} from "react";
import {Check,ChevronLeft,ChevronRight,Dumbbell,Flag,Link2,CalendarClock,ArrowRight} from "lucide-react";
import type {AppState,ScheduledSession,Workout,Sport} from "../types";
import {SportIcon,sportNames} from "./Primitives";
import {buildWeekOverview} from "../lib/weekOverview";
import type {WeekRow} from "../lib/weekOverview";
import {civilDay,dateString} from "../lib/planner";
import {getWeekStart} from "../lib/week";
import {completionLabel} from "../lib/sessionCompletion";
import {strengthBookingTitle,strengthBookingStatus} from "../coaching/strengthTraining";
import {metricKm} from "../lib/distanceUnits";
import "./week-calendar.css";
const DAY=86400000;
const add=(date:string,n:number)=>dateString(civilDay(date)!+n*DAY);
const fmt=(date:string,options:Intl.DateTimeFormatOptions)=>new Date(date+"T12:00:00").toLocaleDateString(undefined,options);
const dist=(km:number,sport:Sport|"triathlon")=>sport==="swim"?Math.round(km*1000)+" m":metricKm(km);
const duration=(n:number)=>n<60?Math.round(n)+" min":Math.floor(n/60)+"h"+(Math.round(n%60)?" "+Math.round(n%60)+"m":"");
const measures=(s:{distanceKm?:number;durationMin?:number;sport:Sport|"triathlon"})=>[s.distanceKm===undefined?"":dist(s.distanceKm,s.sport),s.durationMin===undefined?"":duration(s.durationMin)].filter(Boolean).join(" · ");
const conciseTitle=(s:ScheduledSession)=>{
  // Strip a duplicate total only from known simple source title grammar.
  // For quality blocks, doubles and custom titles keep the entire instruction.
  const m=/^(Recovery|General aerobic|Easy|Medium-long run|Long run|Goal marathon)\s+(\d+(?:\.\d+)?)\s*km$/i.exec(s.title);
  return m&&s.distanceKm!==undefined&&Math.abs(Number(m[2])-s.distanceKm)<=.1?m[1]:s.title;
};
type Actions={onSession:(s:ScheduledSession)=>void;onLink?:(s:ScheduledSession)=>void;onMove?:(s:ScheduledSession)=>void;onStrength?:(id:string)=>void;onReport?:(w:Workout)=>void;onLinkWorkout?:(w:Workout)=>void;onEvent?:(id:string)=>void};
function Row({row,actions,state}:{row:WeekRow;actions:Actions;state:AppState}){
  if(row.kind==="session"){
    const s=row.session,c=row.completion,done=c.kind==="linked-full"||c.kind==="manual-done",history=s.beforeContinuation&&c.kind==="planned";
    const label=history?"Unconfirmed history":c.kind==="planned"?"Planned":completionLabel(c);
    const target=measures(s);
    const time=state.planning?.sessionTimes[s.id];
    return <div className={"week-entry "+s.sport+" "+(done?"complete":c.kind==="skipped"?"skipped":"")}>
      <button type="button" className="week-entry-main" onClick={()=>actions.onSession(s)} aria-label={s.title+" · "+(target||"Target unspecified")+" · "+label}>
        <span className="week-entry-icon"><SportIcon sport={s.sport} size={18}/></span>
        <span className="week-entry-text"><strong>{conciseTitle(s)}</strong><small>{[time,target].filter(Boolean).join(" · ")||"Target not specified"}{s.modified?" · Adjusted":""}</small>
          <small className={"week-entry-status "+(done?"completed":"")}>{done&&<Check size={12}/>} {label}</small>
          {c.workout&&<small className="week-actual">Recorded {c.workout.date!==s.date?fmt(c.workout.date,{month:"short",day:"numeric"})+" · ":""}{measures(c.workout)}</small>}
        </span><ChevronRight size={15} className="week-entry-arrow"/>
      </button>
      {(actions.onLink||actions.onMove||actions.onReport&&c.workout)&&<div className="week-entry-actions">
        {actions.onReport&&c.workout&&<button type="button" onClick={()=>actions.onReport!(c.workout!)}>Analysis</button>}
        {actions.onLink&&(s.status!=="skipped"||c.match)&&<button type="button" onClick={()=>actions.onLink!(s)}><Link2 size={13}/>{c.match?"Manage link":"Link"}</button>}
        {actions.onMove&&s.status==="planned"&&!s.beforeContinuation&&!c.match&&<button type="button" onClick={()=>actions.onMove!(s)}><CalendarClock size={13}/>Move</button>}
      </div>}
    </div>;
  }
  if(row.kind==="strength"){
    const b=row.booking;return <button type="button" className={"week-entry week-entry-main strength "+(b.status==="skipped"?"skipped":"")} onClick={()=>actions.onStrength?.(b.id)} disabled={!actions.onStrength}>
      <span className="week-entry-icon"><Dumbbell size={18}/></span><span className="week-entry-text"><strong>{strengthBookingTitle(b)}</strong><small>{duration(b.durationMin)} booked{b.log?.durationMin===undefined?"":" · "+duration(b.log.durationMin)+" recorded"}</small><small className="week-entry-status">{strengthBookingStatus(b)}</small></span><ChevronRight size={15} className="week-entry-arrow"/>
    </button>;
  }
  if(row.kind==="event"){
    const e=row.event;return <button type="button" className="week-entry week-entry-main event" onClick={()=>actions.onEvent?.(e.id)} disabled={!actions.onEvent}>
      <span className="week-entry-icon"><Flag size={18}/></span><span className="week-entry-text"><strong>{e.name}</strong><small>Priority {e.priority} event{e.distanceKm===undefined?"":" · "+dist(e.distanceKm,e.sport)}</small></span><ChevronRight size={15} className="week-entry-arrow"/>
    </button>;
  }
  const w=row.workout;return <div className={"week-entry "+w.sport+" actual"}>
    <button className="week-entry-main" type="button" onClick={()=>actions.onReport?.(w)} disabled={!actions.onReport}><span className="week-entry-icon"><SportIcon sport={w.sport} size={18}/></span>
      <span className="week-entry-text"><strong>{w.benchmark||sportNames[w.sport]+" activity"}</strong><small>{measures(w)}</small><small className="week-entry-status">{row.linkedSession?"Recorded · linked to "+fmt(row.linkedSession.date,{month:"short",day:"numeric"}):"Recorded · unlinked"}</small></span><ChevronRight size={15} className="week-entry-arrow"/></button>
    {!row.linkedSession&&actions.onLinkWorkout&&<div className="week-entry-actions"><button type="button" onClick={()=>actions.onLinkWorkout!(w)}><Link2 size={13}/>Link to plan</button></div>}
  </div>;
}
export default function WeekCalendar({state,schedule,week,today,weekStartsOn=1,onWeekStartChange,onChange,focusDate,expanded=false,...actions}:{state:AppState;schedule:ScheduledSession[];week:string;today:string;weekStartsOn?:0|1;onWeekStartChange?:(v:0|1)=>void;onChange:(date:string)=>void;focusDate?:{date:string;nonce:number};expanded?:boolean}&Actions){
  const summary=useMemo(()=>buildWeekOverview(state,schedule,week,today),[state,schedule,week,today]);
  const end=add(week,6);
  const currentWeek=getWeekStart(today,weekStartsOn);
  const heading=fmt(week,{month:"short",day:"numeric"})+" – "+fmt(end,{month:"short",day:"numeric",year:"numeric"});
  return <section className={"week-overview"+(expanded?" expanded":"")} aria-label="Full weekly calendar">
    <header className="week-overview-header">
      <div className="week-overview-title"><div><p className="eyebrow">{week===currentWeek?"CURRENT WEEK":"TRAINING WEEK"}</p><h3>{heading}</h3></div><div className="week-nav">
        <button className="icon-button" type="button" aria-label="Previous week" disabled={civilDay(add(week,-7))===null} onClick={()=>onChange(add(week,-7))}><ChevronLeft size={20}/></button>
        <button className="button secondary" type="button" onClick={()=>onChange(currentWeek)}>This week</button>
        <button className="icon-button" type="button" aria-label="Next week" disabled={civilDay(add(week,13))===null} onClick={()=>onChange(add(week,7))}><ChevronRight size={20}/></button>
      </div></div>
      <div className="week-summary"><div className="week-progress"><strong>{summary.completedCount}/{summary.plannedCount}</strong><small>sessions completed</small></div>
        {(["run","bike","swim"] as const).filter(s=>summary.totals[s].sessions||summary.totals[s].actualCount).map(s=>{
          const t=summary.totals[s];return <div className={"week-summary-item "+s} key={s}><span><SportIcon sport={s} size={15}/>{sportNames[s]}</span><strong>{t.distanceCount?dist(t.knownKm,s):t.durationCount?duration(t.knownMinutes):"—"}</strong><small>{t.sessions} scheduled{t.distanceCount>0&&t.distanceCount<t.sessions?" · partial distance":""}</small>
            {t.actualCount>0&&<small>{t.actualDistanceCount?dist(t.actualKm,s):"Distance unknown"} recorded{t.actualDistanceCount<t.actualCount?" · partial":""}</small>}</div>;
        })}
        {summary.strengthCount>0&&<div className="week-summary-item strength"><span><Dumbbell size={15}/>Strength</span><strong>{summary.strengthCount} sessions</strong><small>{duration(summary.strengthMinutes)} booked</small></div>}
      </div>
      {onWeekStartChange&&<label className="week-start-control">Week starts <select aria-label="Week starts" value={weekStartsOn} onChange={e=>onWeekStartChange(e.target.value==="0"?0:1)}><option value="0">Sunday</option><option value="1">Monday</option></select></label>}
    </header>
    <div className="week-all-days">
      {summary.days.map(d=><article key={d.date} className={"week-day"+(d.date===today?" today":"")+(focusDate?.date===d.date?" moved":"")} aria-label={fmt(d.date,{weekday:"long",month:"long",day:"numeric"})} data-date={d.date}>
        <header className="week-date"><span>{fmt(d.date,{weekday:"short"})}</span><strong>{Number(d.date.slice(-2))}</strong>{d.date===today&&<small>Today</small>}</header>
        <div className="week-day-rows">{d.rows.length?d.rows.map(row=><Row key={row.kind+":"+(row.kind==="session"?row.session.id:row.kind==="strength"?row.booking.id:row.kind==="event"?row.event.id:row.workout.id)} row={row} actions={actions} state={state}/>):<span className="week-open-day">Open / rest</span>}</div>
      </article>)}
    </div>
    <footer className="week-overview-footer">Scheduled targets and recorded activity are separate. Totals include known distances only; partial links and skipped sessions are not counted as completed.</footer>
  </section>;
}
