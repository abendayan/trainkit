import {useMemo,useState} from "react";
import type {AppState,ScheduledSession} from "../../types";
import {civilDay} from "../../lib/planner";
import {completionIndex} from "../../lib/sessionCompletion";
import {addCivilDays} from "./model";
import {previewAdaptiveOptions,decideAdaptiveOption,adaptiveSchedule} from "./adaptivePlanning";
import type {AdaptiveInput,AdaptiveIntent,AdaptiveOption,AdaptivePreview} from "./adaptivePlanning";
import "./adaptive-planning.css";

const modeLabel:Record<AdaptiveIntent,string>={move:"Move a workout around my schedule",recovery:"Review recovery / return after a break",missed:"Record a missed past workout",hold:"Hold a planned workout without replacement"};
export default function AdaptivePlanPanel({state,today,week,initialSessionId,initialIntent,onChange,onDecide,onOpenSession}:{
  state:AppState;today:string;week:string;initialSessionId?:string;initialIntent?:AdaptiveIntent;onChange:(s:AppState)=>void;
  onDecide?:(option:AdaptiveOption,decision:"accepted"|"declined",today:string)=>void;
  onOpenSession?:(s:ScheduledSession)=>void;
}){
  const [intent,setIntent]=useState<AdaptiveIntent>(initialIntent??"move");
  const [selected,setSelected]=useState(initialSessionId??"");
  const [booking,setBooking]=useState("");
  const [preview,setPreview]=useState<AdaptivePreview>();
  const [message,setMessage]=useState("");
  const [submitted,setSubmitted]=useState<{key:string;decision:"accepted"|"declined"}>();
  const schedule=useMemo(()=>adaptiveSchedule(state),[state.enrollments,state.overrides,state.personalPlans,state.planning]);
  const completion=useMemo(()=>completionIndex(state,schedule,today),[state,schedule,today]);
  const sessions=schedule.filter(s=>s.date>=week&&s.date<=addCivilDays(week,6)&&completion.get(s.id)?.kind==="planned"&&!s.beforeContinuation&&
    (intent==="missed"?s.date<today:s.date>=today));
  const session=sessions.find(s=>s.id===selected);
  const confirmed=submitted&&state.planning?.history.some(h=>h.adaptive?.key===submitted.key&&h.decision===submitted.decision);
  function reset(){setPreview(undefined);setMessage("");setSubmitted(undefined);}
  function generate(){
    try{
      const input:AdaptiveInput={sessionId:selected,intent,...(session?.durationMin===undefined&&booking.trim()?{bookingMinutes:Number(booking)}:{})};
      setPreview(previewAdaptiveOptions(state,input,today));setMessage("");setSubmitted(undefined);
    }catch(e){setPreview(undefined);setMessage(e instanceof Error?e.message:"Could not preview coaching options.");}
  }
  function decide(option:AdaptiveOption,decision:"accepted"|"declined"){
    try{
      // Revalidate the exact preview now; the App also revalidates against
      // any state updates queued by recording sync before applying a patch.
      if(onDecide)onDecide(option,decision,today);else onChange(decideAdaptiveOption(state,option,decision,today));
      setSubmitted({key:option.key,decision});setPreview(undefined);setMessage("");
    }catch(e){setPreview(undefined);setMessage(e instanceof Error?e.message:"The plan option could not be saved.");}
  }
  return <section className="panel planning-section adaptive-planning" aria-label="Coaching plan options">
    <p className="eyebrow">EVIDENCE-LINKED CALENDAR ADAPTATION</p>
    <h2>Coaching plan options</h2>
    <p>Choose the existing workout to review. Trainkit checks availability, source purpose, adjacent demanding work and protected sessions. Only dates, explicit booking estimates or skip status can change; the original prescription stays intact.</p>
    <div className="planning-fields">
      <label>What needs to change?
        <select value={intent} onChange={e=>{setIntent(e.target.value as AdaptiveIntent);setSelected("");reset();}}>
          {(Object.entries(modeLabel) as [AdaptiveIntent,string][]).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label>Session in selected week
        <select value={session?selected:""} onChange={e=>{setSelected(e.target.value);setBooking("");reset();}}>
          <option value="">Choose a planned workout</option>
          {sessions.map(s=><option key={s.id} value={s.id}>{s.date} · {s.title}</option>)}
        </select>
      </label>
      {session&&session.durationMin===undefined&&(intent==="move"||intent==="recovery")&&<label>Estimated booking time (minutes, optional)
        <input type="number" min="1" max="1440" step="1" value={booking} onChange={e=>{setBooking(e.target.value);reset();}}/>
        <small>Calendar time only; does not reduce the prescribed distance or quality work.</small>
      </label>}
      <button type="button" className="button primary" disabled={!session} onClick={generate}>Preview coaching options</button>
    </div>
    {session&&onOpenSession&&<button type="button" className="text-button" onClick={()=>onOpenSession(session)}>View original session</button>}
    {preview&&<div className="adaptive-preview" aria-live="polite">
      {preview.notes.map((n,i)=><p key={i}>{n}</p>)}
      {!preview.options.length&&<p className="muted">No calendar change is proposed. You can keep the original plan or review it manually.</p>}
      {preview.options.map(o=><article className="adaptive-option" key={o.key}>
        <h3>{o.kind==="skip"?"Hold / skip this session":o.kind==="swap"?"Swap with an easy session":"Move the original workout"}</h3>
        <p>{o.explanation}</p>
        <div className="table-scroll"><table><thead><tr><th>Workout</th><th>Before</th><th>After</th></tr></thead><tbody>{o.changes.map(c=><tr key={c.sessionId}>
          <td>{c.title}</td><td>{c.from}</td><td>{c.status==="skipped"?"Skipped":c.to}{c.bookingMinutes!==undefined?" · "+c.bookingMinutes+" min booking":""}</td>
        </tr>)}</tbody></table></div>
        <details><summary>Checks and decision evidence</summary><ul>{o.constraints.map((c,i)=><li key={i}>{c}</li>)}</ul>
          {(o.proposal.evidence??[]).filter(e=>e.label!=="Planning check").map((e,i)=><p key={i}><small>{e.source} · {e.label}</small><br/>{e.text}</p>)}
        </details>
        <div className="button-row"><button type="button" className="button primary" onClick={()=>decide(o,"accepted")}>Accept this change</button><button type="button" className="button secondary" onClick={()=>decide(o,"declined")}>Decline option</button></div>
      </article>)}
      {preview.blocked.length>0&&<details open={!preview.options.length||undefined}><summary>Why some options are unavailable</summary><ul>{preview.blocked.map((b,i)=><li key={i}>{b}</li>)}</ul></details>}
      <button type="button" className="text-button" onClick={()=>setPreview(undefined)}>Keep the current plan</button>
    </div>}
    {submitted&&<p role="status" className="info-strip">{confirmed?submitted.decision==="accepted"?"Change accepted and recorded in decision history.":"Option declined; the schedule is unchanged.":"The change has not been confirmed in decision history. If the inputs changed, generate a fresh preview."}</p>}
    {message&&<p role="alert">{message}</p>}
    <p className="tiny muted">No readiness score or recovery clearance. No automatic increases, compensatory workouts, or changes to goal dates and source intensity. Review near-race changes and a return from illness manually.</p>
  </section>;
}
