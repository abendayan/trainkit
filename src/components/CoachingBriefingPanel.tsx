import {useEffect,useMemo,useState} from "react";
import type {AppState,ScheduledSession} from "../types";
import type {CoachingRecommendation} from "../coaching/rules";
import type {ReportFact} from "../coaching/workoutReport";
import {buildCoachingBriefing,BRIEFING_POLICY} from "../coaching/briefing";
import type {BriefingDay,CoachingBriefing,WeeklyReview} from "../coaching/briefing";
import {getAccountScopeEpoch} from "../lib/accountScope";
import "./coaching-briefing.css";

const round=(n:number)=>Math.round(n*10)/10;
const sports={run:"Running",bike:"Cycling",swim:"Swimming"} as const;
const evidenceLabels={recorded:"Recorded",athlete:"Your feedback",plan:"Saved plan",derived:"Calculated",limitation:"Uncertainty"} as const;
type Actions={onSession:(id:string)=>void;onReport:(id:string)=>void;onStrength:(id:string)=>void;onFuel:(id:string)=>void};
function Day({day,actions,preview=false}:{day:BriefingDay;actions:Actions;preview?:boolean}){
  return <div className="briefing-day">
    {!day.endurance.length&&!day.strength.length&&!day.unresolvedPlans.length&&<p className="tiny muted">No {preview?"planned":"planned or recorded"} sessions in the available records. This does not establish rest.</p>}
    {day.endurance.map(e=>{
      const prep=day.preparations.find(p=>p.sessionId===e.id);
      return <div className="briefing-entry" key={e.kind+":"+e.id}><div><strong>{e.title}</strong><small>{sports[e.sport]} · {e.kind==="recorded"?"Recorded":"Planned"} · {e.minutes===undefined?"Duration unknown":round(e.minutes)+" min"}{e.distanceKm===undefined?"":" · "+round(e.distanceKm)+" km"}</small>
      <small>{e.basis}</small>{prep&&<small>{prep.status==="saved"?"Saved fueling preparation"+(prep.carbsGph===undefined?"":" · "+round(prep.carbsGph)+" g/h listed")+(prep.fluidMlph===undefined?"":" · "+round(prep.fluidMlph)+" ml/h listed"):prep.status==="needs-review"?"Fueling preparation needs review":"No structured fueling preparation"}</small>}</div>
      <div className="briefing-actions"><button className="text-button" type="button" onClick={()=>e.kind==="recorded"?actions.onReport(e.id):actions.onSession(e.id)}>{e.kind==="recorded"?"Analysis":"Session"}</button>{prep&&<button className="text-button" type="button" onClick={()=>actions.onFuel(e.id)}>Fueling</button>}</div></div>;
    })}
    {day.strength.map(s=><div className="briefing-entry" key={"strength:"+s.id}><div><strong>{s.title}</strong><small>Strength · {s.kind==="logged"?"Logged":s.kind==="marked-done"?"Marked done, no set log":"Planned"} · {s.bookedMinutes} min booked{s.actualMinutes===undefined?"":" · "+round(s.actualMinutes)+" min recorded"}</small></div><button className="text-button" type="button" onClick={()=>actions.onStrength(s.id)}>Strength</button></div>)}
    {day.unresolvedPlans.length>0&&<details><summary>Plan links to review ({day.unresolvedPlans.length})</summary><ul>{day.unresolvedPlans.map((s,i)=><li key={i}>{s}</li>)}</ul></details>}
    {day.duplicateReview&&<p className="tiny muted">Possible duplicate recordings: review the activity log before interpreting totals.</p>}
  </div>;
}
function WeekReview({review:w}:{review:WeeklyReview}){
  return <div className="briefing-week">
    <p className="tiny muted">{w.start} – {w.end}{w.partialDay?" · includes today, which may be incomplete":""}. Compared with {w.prior.start} – {w.prior.end} (same weekdays).</p>
    <div className="briefing-metrics"><div><strong>{round(w.recorded.minutes)} min</strong><small>Recorded endurance · prior {round(w.prior.minutes)} min</small></div><div><strong>{w.recorded.sessions}</strong><small>Activities · prior {w.prior.sessions}</small></div><div><strong>{w.recorded.ratedCount}/{w.recorded.sessions}</strong><small>RPE coverage</small></div></div>
    <div className="briefing-sports">{w.recorded.sports.map(s=><div key={s.sport}><strong>{sports[s.sport]}</strong><span>{s.sessions} activities · {round(s.minutes)} min{s.distanceKm===undefined?"":" · "+round(s.distanceKm)+" km known"}</span><small>Distance available for {s.distanceCount}/{s.sessions} activities</small></div>)}</div>
    <p><strong>Plan:</strong> {w.completion["linked-full"]} full links · {w.completion["manual-done"]} marked done · {w.completion.partial} partial · {w.completion.substitution} substitutions · {w.completion.skipped} skipped · {w.completion["needs-review"]+w.completion["skills-review"]} need review · {w.completion.planned} unconfirmed, including {w.pastUnconfirmed} past planned sessions.</p>
    <p><strong>Strength:</strong> {w.strength.logged} logged · {w.strength.markedDone} marked done without a log · {w.strength.setEntries} set entries. {w.strength.actualMinutes===undefined?"Actual duration unknown.":round(w.strength.actualMinutes)+" known actual minutes ("+w.strength.durationCount+"/"+w.strength.logged+" logs with duration)."}</p>
    {(w.recorded.duplicateReview||w.prior.duplicateReview)&&<p className="info-strip">Possible duplicate recordings may inflate these totals. Review activities in Progress.</p>}
    <p className="tiny muted">Recorded totals only. Current schedule and accepted links may differ from the original historical plan. Missing data do not establish rest or nonadherence.</p>
  </div>;
}
type Preview={id:string;title:string;headline:string;summary:ReportFact[];questions:{id:string;text:string}[]};
type WorkerMessage=({type:"report"}&Preview)|{type:"unavailable";id:string}|{type:"done"|"error"};
type Input={state:AppState;schedule:ScheduledSession[];today:string};
type Results={input:Input;reports:Preview[];unavailable:string[];done:boolean;error:boolean};
function RecentReviews({state,schedule,today,ids,total,onReport}:{state:AppState;schedule:ScheduledSession[];today:string;ids:string[];total:number;onReport:(id:string)=>void}){
  const input=useMemo(()=>({state,schedule,today}),[state,schedule,today]);
  const [result,setResult]=useState<Results>();
  const [attempt,setAttempt]=useState(0);
  const hasReports=ids.length>0;
  useEffect(()=>{
    if(!hasReports)return;
    const epoch=getAccountScopeEpoch();
    let active=true,worker:Worker|undefined,timer:ReturnType<typeof setTimeout>|undefined;
    const current=()=>active&&getAccountScopeEpoch()===epoch;
    const cleanup=()=>{worker?.terminate();if(timer!==undefined)clearTimeout(timer);};
    const fail=()=>{cleanup();if(current())setResult(old=>({...((old?.input===input)?old:{input,reports:[],unavailable:[]}),done:true,error:true}));};
    setResult({input,reports:[],unavailable:[],done:false,error:false});
    try{
      worker=new Worker(new URL("../coaching/briefing.worker.ts",import.meta.url),{type:"module"});
      worker.onmessage=(event:MessageEvent<WorkerMessage>)=>{
        if(!current())return;
        const message=event.data;
        if(message.type==="error"){fail();return;}
        if(message.type==="done"){cleanup();setResult(old=>old?.input===input?{...old,done:true}:old);return;}
        if(message.type==="report")setResult(old=>old?.input===input?{...old,reports:[...old.reports.filter(r=>r.id!==message.id),message]}:old);
        else if(message.type==="unavailable")setResult(old=>old?.input===input?{...old,unavailable:[...old.unavailable,message.id]}:old);
      };
      worker.onerror=fail;worker.onmessageerror=fail;
      timer=setTimeout(fail,45000);worker.postMessage(input);
    }catch{fail();}
    return()=>{active=false;cleanup();};
  },[input,hasReports,attempt]);
  const shown=result?.input===input?result:undefined;
  if(!hasReports)return <p className="tiny muted">No included activities in the last {BRIEFING_POLICY.reportDays} calendar days.</p>;
  return <div className="briefing-reports">
    <p className="tiny muted">Automatically prepared from up to {BRIEFING_POLICY.maxReports} recent included activities ({total} available in the last {BRIEFING_POLICY.reportDays} calendar days). Full route comparison is deferred until opening the report.</p>
    {(!shown||!shown.done)&&<p role="status">Preparing recent workout summaries locally…</p>}
    {shown?.error&&<div><p role="status">Automatic summaries could not finish. Full reports remain available.</p><button type="button" className="text-button" onClick={()=>{setResult(undefined);setAttempt(n=>n+1);}}>Retry summaries</button></div>}
    {ids.map(id=>{
      const r=shown?.reports.find(x=>x.id===id),w=state.workouts.find(x=>x.id===id);
      return <article className="briefing-report" key={id}><header><div><small>{w?.date}</small><h4>{r?.title??(w?sports[w.sport]+" activity":"Activity")}</h4></div><button type="button" className="text-button" onClick={()=>onReport(id)}>Full analysis</button></header>
      {r?<><p>{r.headline}</p><ul>{r.summary.map(f=><li key={f.id}><small>{evidenceLabels[f.source]}</small> {f.text}</li>)}</ul>{r.questions.length>0&&<p className="tiny muted">Follow-up: {r.questions[0].text}</p>}</>:shown?.unavailable.includes(id)?<p className="tiny muted">Summary unavailable; open the full report to retry.</p>:null}</article>;
    })}
  </div>;
}
export default function CoachingBriefingPanel({state,schedule,today,recommendations,actions,onJournal,onCheckin,onRecovery,onCalendar,onSave}:{state:AppState;schedule:ScheduledSession[];today:string;recommendations:CoachingRecommendation[];actions:Actions;onJournal:()=>void;onCheckin:()=>void;onRecovery:()=>void;onCalendar:()=>void;onSave:(briefing:CoachingBriefing,kind:"daily"|"weekly")=>void}){
  const b=useMemo(()=>buildCoachingBriefing(state,schedule,today,recommendations),[state,schedule,today,recommendations]);
  return <section className="panel coaching-briefing" aria-label="Automatic coaching briefing">
    <header><p className="eyebrow">YOUR COACH · {b.date}</p><h2>Today's coaching briefing</h2><p>Updated automatically as your local training data and feedback change. Recommendations require review; the schedule is not changed automatically.</p></header>
    <div className="briefing-section"><h3>Recovery & priorities</h3>
      {b.checkin?<p>Today's check-in: fatigue {b.checkin.fatigue}/5 · soreness {b.checkin.soreness}/5 · stress {b.checkin.stress}/5.</p>:<p>No check-in today. Current subjective recovery is unknown.</p>}
      {b.recommendations.length>0?<div className="briefing-priorities">{b.recommendations.map(r=><article key={r.key+":"+r.signature}><strong>{r.title}</strong><p>{r.recommendation}</p>{r.reviewed&&<small>Previously reviewed; current evidence still applies.</small>}</article>)}</div>:<p className="tiny muted">No new rule recommendations from the available data. This is not readiness clearance.</p>}
      {b.reviewItems.length>0&&<details><summary>Recovery evidence ({b.reviewItems.length})</summary><ul>{b.reviewItems.map(r=><li key={r.id}>{r.text}</li>)}</ul></details>}
      <div className="button-row"><button type="button" className="button secondary" onClick={onCheckin}>{b.checkin?"Review check-in":"Check in"}</button><button type="button" className="text-button" onClick={onRecovery}>Recovery context</button><button type="button" className="text-button" onClick={onJournal}>Coaching journal · {b.pendingCount} new · {b.dueCount} due</button></div>
    </div>
    <details className="briefing-section" open><summary>Today · training and preparation</summary><Day day={b.today} actions={actions}/></details>
    <details className="briefing-section"><summary>Tomorrow's preview · {b.tomorrow.date}</summary><p className="tiny muted">Uses today's evidence and the current calendar, not a prediction of tomorrow's recovery.</p><Day day={b.tomorrow} actions={actions} preview/></details>
    {(b.conflicts.length>0||b.conflictScanLimited)&&<details className="briefing-section"><summary>Combined training to review ({b.conflicts.length})</summary><ul>{b.conflicts.map(r=><li key={r.id}>{r.text}</li>)}</ul>{b.conflictScanLimited&&<p className="tiny muted">The review scan was bounded; additional conflicts may exist.</p>}<button className="text-button" type="button" onClick={onRecovery}>Open combined training review</button></details>}
    <details className="briefing-section" open={b.reportIds.length>0||undefined}><summary>Automatic post-workout reviews</summary><RecentReviews state={state} schedule={schedule} today={today} ids={b.reportIds} total={b.recentReportCount} onReport={actions.onReport}/></details>
    <details className="briefing-section" open={b.fridayDue||undefined}><summary>{b.fridayDue?"Friday weekly review · today":"Weekly review"}</summary><h4>Current week to date</h4><WeekReview review={b.week}/>
      <p><strong>Remaining through {b.weekEnd}:</strong> {b.remaining.endurance} planned endurance sessions · {b.remaining.strength} strength bookings · {b.remaining.unknownDuration} endurance durations unknown · {b.remaining.needsReview} plan links to review.</p>
      {!b.fridayDue&&<><h4>Latest Friday checkpoint</h4><WeekReview review={b.friday}/></>}
      <div className="button-row"><button type="button" className="button secondary" onClick={()=>onSave(b,"weekly")}>Save Friday review to journal</button><button type="button" className="text-button" onClick={onCalendar}>Review calendar</button></div>
    </details>
    <button type="button" className="button secondary" onClick={()=>onSave(b,"daily")}>Save daily briefing to journal</button>
    <p className="tiny muted">Runs on device when the app is open. No exact-time closed-app delivery, automatic workout edits, calendar writes or medical clearance. Saved journal snapshots are explicit; live reports refresh from current records.</p>
  </section>;
}
