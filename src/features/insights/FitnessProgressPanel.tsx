import {useEffect,useMemo,useState} from "react";
import type {AppState,ScheduledSession} from "../../types";
import {fitnessReferences,FITNESS_POLICY} from "../../coaching/fitnessProgress";
import type {FitnessOptions,FitnessResult,FitnessPoint,FitnessTrend} from "../../coaching/fitnessProgress";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import "./fitness-progress.css";

const clock=(seconds:number)=>{const n=Math.max(0,Math.round(seconds));return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");};
const pace=(n:number)=>clock(n)+"/km";
const pct=(n:number|undefined)=>n===undefined?"—":Math.round(n*100)+"%";
const statuses:Record<FitnessPoint["status"],string>={included:"Included", "context-limited":"Context differs","outside-band":"Outside HR band","insufficient-hr":"Insufficient HR support","ambiguous-route":"Ambiguous route"};
const signed=(n:number,digits=1)=>(n>0?"+":"")+n.toFixed(digits);
function TrendChart({points}:{points:FitnessPoint[]}){
  const data=points.filter(p=>p.status==="included");
  if(!data.length)return null;
  const times=data.map(p=>Date.parse(p.date+"T00:00:00Z")),values=data.map(p=>p.paceSecKm);
  const x0=Math.min(...times),x1=Math.max(...times),lo=Math.max(0,Math.floor((Math.min(...values)-10)/10)*10),hi=Math.ceil((Math.max(...values)+10)/10)*10;
  const x=(i:number)=>54+(x1===x0?.5:(times[i]-x0)/(x1-x0))*256;
  const y=(v:number)=>12+(v-lo)/Math.max(1,hi-lo)*122;
  return <figure className="fitness-chart"><figcaption>Included observations · faster pace is higher</figcaption>
    <svg viewBox="0 0 330 166" role="img" aria-label={"Observed pace of "+data.length+" qualifying workouts from "+data[0].date+" to "+data.at(-1)!.date+". The table includes exact values."}>
      {[lo,(lo+hi)/2,hi].map(v=><g key={v}><line x1="54" x2="310" y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".13"/><text x="47" y={y(v)+4} textAnchor="end" fill="currentColor" fontSize="10">{clock(v)}</text></g>)}
      {data.map((p,i)=><circle key={p.workoutId} cx={x(i)} cy={y(p.paceSecKm)} r="4" fill="#27805b"><title>{p.date}: {pace(p.paceSecKm)}, {p.meanHr?.toFixed(0)} bpm</title></circle>)}
      <text x="54" y="157" fill="currentColor" fontSize="10">{data[0].date.slice(5)}</text>
      {x1!==x0&&<text x="310" y="157" textAnchor="end" fill="currentColor" fontSize="10">{data.at(-1)!.date.slice(5)}</text>}
    </svg>
    <p className="tiny muted">Points are observations, not a fitted or extrapolated fitness curve.</p>
  </figure>;
}
function Trend({trend}:{trend:FitnessTrend}){
  return <section className="fitness-result-section">
    <h3>Pace at similar recorded HR</h3>
    {trend.status==="available"&&trend.deltaSecKm!==undefined?<div className="fitness-trend-head">
      <strong>{Math.round(Math.abs(trend.deltaSecKm))} sec/km {Math.abs(trend.deltaSecKm)<.5?"difference":trend.deltaSecKm<0?"faster":"slower"}</strong>
      <span>{signed(trend.deltaPct??0)}% change in median pace (descriptive)</span>
    </div>:<p className="info-strip">{trend.reason}</p>}
    {trend.earlier&&trend.recent&&<div className="fitness-two-column">{[["Earlier",trend.earlier],["Recent",trend.recent]].map(([title,p])=>{
      const v=p as NonNullable<FitnessTrend["earlier"]>;
      return <div key={String(title)}><span>{String(title)} · {v.days} independent days</span><strong>{pace(v.paceSecKm)}</strong><small>{v.meanHr.toFixed(1)} bpm median HR</small><small>{v.start}–{v.end}</small></div>;
    })}</div>}
    <p className="tiny muted">{trend.days} included days; {trend.unknownContextDays} have incomplete context. {trend.status==="available"?trend.reason:""} A descriptive pace change is not a verified change in aerobic fitness or running economy.</p>
  </section>;
}
function Results({result,onReport}:{result:FitnessResult;onReport:(id:string)=>void}){
  const included=result.points.filter(p=>p.status==="included").length;
  const d=result.durability;
  return <div className="fitness-results">
    <section className="fitness-result-section">
      <h3>Comparison basis</h3>
      <p><strong>{result.hrMin}–{result.hrMax} bpm</strong> · {result.rangeStart} to {result.rangeEnd}</p>
      {result.referenceSection?<p>Fixed {result.referenceSection.distanceM/1000} km reference section, {clock((result.referenceSection.startMs-result.referenceTrackStartMs!)/1000)}–{clock((result.referenceSection.endMs-result.referenceTrackStartMs!)/1000)} elapsed on {result.referenceDate}.</p>:result.routeLabel?<p>Same named route: {result.routeLabel}. Recorded whole-activity distance within 5% of the reference.</p>:null}
      {result.notice&&<p className="info-strip" role="status">{result.notice}</p>}
      <p className="tiny muted">{result.mode==="route"?"Raw section mode: ≥90% HR time support and ≥80% of supported HR time in the selected band. GPS-distance elapsed pace includes stops.":"Summary mode: recorded whole-workout average HR in the selected band, not time in the band. No raw and summary values are pooled."}</p>
      <p>{included} included of {result.points.length} measured candidates.</p>
    </section>
    <Trend trend={result.trend}/>
    <TrendChart points={result.points}/>
    {result.points.length>0&&<section className="fitness-result-section">
      <h3>Individual comparisons</h3>
      <div className="fitness-table-scroll" tabIndex={0} role="region" aria-label="Fitness observations">
        <table><thead><tr><th scope="col">Run</th><th scope="col">Pace</th><th scope="col">Mean HR</th><th scope="col">HR support</th><th scope="col">In band</th><th scope="col">Comparison context</th></tr></thead>
        <tbody>{result.points.map(p=><tr key={p.workoutId}>
          <th scope="row"><button type="button" className="text-button" onClick={()=>onReport(p.workoutId)}>{p.date}</button><small>{p.source}{p.workoutId===result.referenceId?" · reference":""}</small></th>
          <td>{pace(p.paceSecKm)}</td><td>{p.meanHr===undefined?"—":p.meanHr.toFixed(1)+" bpm"}</td><td>{pct(p.hrCoverage)}</td><td>{pct(p.inBandFraction)}</td>
          <td><strong>{statuses[p.status]}</strong>{p.alignmentM!==undefined&&<small>Mean GPS separation {p.alignmentM.toFixed(1)} m</small>}{p.notes.length>0&&<small>{p.notes.join("; ")}</small>}{p.unknownContext.length>0&&<small>Unknown: {p.unknownContext.join("; ")}</small>}</td>
        </tr>)}</tbody></table>
      </div>
      <p className="tiny muted">Tap a date to open that workout's report. Known context differences, insufficient HR support, out-of-band observations and flagged stops do not enter the trend.</p>
    </section>}
    <section className="fitness-result-section">
      <h3>Within-run aerobic durability · reference workout</h3>
      {d.status==="available"&&d.first&&d.second&&d.ratioChangePct!==undefined?<><div className="fitness-trend-head"><strong>{signed(d.ratioChangePct)}%</strong><span>Second-half change in supported speed/HR ratio</span></div>
        <div className="fitness-two-column">{([["First half",d.first],["Second half",d.second]] as const).map(([title,x])=><div key={title}><span>{title}</span><strong>{pace(x.paceSecKm)}</strong><small>{x.meanHr.toFixed(1)} bpm · {pct(x.support)} joint time support</small></div>)}</div>
      </>:<p className="muted">{d.reason}</p>}
      {d.status==="available"&&<p className="tiny muted">{d.reason} No universal decoupling cutoff or training-readiness judgment is used.</p>}
    </section>
    <details className="fitness-result-section"><summary>Coverage, exclusions and methods</summary>
      <p>{result.totalRuns} running records in range; {result.easyRuns} eligible by recorded intent/prescription; {result.scanned} scanned. {result.omittedByLimit>0?result.omittedByLimit+" records beyond the bounded scan.":""}</p>
      {Object.keys(result.reasons).length>0&&<ul>{Object.entries(result.reasons).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([reason,count])=><li key={reason}>{reason}: {count}</li>)}</ul>}
      <p>Trend uses equal-sized groups of daily medians, with at least six independent days spanning at least 14 days. The period median HR must agree within 2 bpm. These are engineering comparison criteria, not validated physiological thresholds. Nearby parallel GPS paths, weather, sensor changes, training intent and missing context can affect results.</p>
      <p className="tiny muted">Fitness comparison v{FITNESS_POLICY.version}. No race prediction or automatic zone determination.</p>
    </details>
  </div>;
}
type Job={state:AppState;schedule:ScheduledSession[];options:FitnessOptions};
type JobResult={job:Job;result?:FitnessResult;error?:string};
export default function FitnessProgressPanel({state,schedule,today,onReport}:{state:AppState;schedule:ScheduledSession[];today:string;onReport:(id:string)=>void}){
  const refs=useMemo(()=>fitnessReferences(state,schedule,today),[state,schedule,today]);
  const [referenceId,setReferenceId]=useState("");
  const reference=refs.find(r=>r.id===referenceId)??refs.find(r=>r.route)??refs[0];
  const [chosenMode,setMode]=useState<"route"|"summary"|null>(null);
  const mode=chosenMode??(reference?.route?"route":"summary");
  const [hrOverride,setHr]=useState<string|null>(null);
  const hr=hrOverride??(reference?.avgHeartRate===undefined?"":String(Math.round(reference.avgHeartRate)));
  const [tolerance,setTolerance]=useState("5"),[weeks,setWeeks]=useState<4|8|12>(12),[offset,setOffset]=useState("0"),[length,setLength]=useState("2");
  const [request,setRequest]=useState<FitnessOptions|null>(null),[result,setResult]=useState<JobResult>();
  const job=useMemo<Job|null>(()=>request?{state,schedule,options:request}:null,[request,state,schedule]);
  const invalidate=()=>{setRequest(null);setResult(undefined);};
  useEffect(()=>{
    if(!job)return;
    let active=true,worker:Worker|undefined,timer:ReturnType<typeof setTimeout>|undefined;
    const epoch=getAccountScopeEpoch(),current=()=>active&&epoch===getAccountScopeEpoch();
    const cleanup=()=>{worker?.terminate();if(timer!==undefined)clearTimeout(timer);};
    const fail=(error:string)=>{cleanup();if(current())setResult({job,error});};
    try{
      worker=new Worker(new URL("./fitnessProgress.worker.ts",import.meta.url),{type:"module"});
      worker.onmessage=(event:MessageEvent<{result?:FitnessResult;error?:string}>)=>{
        cleanup();if(!current())return;
        const data=event.data;
        if(data.result?.referenceId===job.options.referenceId)setResult({job,result:data.result});
        else setResult({job,error:data.error??"The comparison could not be generated."});
      };
      worker.onerror=()=>fail("The local fitness analysis worker could not complete.");
      worker.onmessageerror=()=>fail("The local fitness response could not be read.");
      timer=setTimeout(()=>fail("The fitness comparison reached its local processing time limit. Try a shorter history."),60000);
      worker.postMessage(job);
    }catch{fail("Local fitness analysis is unavailable in this browser.");}
    return()=>{active=false;cleanup();};
  },[job]);
  const valid=!!reference&&hr.trim()!==""&&Number.isInteger(Number(hr))&&Number(hr)-Number(tolerance)>=20&&Number(hr)+Number(tolerance)<=250&&
    (mode==="summary"||(offset.trim()!==""&&Number.isFinite(Number(offset))&&Number(offset)>=0&&Number(offset)<=100&&Math.abs(Math.round(Number(offset)*20)-Number(offset)*20)<1e-6));
  const shown=result?.job===job?result:undefined;
  return <div className="fitness-progress">
    <section className="panel fitness-setup">
      <p className="eyebrow">RUNNING FITNESS · LONGITUDINAL EVIDENCE</p>
      <h2>Fitness & aerobic efficiency</h2>
      <p>Compare pace at similar recorded heart rate over time, on the same route section when possible. This is separate from an individual workout report, and does not automatically determine your zones.</p>
      {!refs.length?<p className="info-strip">No eligible easy runs in the last 12 weeks. Record easy intent or accept a matching aerobic plan session, and import reliable HR data. Quality, excluded, modified and suspect-sensor activities are kept out.</p>:<form className="form" onSubmit={e=>{
        e.preventDefault();if(!valid||!reference)return;
        setResult(undefined);setRequest({referenceId:reference.id,asOf:today,weeks,mode,hrCenter:Number(hr),hrTolerance:Number(tolerance),offsetKm:mode==="route"?Number(offset):0,lengthKm:Number(length)});
      }}>
        <label>Reference easy run<select value={reference?.id??""} onChange={e=>{setReferenceId(e.target.value);setMode(null);setHr(null);invalidate();}}>
          {refs.map(r=><option key={r.id} value={r.id}>{r.date} · {r.distanceKm?.toFixed(2)??"Unknown"} km · {r.source}{r.route?" · GPS + HR":""}</option>)}
        </select></label>
        {reference&&<p className="tiny muted">{reference.reason}. {reference.avgHeartRate===undefined?"No recorded average HR.":reference.avgHeartRate.toFixed(0)+" bpm recorded average."}</p>}
        <label>Comparison mode<select value={mode} onChange={e=>{setMode(e.target.value as "route"|"summary");invalidate();}}><option value="route">Same GPS section (preferred)</option><option value="summary">Same named route · workout summaries</option></select></label>
        <div className="form-grid">
          <label>Comparison HR (bpm)<input type="number" min="22" max="248" step="1" value={hr} required onChange={e=>{setHr(e.target.value);invalidate();}}/></label>
          <label>HR tolerance<select value={tolerance} onChange={e=>{setTolerance(e.target.value);invalidate();}}>{[2,3,5,7,10].map(n=><option key={n} value={n}>±{n} bpm</option>)}</select></label>
        </div>
        <p className="tiny muted">Editable comparison band. The reference's recorded average is a starting value when available, not a prescribed Zone 2 boundary.</p>
        {mode==="route"?<><div className="form-grid">
          <label>Start within continuous GPS chain (km)<input type="number" min="0" max="100" step=".05" value={offset} onChange={e=>{setOffset(e.target.value);invalidate();}}/></label>
          <label>Section length<select value={length} onChange={e=>{setLength(e.target.value);invalidate();}}>{[1,2,3,5].map(n=><option key={n} value={n}>{n} km</option>)}</select></label>
        </div><p className="tiny muted">Uses the first continuous GPS chain containing the requested distance. It may start after an unusable opening segment; exact elapsed boundaries are shown.</p></>:<p className="tiny muted">Requires matching named-route labels in workout details, comparable recorded distance and a reliable recorded average HR.</p>}
        <label>History window<select value={weeks} onChange={e=>{setWeeks(Number(e.target.value) as 4|8|12);invalidate();}}>{[4,8,12].map(n=><option key={n} value={n}>{n} weeks</option>)}</select></label>
        <button className="button primary" type="submit" disabled={!valid||!!(job&&!shown)}>Compare aerobic progress</button>
      </form>}
    </section>
    {job&&!shown&&<section className="panel" role="status"><h3>Comparing earlier workouts</h3><p>Checking route alignment and measurement support locally.</p><button type="button" className="button secondary" onClick={invalidate}>Cancel comparison</button></section>}
    {shown?.error&&<section className="panel" role="alert"><p>{shown.error}</p><button className="button secondary" type="button" onClick={()=>{setResult(undefined);setRequest(x=>x?{...x}:null);}}>Retry comparison</button></section>}
    {shown?.result&&<Results result={shown.result} onReport={onReport}/>}
    <p className="tiny muted">Cycling power/FTP records and swimming benchmark comparisons remain in Progress → Overview. Running fitness comparison is the first longitudinal model; it does not set training paces or predict race times.</p>
  </div>;
}
