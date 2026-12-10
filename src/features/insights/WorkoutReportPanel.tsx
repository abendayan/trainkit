import {useEffect,useMemo,useState} from "react";
import type {AppState,ScheduledSession} from "../../types";
import type {ReportFact,ReportRow,ReportTable,WorkoutReport} from "../../coaching/workoutReport";
import {buildWorkoutReport} from "../../coaching/workoutReport";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import "./workout-report.css";

const labels:Record<ReportFact["source"],string>={recorded:"Recorded",athlete:"Your feedback",plan:"Saved plan",derived:"Calculated",limitation:"Limit / uncertainty"};
function Facts({facts}:{facts:ReportFact[]}){
  if(!facts.length)return null;
  return <ul className="report-facts">{facts.map(f=><li key={f.id} className={f.tone==="review"?"report-review":undefined}><span className="report-evidence">{labels[f.source]}</span><span>{f.text}</span></li>)}</ul>;
}
function Rows({rows}:{rows:ReportRow[]}){
  if(!rows.length)return null;
  return <dl className="report-rows">{rows.map((r,i)=><div key={r.label+":"+i}><dt>{r.label}</dt><dd><strong>{r.value}</strong>{r.note&&<small>{r.note}</small>}</dd></div>)}</dl>;
}
function Table({table}:{table:ReportTable}){
  return <details className="report-table"><summary>{table.title} ({table.rows.length})</summary>
    <div className="report-table-scroll" tabIndex={0} role="region" aria-label={table.title}>
      <table><thead><tr>{table.columns.map((c,i)=><th key={i} scope="col">{c}</th>)}</tr></thead>
        <tbody>{table.rows.map((r,i)=><tr key={i}>{r.map((cell,j)=>j===0?<th scope="row" key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table>
    </div>
    {table.note&&<p className="tiny muted">{table.note}</p>}
  </details>;
}
export function WorkoutReportContent({report,onEdit}:{report:WorkoutReport;onEdit?:()=>void}){
  return <article className="workout-report" aria-label="Automatically generated workout report">
    <header className="report-head">
      <p className="eyebrow">POST-WORKOUT REVIEW · {report.date}</p>
      <h3>{report.title}</h3>
      <p className="report-headline">{report.headline}</p>
      <div className="report-metrics">{report.metrics.slice(0,3).map(r=><div key={r.label}><span>{r.label}</span><strong>{r.value}</strong>{r.note&&<small>{r.note}</small>}</div>)}</div>
      <Facts facts={report.summary}/>
    </header>
    {report.questions.length>0&&<section className="report-followup">
      <h4>What would improve this analysis?</h4>
      <ul>{report.questions.map(q=><li key={q.id}>{q.text}</li>)}</ul>
      {onEdit&&<button type="button" className="button secondary" onClick={onEdit}>Add feedback or review workout</button>}
    </section>}
    <details className="report-section"><summary>All recorded summary measurements</summary><Rows rows={report.metrics}/></details>
    {report.sections.map(s=><details className="report-section" key={s.id} open={s.id==="execution"||s.id==="quality"||s.id==="blocks"||undefined}>
      <summary>{s.title}</summary>
      <Facts facts={s.facts}/>
      {s.rows&&<Rows rows={s.rows}/>}
      {s.tables?.map((t,i)=><Table key={i} table={t}/>)}
    </details>)}
    <details className="report-section"><summary>Methods and evidence limits</summary>
      <p>Generated locally from the currently saved workout, plan, earlier recordings and your feedback. Raw recordings and plan status are not changed by opening this report.</p>
      <p>Evidence labels distinguish recorded facts, athlete observations, current source instructions and calculations. Short sensor support uses explicit sample intervals or a bounded left-hold estimate. Missing samples are never filled with a physiological prediction.</p>
      <p>Comparisons are descriptive. This report does not diagnose sensor faults, determine physiological thresholds, infer time in individualized zones without targets, prescribe recovery or conclude that training has improved fitness. The separate training adaptation engine is not part of this report.</p>
      <p className="tiny muted">{report.methods.map(m=>m.name+" v"+m.version).join(" · ")}</p>
    </details>
    {onEdit&&<button type="button" className="button secondary" onClick={onEdit}>Open workout details</button>}
  </article>;
}
type Input={state:AppState;schedule:ScheduledSession[];workoutId:string};
type Result={input:Input;epoch:number;attempt:number;basic:boolean;report?:WorkoutReport;error?:string};
type SuccessfulResult=Result&{report:WorkoutReport};
/** A previous report is a temporary display fallback, never current evidence. */
export function retainedWorkoutReport(input:Input,previous:SuccessfulResult|undefined,epoch:number){
  if(!previous||previous.epoch!==epoch||previous.input.workoutId!==input.workoutId)return undefined;
  const live=input.state.workouts.find(w=>w.id===input.workoutId);
  const priorWorkout=previous.input.state.workouts.find(w=>w.id===input.workoutId);
  if(!live||!priorWorkout||priorWorkout.track&&!live.track||
    live.nativeDetailsDisabled&&!priorWorkout.nativeDetailsDisabled||
    !!previous.input.state.insights?.excludedWorkoutIds.includes(input.workoutId)!==!!input.state.insights?.excludedWorkoutIds.includes(input.workoutId))return undefined;
  return previous;
}
export default function WorkoutReportPanel({state,schedule,workoutId,onEdit,onSaveObservation,onOpenJournal}:{state:AppState;schedule:ScheduledSession[];workoutId:string;onEdit?:()=>void;onSaveObservation?:(report:WorkoutReport)=>void;onOpenJournal?:()=>void}){
  const input=useMemo(()=>({state,schedule,workoutId}),[state,schedule,workoutId]);
  const epoch=getAccountScopeEpoch();
  const [result,setResult]=useState<Result>();
  const [lastGood,setLastGood]=useState<SuccessfulResult>();
  const [attempt,setAttempt]=useState(0);
  const [basic,setBasic]=useState(false);
  useEffect(()=>{
    let active=true;
    const current=()=>active&&getAccountScopeEpoch()===epoch;
    let worker:Worker|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const cleanup=()=>{worker?.terminate();if(timer!==undefined)clearTimeout(timer);};
    const complete=(report:WorkoutReport)=>{if(current()){const next={input,epoch,attempt,basic,report};setResult(next);setLastGood(next);}};
    const fail=(message:string)=>{cleanup();if(current())setResult({input,epoch,attempt,error:message,basic});};
    if(basic){
      // Explicit fallback for environments that cannot run workers. The costly
      // GPS history scan is withheld and disclosed inside the report.
      try { const report=buildWorkoutReport(input.state,input.schedule,input.workoutId,{scanRoutes:false});complete(report); }
      catch {fail("A basic report could not be generated from this activity.");}
    }else{
      try{
        worker=new Worker(new URL("./workoutReport.worker.ts",import.meta.url),{type:"module"});
        worker.onmessage=(event:MessageEvent<{report?:WorkoutReport;error?:string}>)=>{
          cleanup();if(!current())return;
          const r=event.data;
          if(r.report?.workoutId===input.workoutId)complete(r.report);
          else fail(r.error??"The report could not be generated.");
        };
        worker.onerror=()=>fail("The local report worker could not complete.");
        worker.onmessageerror=()=>fail("The local report response could not be read.");
        timer=setTimeout(()=>fail("The local report exceeded its processing time limit."),45000);
        worker.postMessage(input);
      }catch{fail("The local report worker is unavailable.");}
    }
    return()=>{active=false;cleanup();};
  },[input,attempt,basic,epoch]);
  const currentResult=result?.epoch===epoch&&result.input===input&&result.basic===basic&&result.attempt===attempt?result:undefined;
  // Background Health sync can change AppState repeatedly while a report is
  // being read. Keep the existing article mounted, including its expanded
  // sections and scroll position, until a new report is ready. Never reuse
  // one across accounts or workouts, or after removal/exclusion of its input.
  const previous=retainedWorkoutReport(input,lastGood,epoch);
  const shown=currentResult?.report?currentResult:previous;
  const fresh=!!currentResult?.report&&shown===currentResult;
  const report=shown?.report;
  const errorPanel=currentResult?.error?<section className="panel"><h3>{report?"Could not update workout report":"Workout report unavailable"}</h3><p role="alert">{currentResult.error}</p><div className="button-row">
    <button className="button secondary" type="button" onClick={()=>setAttempt(n=>n+1)}>Retry</button>
    {!basic&&<button className="button secondary" type="button" onClick={()=>setBasic(true)}>Open basic report without GPS history scan</button>}
    {onEdit&&<button className="text-button" type="button" onClick={onEdit}>Review workout data</button>}
  </div></section>:null;
  if(!report)return errorPanel??<section className="panel" role="status" aria-live="polite"><h3>Preparing workout report</h3><p>Analyzing your saved activity and earlier records locally.</p></section>;
  return <><WorkoutReportContent report={report} onEdit={onEdit}/>{report.status!=="excluded"&&onSaveObservation&&<section className="panel"><h3>Coaching journal</h3><p>Save a dated snapshot of this analysis to use as evidence in a training decision.</p><div className="button-row"><button type="button" className="button secondary" disabled={!fresh} onClick={()=>{if(fresh)onSaveObservation(report);}}>Save observation</button>{onOpenJournal&&<button type="button" className="text-button" onClick={onOpenJournal}>Open journal</button>}</div></section>}{shown?.basic&&<p className="tiny muted">Basic report: shared GPS route history was not scanned. <button className="text-button" type="button" disabled={!basic} onClick={()=>setBasic(false)}>Retry full report</button></p>}{!fresh&&<p role="status" className="tiny muted">{currentResult?.error?"Showing the previous analysis.":"Updating analysis with newly saved data…"}</p>}{errorPanel}</>;
}
