import {useMemo} from "react";
import type {AppState,ScheduledSession} from "../types";
import {buildConcurrentContext,emphasisLabels,CONCURRENT_POLICY} from "../coaching/concurrentTraining";
import type {ConcurrentEndurance,ConcurrentStrength} from "../coaching/concurrentTraining";
import "./concurrent-training.css";

const minutes=(n:number|undefined)=>n===undefined?"Unknown":Math.round(n)+" min";
const sportLabel={run:"Run",bike:"Bike",swim:"Swim"} as const;
function Endurance({entry,onOpen}:{entry:ConcurrentEndurance;onOpen?:(e:ConcurrentEndurance)=>void}){
  return <div className="concurrent-item">
    {onOpen?<button type="button" className="text-button" onClick={()=>onOpen(entry)}>{sportLabel[entry.sport]} · {entry.title}</button>:<strong>{sportLabel[entry.sport]} · {entry.title}</strong>}
    <small>{entry.kind==="recorded"?"Recorded":"Planned"} · {minutes(entry.minutes)}{entry.distanceKm!==undefined?" · "+Number(entry.distanceKm.toFixed(2))+" km":""}</small>
    <small>{entry.demand==="demanding"?"Demanding intent":entry.demand==="easy"?"Easy intent":"Unknown demand"} · {entry.basis}</small>
  </div>;
}
function Strength({entry,onOpen}:{entry:ConcurrentStrength;onOpen?:(id:string)=>void}){
  return <div className="concurrent-item">
    {onOpen?<button type="button" className="text-button" onClick={()=>onOpen(entry.id)}>{entry.title}</button>:<strong>{entry.title}</strong>}
    <small>{entry.kind==="logged"?"Logged":entry.kind==="marked-done"?"Marked done (no set log)":"Planned"} · {entry.bookedMinutes} min booked{entry.actualMinutes!==undefined?" · "+minutes(entry.actualMinutes)+" actual":""}</small>
    <small>{emphasisLabels[entry.emphasis]}{entry.emphasisBasis==="reported"?" reported":entry.emphasisBasis==="prescribed"?" planned":""}{entry.rpe!==undefined?" · session RPE "+entry.rpe+"/10":""}{entry.kind==="logged"?" · "+entry.setEntries+" set entries":""}</small>
  </div>;
}
export default function ConcurrentTrainingPanel({state,schedule,today,onOpenStrength,onOpenEndurance}:{state:AppState;schedule:ScheduledSession[];today:string;onOpenStrength?:(id:string)=>void;onOpenEndurance?:(e:ConcurrentEndurance)=>void}){
  const context=useMemo(()=>buildConcurrentContext(state,schedule,today),[state,schedule,today]);
  const {recent,upcoming}=context;
  return <section className="panel concurrent-training" aria-label="Concurrent training review">
    <header><p className="eyebrow">ENDURANCE + STRENGTH</p><h2>Combined training</h2>
      <p>Review the last seven complete days and the next seven calendar days together. Recorded work, calendar bookings and unverified completion remain distinct.</p></header>
    <div className="concurrent-summary">
      <div><small>Endurance recorded</small><strong>{recent.enduranceSessions?minutes(recent.enduranceMinutes):"No records"}</strong><small>{recent.enduranceSessions} activities</small></div>
      <div><small>Strength recorded</small><strong>{recent.strengthLogged} logged</strong><small>{recent.strengthMarkedDone} marked done without set logs</small></div>
      <div><small>Strength actual duration</small><strong>{minutes(recent.strengthActualMinutes)}</strong><small>{recent.strengthDurationCount}/{recent.strengthLogged} logged durations</small></div>
      <div><small>Days with both recorded</small><strong>{recent.bothDays}</strong><small>Includes marked-done strength bookings</small></div>
    </div>
    <p className="tiny muted">Recent period: {recent.start}–{recent.end}. Strength: {recent.strengthSetEntries} recorded set entries, {minutes(recent.strengthBookedMinutes)} booked time for logged/marked-done sessions. Whole-session RPE load: {recent.strengthRpeLoad===undefined?"not recorded":Math.round(recent.strengthRpeLoad)+" AU"} ({recent.strengthRatedCount}/{recent.strengthLogged} sessions with both actual duration and RPE). Strength and endurance load are not summed into a readiness score.</p>
    <div className="context-table-scroll" role="region" aria-label="Recorded sport totals" tabIndex={0}><table>
      <thead><tr><th>Sport</th><th>Recorded duration</th><th>Distance coverage</th></tr></thead>
      <tbody>{recent.sports.map(s=><tr key={s.sport}><th scope="row">{sportLabel[s.sport]}</th><td>{s.sessions?minutes(s.minutes):"No records"}<small>{s.sessions} sessions</small></td><td>{s.distanceKm===undefined?"Unknown":Number(s.distanceKm.toFixed(2))+" km"}<small>{s.distanceCount}/{s.sessions} distances</small></td></tr>)}</tbody>
    </table></div>
    {recent.duplicateReviewDays>0&&<p className="info-strip">{recent.duplicateReviewDays} recent days contain possible duplicate recordings or too many records to check. Review the activity log before interpreting totals.</p>}
    <div className="concurrent-summary"><div><small>Endurance still planned</small><strong>{upcoming.plannedEndurance}</strong><small>{upcoming.unknownEnduranceDuration} without duration</small></div><div><small>Strength still planned</small><strong>{upcoming.plannedStrength}</strong><small>{upcoming.unresolvedPlans} endurance plan entries need completion review</small></div></div>
    <h3>Pairings to review</h3>
    {!context.reviews.length?<p>No flagged demanding pairings in the available upcoming schedule. This does not establish readiness or a sufficient recovery interval.</p>:<>
      <p>{context.reviewScanLimited?"At least ":""}{context.totalReviews} {context.totalReviews===1?"pairing":"pairings"} to review. Known source demand and reported strength focus are used; the same or adjacent calendar day is a review prompt only.</p>
      {context.reviews.slice(0,6).map(r=><article className="concurrent-review" key={r.id}><small>{r.firstDate} / {r.secondDate} · {r.kind==="strength-endurance"?"Strength + endurance":"Demanding endurance pairing"}</small><p>{r.text}</p>{r.kind==="strength-endurance"&&onOpenStrength&&<button className="text-button" type="button" onClick={()=>onOpenStrength(r.firstId)}>Open strength booking</button>}</article>)}
      {context.reviews.length>6&&<details><summary>Other reviewed pairings</summary>{context.reviews.slice(6).map(r=><p key={r.id}>{r.firstDate} / {r.secondDate}: {r.text}</p>)}{context.totalReviews>context.reviews.length&&<p>Display is limited to {context.reviews.length} pairings; review the daily calendar below.</p>}</details>}
    </>}
    <details className="concurrent-daily"><summary>Daily timeline · recorded and planned work</summary>
      {context.days.map(d=><article key={d.date} className="concurrent-day"><h4>{d.date}{d.date===today?" · Today":""}</h4>
        {!d.endurance.length&&!d.strength.length&&!d.unresolvedPlans.length?<p className="tiny muted">No included records or active bookings; not proof of rest.</p>:<>
          <div className="concurrent-day-columns"><div><strong>Endurance</strong>{d.endurance.length?d.endurance.map(e=><Endurance entry={e} key={e.kind+":"+e.id} onOpen={onOpenEndurance}/>):<p className="tiny muted">No included entries</p>}</div>
          <div><strong>Strength</strong>{d.strength.length?d.strength.map(s=><Strength entry={s} key={s.id} onOpen={onOpenStrength}/>):<p className="tiny muted">No included entries</p>}</div></div>
          {d.unresolvedPlans.map((p,i)=><p className="tiny muted" key={i}>Completion review: {p}</p>)}
          {d.duplicateReview&&<p className="tiny muted">Possible duplicate activity records.</p>}
        </>}
      </article>)}
    </details>
    <details><summary>Evidence and limitations</summary><p>Concurrent endurance and strength training can improve performance and strength. Some explosive-strength outcomes are reduced when both modes share a session. Trainkit flags relevant overlapping demands and key sessions but does not infer actual hours between sessions, acute fatigue, safe recovery intervals or a single interference score. Upper/lower/full-body focus is a broad athlete-authored label; swimming kicks, trunk work and individual exercise demands are not automatically classified. Unknown focus is not treated as low demand. Deliberate doubles or bricks remain valid source choices.</p>
      <p><a href="https://pubmed.ncbi.nlm.nih.gov/34757594/" target="_blank" rel="noreferrer">2022 concurrent-training meta-analysis</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/38627351/" target="_blank" rel="noreferrer">2024 strength training and running-performance review</a>.</p><p className="tiny muted">Review policy v{CONCURRENT_POLICY.version}. No automatic plan changes, load reductions, or new workouts.</p></details>
  </section>;
}
