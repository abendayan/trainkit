import {useState} from "react";
import type {CoachingRecommendation,RuleReviewInput} from "../../coaching/rules";
import {pendingCoachingRules} from "../../coaching/rules";
import {RULE_CATALOG,RULE_SOURCES} from "../../coaching/ruleCatalog";
import "./coaching-recommendations.css";

const labels={recorded:"Recorded",athlete:"Athlete report",plan:"Saved plan",derived:"Calculated",limitation:"Limit / uncertainty"} as const;
const actions={checkin:"Open check-in",recovery:"Review recovery",workout:"Open workout analysis",planning:"Review plan options",progress:"Review activities"} as const;
export default function CoachingRecommendationsPanel({recommendations,onReview,onAction}:{
  recommendations:CoachingRecommendation[];onReview:(r:CoachingRecommendation,input:RuleReviewInput)=>void;onAction:(r:CoachingRecommendation)=>void;
}){
  const [showReviewed,setShowReviewed]=useState(false),[editing,setEditing]=useState<string>(),[note,setNote]=useState(""),[message,setMessage]=useState("");
  const pending=pendingCoachingRules(recommendations);
  const visible=recommendations.filter(r=>!r.reviewed||showReviewed||r.ruleId==="symptoms");
  const review=(r:CoachingRecommendation,disposition:RuleReviewInput["disposition"])=>{
    try{
      onReview(r,{disposition,note});setEditing(undefined);setNote("");
      setMessage(disposition==="accepted"?"Review decision recorded. No plan changes were made.":"Recommendation declined. Unchanged evidence will not be presented as a new recommendation.");
    }catch(e){setMessage(e instanceof Error?e.message:"Could not record the decision.");}
  };
  return <section className="panel coaching-recommendations" aria-label="Coaching recommendations">
    <header><p className="eyebrow">DETERMINISTIC COACHING · RULE ENGINE V1</p><h2>Recommendations to review</h2>
      <p>Review the evidence for each suggestion. Accepting it records an intention to review or follow up; it does not change the training plan, approve an exercise session, or mark an action complete.</p></header>
    <p><strong>{pending.length}</strong> new or changed recommendations · {recommendations.length-pending.length} reviewed</p>
    {recommendations.some(r=>r.reviewed)&&<label className="checkbox-label"><input type="checkbox" checked={showReviewed} onChange={e=>setShowReviewed(e.target.checked)}/> Show previously reviewed recommendations</label>}
    {!visible.length&&<p className="muted">No new recommendations from the available evidence. This is not a fitness, readiness or medical clearance assessment. Missing records can limit suggestions.</p>}
    {visible.map(r=>{
      const id=r.key+":"+r.signature;
      return <article className="coaching-rule" key={id}>
        <header><div><p className="eyebrow">{r.topic} · {r.ruleId==="symptoms"?"Current report":r.priority<4?"Training review":"Evidence review"}</p><h3>{r.title}</h3></div>
          {r.reviewed&&<span className="journal-status">{r.reviewed==="accepted"?"Accepted for review":"Declined"}</span>}</header>
        <p>{r.recommendation}</p>
        {r.ruleId==="symptoms"&&r.reviewed&&<p className="tiny muted">Acknowledging a prompt does not resolve a current symptom report.</p>}
        <details open={r.ruleId==="symptoms"||undefined}><summary>Why this appeared</summary>
          <ul className="coaching-rule-evidence">{r.evidence.filter(e=>!e.label.startsWith("Research · ")&&e.label!=="Rule basis"&&e.label!=="Review boundary").map((e,i)=><li key={i}><small>{labels[e.source]} · {e.label}</small><p>{e.text}</p>{e.ref?.date&&<small>{e.ref.date}</small>}</li>)}</ul>
          <p className="tiny muted">{r.limitations}</p>
        </details>
        <details><summary>Rule, research and limitations</summary>
          <p>{RULE_CATALOG[r.ruleId].basis}</p>
          <p className="tiny muted">Rule {r.ruleId} v{r.version}. The supporting evidence does not establish that Trainkit's rule is clinically or physiologically validated.</p>
          {r.sources.map(id=>{const s=RULE_SOURCES[id];return <div key={id} className="coaching-rule-source"><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a><small>{s.strength}. {s.limit}</small></div>;})}
        </details>
        <div className="button-row"><button type="button" className="button secondary" onClick={()=>onAction(r)}>{actions[r.action]}</button>
          {r.sessionId&&r.action!=="planning"&&(r.ruleId==="recovery"||r.ruleId==="symptoms")&&<button type="button" className="button secondary" onClick={()=>onAction({...r,action:"planning"})}>Preview plan options</button>}
          {!r.reviewed&&editing!==id&&<button type="button" className="button secondary" onClick={()=>{setEditing(id);setNote("");setMessage("");}}>Record decision</button>}</div>
        {!r.reviewed&&editing===id&&<div className="form"><label>Reason or follow-up note (optional)<textarea rows={3} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
          {r.reviewOn&&<p className="tiny muted">Accepting for review adds a journal follow-up on {r.reviewOn}. You can change or close it in the journal.</p>}
          <div className="button-row"><button className="button primary" type="button" onClick={()=>review(r,"accepted")}>Accept for review</button><button className="button secondary" type="button" onClick={()=>review(r,"declined")}>Decline</button><button className="text-button" type="button" onClick={()=>{setEditing(undefined);setNote("");}}>Cancel</button></div>
        </div>}
      </article>;
    })}
    {message&&<p className="info-strip" role="status">{message}</p>}
    <p className="tiny muted">Generated from current local evidence. Not a prescription or automatic plan adjustment. Missing or uncertain evidence remains visible.</p>
  </section>;
}
