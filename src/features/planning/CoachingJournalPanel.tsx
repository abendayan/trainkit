import CoachingRecommendationsPanel from "./CoachingRecommendationsPanel";
import type {CoachingRecommendation,RuleReviewInput} from "../../coaching/rules";
import {useMemo,useState} from "react";
import type {AppState} from "../../types";
import {archiveObservation,closeJournalDecision,dueJournalReviews,journalDecisions,journalFor,journalTopics,recordManualDecision,recordManualObservation,removeManualDecision,removeObservation,reviewJournalDecision,setDecisionReviewDate} from "../../coaching/journal";
import type {CoachingDecision,DecisionReview,JournalEvidence,JournalTopic} from "../../coaching/journal";
import "./coaching-journal.css";
const labels={training:"Training",recovery:"Recovery",fueling:"Fueling",strength:"Strength",schedule:"Schedule",preference:"Preference",other:"Other"} as const;
const sources={recorded:"Recorded",athlete:"Athlete",plan:"Saved plan",derived:"Calculated",limitation:"Limitation"} as const;
const outcomes={helpful:"Helpful",mixed:"Mixed", "not-helpful":"Not helpful",unclear:"Unclear"} as const;
function Evidence({items,onReport,state}:{items:JournalEvidence[];onReport:(id:string)=>void;state:AppState}){
  if(!items.length)return <p className="tiny muted">No supporting snapshot attached.</p>;
  return <details className="journal-evidence"><summary>Evidence at the time ({items.length})</summary><ul>{items.map((e,i)=><li key={i}>
    <small>{sources[e.source]} · {e.label}{e.methodVersion?" · v"+e.methodVersion:""}</small><p>{e.text}</p>
    {e.ref?.date&&<small>{e.ref.date}</small>}
    {e.ref?.kind==="workout"&&state.workouts.some(w=>w.id===e.ref!.id)&&<button type="button" className="text-button" onClick={()=>onReport(e.ref!.id)}>Open current workout report</button>}
    {e.ref?.kind==="workout"&&!state.workouts.some(w=>w.id===e.ref!.id)&&<small>Original workout no longer available.</small>}
  </li>)}</ul></details>;
}
export default function CoachingJournalPanel({state,today,onChange,onReport,onPlanHistory,recommendations,onRuleReview,onRuleAction}:{state:AppState;today:string;onChange:(s:AppState)=>void;onReport:(id:string)=>void;onPlanHistory:()=>void;recommendations?:CoachingRecommendation[];onRuleReview?:(r:CoachingRecommendation,input:RuleReviewInput)=>void;onRuleAction?:(r:CoachingRecommendation)=>void}){
  const j=journalFor(state),all=useMemo(()=>journalDecisions(state),[state]),due=useMemo(()=>dueJournalReviews(state,today),[state,today]);
  const [view,setView]=useState<"decisions"|"observations">("decisions"),[filter,setFilter]=useState<"open"|"due"|"all">("open");
  const [includeArchived,setIncludeArchived]=useState(false),[count,setCount]=useState(20);
  const [form,setForm]=useState<"observation"|"decision"|"review"|"date"|null>(null);
  const [selected,setSelected]=useState<string>(),[topic,setTopic]=useState<JournalTopic>("training"),[date,setDate]=useState(today);
  const [title,setTitle]=useState(""),[note,setNote]=useState(""),[reviewOn,setReviewOn]=useState("");
  const [disposition,setDisposition]=useState<"accepted"|"declined">("accepted"),[outcome,setOutcome]=useState<DecisionReview["outcome"]>("unclear");
  const [linked,setLinked]=useState<string[]>([]),[message,setMessage]=useState("");
  const active=j.observations.filter(o=>!o.archivedAt);
  const selectedDecision=all.find(d=>d.id===selected);
  const reset=(next:typeof form,id?:string)=>{
    setForm(next);setSelected(id);setTopic("training");setDate(today);setTitle("");setNote("");setReviewOn(next==="date"?all.find(d=>d.id===id)?.reviewOn??"":"");setDisposition("accepted");setOutcome("unclear");setLinked([]);setMessage("");
  };
  const act=(fn:()=>AppState,success:string)=>{
    try{onChange(fn());setMessage(success);return true;}catch(e){setMessage(e instanceof Error?e.message:"Could not save the journal entry.");return false;}
  };
  const submit=()=>{
    const ok=act(()=>{
      if(form==="observation")return recordManualObservation(state,{date,topic,title,note});
      if(form==="decision")return recordManualDecision(state,{date,topic,title,rationale:note,disposition,observationIds:linked,...(reviewOn?{reviewOn}:{})});
      if(form==="review"&&selected)return reviewJournalDecision(state,selected,{outcome,note,observationIds:linked,...(reviewOn?{nextReviewOn:reviewOn}:{})});
      if(form==="date"&&selected)return setDecisionReviewDate(state,selected,reviewOn||undefined);
      throw new Error("Choose a journal action.");
    },form==="review"?"Review saved. No plan changes were made.":"Coaching journal saved.");
    if(ok){setForm(null);setSelected(undefined);setLinked([]);setView(form==="observation"?"observations":"decisions");if(form==="decision"&&disposition==="declined")setFilter("all");}
  };
  const decisionStatus=(d:CoachingDecision)=>d.disposition==="undone"?"Undone":d.disposition==="declined"?"Declined":d.closedAt?"Closed":"Accepted";
  const decisions=all.filter(d=>filter==="all"||filter==="due"&&due.some(x=>x.id===d.id)||filter==="open"&&d.disposition==="accepted"&&!d.closedAt);
  const observations=j.observations.filter(o=>includeArchived||!o.archivedAt);
  return <div className="coaching-journal">
    <section className="panel journal-intro">
      <p className="eyebrow">TRAINING DECISIONS · EVIDENCE · FOLLOW-UP</p>
      <h1>Coaching journal</h1>
      <p>Keep the reason for a training decision, the observations that supported it, and what happened afterward. Saved evidence is a dated snapshot; it is not a new plan instruction.</p>
      <div className="journal-counts"><div><strong>{due.length}</strong><small>Reviews due</small></div><div><strong>{all.filter(d=>d.disposition==="accepted"&&!d.closedAt).length}</strong><small>Open decisions</small></div><div><strong>{active.length}</strong><small>Saved observations</small></div></div>
      <div className="button-row"><button className="button primary" type="button" onClick={()=>reset("decision")}>Record a decision</button><button className="button secondary" type="button" onClick={()=>reset("observation")}>Add observation</button></div>
    </section>
    {recommendations&&onRuleReview&&onRuleAction&&<CoachingRecommendationsPanel recommendations={recommendations} onReview={onRuleReview} onAction={onRuleAction}/>}
    {form&&<section className="panel journal-form" aria-label="Journal editor">
      <h2>{form==="observation"?"New observation":form==="decision"?"New decision":form==="review"?"Review decision":"Schedule a review"}</h2>
      {selectedDecision&&(form==="review"||form==="date")&&<p>{selectedDecision.title}</p>}
      <form className="form" onSubmit={e=>{e.preventDefault();submit();}}>
        {(form==="observation"||form==="decision")&&<>
          <label>Date<input type="date" value={date} max={today} required onChange={e=>setDate(e.target.value)}/></label>
          <label>Topic<select value={topic} onChange={e=>setTopic(e.target.value as JournalTopic)}>{journalTopics.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select></label>
          <label>{form==="decision"?"Decision / action":"Observation title"}<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
        </>}
        {form==="decision"&&<label>Decision status<select value={disposition} onChange={e=>{setDisposition(e.target.value as typeof disposition);if(e.target.value==="declined")setReviewOn("");}}><option value="accepted">Accepted / agreed</option><option value="declined">Declined</option></select></label>}
        {form==="review"&&<label>Observed outcome<select value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}>{Object.entries(outcomes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
        {form!=="date"&&<label>{form==="observation"?"What did you notice?":form==="review"?"What happened?":"Why was this decision made?"}<textarea rows={4} maxLength={4000} value={note} onChange={e=>setNote(e.target.value)} required/></label>}
        {(form==="review"||form==="date"||form==="decision"&&disposition==="accepted")&&<label>{form==="review"?"Next review date (optional)":"Review date (optional)"}<input type="date" min={form==="review"?today:form==="date"?selectedDecision?.date:date} value={reviewOn} onChange={e=>setReviewOn(e.target.value)}/></label>}
        {(form==="decision"||form==="review")&&active.length>0&&<details><summary>Attach existing observations ({linked.length}/5)</summary>{active.slice(0,50).map(o=><label className="checkbox-label" key={o.id}><input type="checkbox" checked={linked.includes(o.id)} disabled={!linked.includes(o.id)&&linked.length>=5} onChange={e=>setLinked(old=>e.target.checked?[...old,o.id]:old.filter(x=>x!==o.id))}/>{o.date} · {o.title}</label>)}<p className="tiny muted">Evidence is copied as a dated snapshot. Later changes to the original observation do not rewrite this decision.</p></details>}
        <p className="tiny muted">This journal action does not alter scheduled workouts or prescribe training. Use Fit my week to review or undo plan changes.</p>
        <div className="button-row"><button className="button primary" type="submit">Save {form==="date"?"review date":form}</button><button className="button secondary" type="button" onClick={()=>reset(null)}>Cancel</button></div>
      </form>
    </section>}
    {message&&<p role="status" className="info-strip">{message}</p>}
    <div className="workspace-tabs" role="group" aria-label="Journal entries"><button type="button" aria-pressed={view==="decisions"} className={view==="decisions"?"button primary":"button secondary"} onClick={()=>{setView("decisions");setCount(20);}}>Decisions</button><button type="button" aria-pressed={view==="observations"} className={view==="observations"?"button primary":"button secondary"} onClick={()=>{setView("observations");setCount(20);}}>Observations</button></div>
    {view==="decisions"?<>
      <label>Show decisions<select value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);setCount(20);}}><option value="open">Open accepted decisions</option><option value="due">Reviews due</option><option value="all">All decisions</option></select></label>
      {!decisions.length&&<section className="panel"><p>No matching decisions. Accepted and declined plan adjustments are recorded automatically, and you can record your own decisions here.</p></section>}
      {decisions.slice(0,count).map(d=><article className="panel journal-entry" key={d.id}>
        <header><div><p className="eyebrow">{d.date} · {labels[d.topic]}</p><h3>{d.title}</h3></div><span className="journal-status">{decisionStatus(d)}</span></header>
        <p>{d.rationale}</p>
        <small>{d.origin==="athlete"?"Athlete decision":d.origin==="rule-review"?"Coaching rule · "+d.rule?.id+" v"+d.rule?.version:d.origin==="legacy-plan"?"Earlier plan history":"Accepted / declined plan proposal"}{d.reviewOn&&!d.closedAt&&d.disposition==="accepted"?" · Review "+d.reviewOn+(d.reviewOn<=today?" (due)":""):""}</small>
        {d.undo&&<p className="tiny muted">Undo: {d.undo.restored} changes restored, {d.undo.preserved} later changes preserved.</p>}
        <Evidence items={d.evidence} onReport={onReport} state={state}/>
        {!!d.reviews.length&&<details open><summary>Follow-up history ({d.reviews.length})</summary>{d.reviews.slice().reverse().map(r=><div className="journal-review" key={r.id}><strong>{r.date} · {outcomes[r.outcome]}</strong><p>{r.note}</p><Evidence items={r.evidence} onReport={onReport} state={state}/></div>)}</details>}
        <div className="button-row">
          {d.disposition==="accepted"&&!d.closedAt&&<><button type="button" className="button secondary" onClick={()=>reset("review",d.id)}>Record outcome</button><button type="button" className="text-button" onClick={()=>reset("date",d.id)}>Review date</button><button type="button" className="text-button" onClick={()=>{if(window.confirm("Close this journal follow-up? The plan itself will not change."))act(()=>closeJournalDecision(state,d.id),"Follow-up closed.");}}>Close follow-up</button></>}
          {d.adaptationId&&state.planning?.history.some(h=>h.id===d.adaptationId)&&<button type="button" className="text-button" onClick={onPlanHistory}>View plan decision / undo</button>}
          {(d.origin==="athlete"||d.origin==="rule-review")&&<button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Delete this journal decision and its reviews? Training plans will not change."))act(()=>removeManualDecision(state,d.id),"Decision removed.");}}>Delete decision</button>}
        </div>
      </article>)}
      {decisions.length>count&&<button className="button secondary" type="button" onClick={()=>setCount(n=>n+20)}>Show more decisions</button>}
    </>:<>
      <label className="checkbox-label"><input type="checkbox" checked={includeArchived} onChange={e=>{setIncludeArchived(e.target.checked);setCount(20);}}/> Include archived observations</label>
      {!observations.length&&<section className="panel"><p>No observations saved yet. Save a workout report snapshot, recovery context or a manual observation.</p></section>}
      {observations.slice(0,count).map(o=><article className="panel journal-entry" key={o.id}><header><div><p className="eyebrow">{o.date} · {labels[o.topic]}</p><h3>{o.title}</h3></div><span className="journal-status">{o.archivedAt?"Archived":o.origin==="athlete"?"Your note":"Saved snapshot"}</span></header><p>{o.note}</p>
        <Evidence items={o.evidence} onReport={onReport} state={state}/>
        <div className="button-row">{!o.archivedAt&&<button type="button" className="text-button" onClick={()=>act(()=>archiveObservation(state,o.id),"Observation archived.")}>Archive observation</button>}<button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Delete this observation? Any evidence already copied into a decision or review remains part of that historical snapshot."))act(()=>removeObservation(state,o.id),"Observation deleted.");}}>Delete observation</button></div>
      </article>)}
      {observations.length>count&&<button className="button secondary" type="button" onClick={()=>setCount(n=>n+20)}>Show more observations</button>}
    </>}
    <p className="tiny muted">The journal is stored in your training state and included in your state backups/transfer. It does not automatically sync through Apple Health or change your plan. An outcome is your reported experience, not proof that the decision caused the result.</p>
  </div>;
}
