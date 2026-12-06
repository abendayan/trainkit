import {useMemo,useState} from "react";
import type {AppState} from "../types";
import {buildRecoveryContext,LOAD_POLICY} from "../coaching/trainingContext";
import type {LoadWindow,PersonalObservation,ContextMetricKey,RecoveryContext} from "../coaching/trainingContext";
import "./training-context.css";
const title:Record<ContextMetricKey,string>={sleep:"Sleep duration",restingHeartRate:"Resting HR",hrv:"HRV SDNN",fatigue:"Fatigue",stress:"Stress",soreness:"Soreness",sleepQuality:"Sleep quality",mood:"Mood",motivation:"Motivation"};
const unit:Record<ContextMetricKey,string>={sleep:"h",restingHeartRate:"bpm",hrv:"ms",fatigue:"/5",stress:"/5",soreness:"/5",sleepQuality:"/5",mood:"/5",motivation:"/5"};
const fmt=(v:number|undefined,digits=1)=>v===undefined?"—":Number(v.toFixed(digits)).toString();
const minutes=(v:number)=>Math.floor(v/60)+"h "+Math.round(v%60)+"m";
const load=(w:LoadWindow)=>w.load===undefined?"Not rated":fmt(w.load,0)+" AU";
const coverage=(w:LoadWindow)=>w.sessions?w.ratedCount+"/"+w.sessions+" sessions · "+Math.round(100*w.ratedMinutes/w.minutes)+"% recorded time rated":"No recorded activities";
function Observations({items}:{items:PersonalObservation[]}){
  return <div className="context-table-scroll" tabIndex={0} role="region" aria-label="Personal recovery observations"><table>
    <thead><tr><th scope="col">Observation / source</th><th scope="col">Recent median</th><th scope="col">Prior median</th><th scope="col">Comparison</th></tr></thead>
    <tbody>{items.map(v=><tr key={v.key+":"+v.source}>
      <th scope="row">{title[v.key]}<small>{v.source}</small>{v.latest&&<small>Latest {v.latest.date}: {fmt(v.latest.value)} {unit[v.key]}</small>}</th>
      <td>{v.recentMedian===undefined?"—":fmt(v.recentMedian)+" "+unit[v.key]}<small>{v.recentDays}/3 days</small></td>
      <td>{v.baselineMedian===undefined?"—":fmt(v.baselineMedian)+" "+unit[v.key]}<small>{v.baselineDays}/28 days</small>{v.baselineQ1!==undefined&&v.baselineQ3!==undefined&&<small>Central range {fmt(v.baselineQ1)}–{fmt(v.baselineQ3)}</small>}</td>
      <td>{v.status==="comparable"&&v.difference!==undefined?<strong>{v.difference>0?"+":""}{fmt(v.difference)} {unit[v.key]}</strong>:v.status==="stale"?"Stale":"Insufficient"}<small>{v.reason}</small></td>
    </tr>)}</tbody>
  </table></div>;
}
export default function RecoveryContextPanel({state,today,onViewProgress,onCheckIn,onSaveObservation}:{state:AppState;today:string;onViewProgress:()=>void;onCheckIn:()=>void;onSaveObservation?:(context:RecoveryContext)=>void}){
  const [source,setSource]=useState("all");
  const report=useMemo(()=>buildRecoveryContext(state,today,source),[state,today,source]);
  const {recent,previous,baseline,today:current,days,baselineWeeks}=report.load;
  const max=Math.max(1,...days.map(d=>d.minutes));
  const observations=report.metrics.filter(x=>x.latest!==undefined);
  return <div className="training-context">
    <section className="panel context-section">
      <p className="eyebrow">RECORDED WORK · NOT A READINESS SCORE</p>
      <h2>Training load & recovery context</h2>
      <p>Compare completed calendar days with earlier recorded work. Today is shown separately so an unfinished day does not distort the comparison.</p>
      <label>Activity source <select value={source} onChange={e=>setSource(e.target.value)}><option value="all">All included sources</option>{report.load.sources.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      <div className="context-grid">
        <div><span>Previous 7 complete days</span><strong>{recent.sessions?minutes(recent.minutes):"No records"}</strong><small>{recent.sessions} activities · {recent.recordedDays}/7 recorded days</small></div>
        <div><span>7 days before that</span><strong>{previous.sessions?minutes(previous.minutes):"No records"}</strong><small>{previous.sessions} activities · {previous.recordedDays}/7 recorded days</small></div>
        <div><span>Earlier weekly median (4 weeks)</span><strong>{report.load.earlierWeeklyMedianMinutes===undefined?"Insufficient":minutes(report.load.earlierWeeklyMedianMinutes)}</strong><small>{baselineWeeks.filter(w=>w.sessions>0&&!w.duplicateReview).length}/4 weeks with records and no flagged duplicates</small></div>
        <div><span>Today so far</span><strong>{current.sessions?minutes(current.minutes):"No records"}</strong><small>{current.sessions} recorded activities</small></div>
      </div>
      <figure className="context-load-chart">
        <figcaption>Recorded activity minutes · last 35 days and today</figcaption>
        <svg viewBox="0 0 340 112" role="img" aria-label="Daily recorded training time. Empty bars indicate no recording; not confirmed rest. Exact values in the daily table.">
          <line x1="10" x2="330" y1="88" y2="88" stroke="currentColor" opacity=".2"/>
          {days.map((d,i)=>{const x=12+i*8.85,h=d.minutes/max*68;return d.sessions?<rect key={d.date} x={x} y={88-Math.max(1,h)} width="6" height={Math.max(1,h)} rx="1.5" fill={d.hardIntent?"#b87938":"#27805b"}><title>{d.date}: {fmt(d.minutes,0)} minutes, {d.sessions} activities</title></rect>:<circle key={d.date} cx={x+3} cy="85" r="1.4" fill="currentColor" opacity=".25"><title>{d.date}: no recorded activities</title></circle>;})}
          <text x="12" y="105" fontSize="9" fill="currentColor">{days[0].date.slice(5)}</text><text x="330" y="105" textAnchor="end" fontSize="9" fill="currentColor">Today</text>
        </svg>
        <p className="tiny muted">Amber indicates recorded hard intent, not measured time in a physiological zone. No record is not proof of rest.</p>
      </figure>
      <div className="context-table-scroll" tabIndex={0} role="region" aria-label="Sport-specific training load"><table>
        <thead><tr><th scope="col">Recorded work</th><th scope="col">Recent 7 days</th><th scope="col">Prior 7 days</th></tr></thead>
        <tbody>{recent.sports.map((s,i)=>{const p=previous.sports[i];const cell=(x:typeof s)=>x.sessions?minutes(x.minutes)+" · "+x.sessions+" activities":"No records";const dist=(x:typeof s)=>x.distanceKm===undefined?"Distance unknown":fmt(x.distanceKm)+" km · "+x.distanceCount+"/"+x.sessions+" recorded";return <tr key={s.sport}><th scope="row">{({run:"Running",bike:"Cycling",swim:"Swimming"})[s.sport]}</th><td>{cell(s)}<small>{dist(s)}</small></td><td>{cell(p)}<small>{dist(p)}</small></td></tr>;})}
          <tr><th scope="row">Session-RPE load</th><td>{load(recent)}<small>{coverage(recent)}</small></td><td>{load(previous)}<small>{coverage(previous)}</small></td></tr>
          <tr><th scope="row">Recorded hard intent</th><td>{recent.hardDays} days · {recent.intents.hard} sessions<small>{recent.intents.unspecified} unknown intent</small></td><td>{previous.hardDays} days · {previous.intents.hard} sessions<small>{previous.intents.unspecified} unknown intent</small></td></tr>
          <tr><th scope="row">Strength logged / marked done</th><td>{recent.strengthBlocks} blocks · {fmt(recent.strengthBookedMinutes,0)} booked min</td><td>{previous.strengthBlocks} blocks · {fmt(previous.strengthBookedMinutes,0)} booked min</td></tr>
        </tbody></table></div>
      <p className="tiny muted">{report.load.loadChange===undefined?report.load.loadChangeReason:(report.load.loadChange>0?"+":"")+fmt(report.load.loadChange,0)+" AU versus prior 7 days. "+report.load.loadChangeReason} Strength time blocks are separate from measured activity and do not enter session-RPE load.</p>
      {(recent.duplicateReview||previous.duplicateReview)&&<p className="info-strip">Possible duplicates: {recent.duplicatePairs} recent, {previous.duplicatePairs} prior pairs. Review them in Progress; no records were silently removed.</p>}
      <button type="button" className="button secondary" onClick={onViewProgress}>Review recorded activities</button>
      <details><summary>Daily recorded values</summary><div className="context-table-scroll"><table><thead><tr><th>Date</th><th>Minutes</th><th>RPE load</th><th>Strength booked</th></tr></thead><tbody>{days.slice().reverse().map(d=><tr key={d.date}><th scope="row">{d.date}</th><td>{d.sessions?fmt(d.minutes,0):"No record"}</td><td>{d.load===undefined?"—":fmt(d.load,0)+" AU"}<small>{d.ratedCount}/{d.sessions} rated</small></td><td>{d.strengthBlocks?fmt(d.strengthBookedMinutes,0)+" min":"—"}</td></tr>)}</tbody></table></div></details>
    </section>
    <section className="panel context-section">
      <h2>Personal recovery observations</h2>
      {onSaveObservation&&<button type="button" className="button secondary" onClick={()=>onSaveObservation(report)}>Save recovery observation</button>}
      <p>Recent three calendar days versus the preceding 28 days, using each measurement source separately. These comparisons describe changes, not a verdict on readiness.</p>
      {report.review.length?<div className="context-review"><h3>Items to review</h3><ul>{report.review.slice(0,8).map(r=><li key={r.id}><small>{r.kind==="reported"?"Your report":r.kind==="comparison"?"Personal comparison":"Coverage"}</small>{r.text}</li>)}</ul>{report.review.length>8&&<details><summary>{report.review.length-8} more items</summary><ul>{report.review.slice(8).map(r=><li key={r.id}>{r.text}</li>)}</ul></details>}</div>:<p>No additional review items from available observations. This does not establish readiness or recovery.</p>}
      {!report.checkin&&<button type="button" className="button secondary" onClick={onCheckIn}>Add today's check-in</button>}
      {observations.length>0&&<details open><summary>Device and reported measurements</summary><Observations items={observations}/></details>}
      <details><summary>Subjective check-in patterns</summary><Observations items={report.subjective}/><p className="tiny muted">Higher fatigue/stress/soreness means more reported difficulty; higher quality/mood/motivation means better reported experience. No combined score is calculated.</p></details>
      {report.contextNotes.length>0&&<details><summary>Recent athlete context notes</summary><ul>{report.contextNotes.map((x,i)=><li key={i}>{x.date} · {x.kind}: {x.notes}</li>)}</ul></details>}
      <details><summary>Methods and limitations</summary><p>Session-RPE load is duration × reported RPE, not estimated from heart rate. Baselines need two recent and seven earlier observed days; the central quartile range requires 14 earlier days. Latest readings older than yesterday are marked stale. No injury-risk ratio, readiness threshold or automatic plan change is produced.</p><p className="tiny muted">Monitoring policy v{LOAD_POLICY.version}. <a href="https://pubmed.ncbi.nlm.nih.gov/29163016/" target="_blank" rel="noreferrer">Session-RPE review</a> · <a href="https://doi.org/10.1136/BJSPORTS-2015-094758" target="_blank" rel="noreferrer">Subjective monitoring review</a> · <a href="https://doi.org/10.1136/BJSPORTS-2016-096572" target="_blank" rel="noreferrer">IOC load consensus</a>.</p></details>
    </section>
  </div>;
}
