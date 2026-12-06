import type {AppState} from "../types";
import type {Adaptation,Proposal} from "../features/planning/model";
import type {WorkoutReport,ReportFact} from "./workoutReport";
import type {RecoveryContext} from "./trainingContext";
import {civilDay,dateString} from "../lib/planner";

/** Durable, versioned coaching evidence. Observations are snapshots, not
 * rules, prescriptions or claims that old measurements are still current. */
export const journalTopics=["training","recovery","fueling","strength","schedule","preference","other"] as const;
export type JournalTopic=typeof journalTopics[number];
export const evidenceSources=["recorded","athlete","plan","derived","limitation"] as const;
export type JournalSource=typeof evidenceSources[number];
export const evidenceKinds=["workout","check-in","plan-session","adaptation","observation","recovery-window","strength-booking"] as const;
export interface EvidenceReference {kind:typeof evidenceKinds[number];id:string;date?:string}
export interface JournalEvidence {source:JournalSource;label:string;text:string;ref?:EvidenceReference;methodVersion?:number}
export interface CoachingObservation {
  id:string;date:string;createdAt:string;topic:JournalTopic;title:string;note:string;
  origin:"athlete"|"workout-report"|"recovery-context"|"coaching-briefing";sourceKey?:string;
  evidence:JournalEvidence[];archivedAt?:string;
}
export interface DecisionReview {
  id:string;date:string;createdAt:string;outcome:"helpful"|"mixed"|"not-helpful"|"unclear";note:string;
  evidence:JournalEvidence[];
}
export interface RuleDecisionReference {id:string;version:number;key:string;signature:string}
export interface CoachingDecision {
  id:string;date:string;createdAt:string;topic:JournalTopic;title:string;rationale:string;
  origin:"athlete"|"plan-proposal"|"legacy-plan"|"rule-review";disposition:"accepted"|"declined"|"undone";
  adaptationId?:string;rule?:RuleDecisionReference;observationIds:string[];evidence:JournalEvidence[];
  reviewOn?:string;reviews:DecisionReview[];
  undo?:{at:string;restored:number;preserved:number};
  closedAt?:string;
}
export interface CoachingJournal {version:1;observations:CoachingObservation[];decisions:CoachingDecision[]}
export const emptyJournal=():CoachingJournal=>({version:1,observations:[],decisions:[]});
export const journalFor=(state:AppState)=>state.coaching??emptyJournal();
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown,max:number,min=0):v is string=>typeof v==="string"&&v.length>=min&&v.length<=max;
const day=(v:unknown):v is string=>typeof v==="string"&&civilDay(v)!==null;
const iso=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const optional=(v:unknown,f:(x:unknown)=>boolean)=>v===undefined||f(v);
const one=(v:unknown,options:readonly string[])=>typeof v==="string"&&options.includes(v);
const int=(v:unknown,lo:number,hi:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
const list=(v:unknown,max:number,f:(x:unknown)=>boolean)=>Array.isArray(v)&&v.length<=max&&v.every(f);
const distinct=(v:unknown[])=>new Set(v).size===v.length;
const idList=(v:unknown,max:number)=>list(v,max,x=>str(x,500,1))&&distinct(v as unknown[]);
const localDay=(now:Date)=>now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
const clipped=(s:string,max=2000)=>s.slice(0,max);
const topic=(v:unknown)=>one(v,journalTopics);
function validEvidence(v:unknown):v is JournalEvidence{
  return obj(v)&&keys(v,["source","label","text","ref","methodVersion"])&&one(v.source,evidenceSources)&&str(v.label,200,1)&&str(v.text,2000,1)&&
    optional(v.methodVersion,x=>int(x,1,100000))&&optional(v.ref,x=>obj(x)&&keys(x,["kind","id","date"])&&one(x.kind,evidenceKinds)&&str(x.id,500,1)&&optional(x.date,day));
}
function validObservation(v:unknown):v is CoachingObservation{
  return obj(v)&&keys(v,["id","date","createdAt","topic","title","note","origin","sourceKey","evidence","archivedAt"])&&
    str(v.id,500,1)&&day(v.date)&&iso(v.createdAt)&&topic(v.topic)&&str(v.title,200,1)&&str(v.note,4000)&&
    one(v.origin,["athlete","workout-report","recovery-context","coaching-briefing"])&&optional(v.sourceKey,x=>str(x,500,1))&&list(v.evidence,60,validEvidence)&&optional(v.archivedAt,iso);
}
function validReview(v:unknown):v is DecisionReview{
  return obj(v)&&keys(v,["id","date","createdAt","outcome","note","evidence"])&&str(v.id,500,1)&&day(v.date)&&iso(v.createdAt)&&
    one(v.outcome,["helpful","mixed","not-helpful","unclear"])&&str(v.note,4000,1)&&list(v.evidence,60,validEvidence);
}
function validDecision(v:unknown):v is CoachingDecision{
  return obj(v)&&keys(v,["id","date","createdAt","topic","title","rationale","origin","disposition","adaptationId","rule","observationIds","evidence","reviewOn","reviews","undo","closedAt"])&&
    str(v.id,500,1)&&day(v.date)&&iso(v.createdAt)&&topic(v.topic)&&str(v.title,200,1)&&str(v.rationale,4000)&&
    one(v.origin,["athlete","plan-proposal","legacy-plan","rule-review"])&&one(v.disposition,["accepted","declined","undone"])&&
    (v.origin==="athlete"||v.origin==="rule-review"?v.adaptationId===undefined&&v.disposition!=="undone":str(v.adaptationId,500,1))&&
    (v.origin==="rule-review"?obj(v.rule)&&keys(v.rule,["id","version","key","signature"])&&str(v.rule.id,100,1)&&int(v.rule.version,1,100000)&&str(v.rule.key,500,1)&&typeof v.rule.signature==="string"&&/^[0-9a-f]{16}-\d+$/.test(v.rule.signature):v.rule===undefined)&&
    idList(v.observationIds,20)&&list(v.evidence,60,validEvidence)&&optional(v.reviewOn,x=>day(x)&&x>=(v.date as string))&&
    list(v.reviews,200,validReview)&&distinct((v.reviews as DecisionReview[]).map(x=>x.id))&&
    (v.reviews as DecisionReview[]).every(x=>x.date>=(v.date as string))&&
    optional(v.undo,x=>obj(x)&&keys(x,["at","restored","preserved"])&&iso(x.at)&&int(x.restored,0,100000)&&int(x.preserved,0,100000))&&
    optional(v.closedAt,iso);
}
export function validateCoachingJournal(v:unknown):v is CoachingJournal{
  return obj(v)&&keys(v,["version","observations","decisions"])&&v.version===1&&list(v.observations,10000,validObservation)&&list(v.decisions,10000,validDecision)&&
    distinct((v.observations as CoachingObservation[]).map(x=>x.id))&&distinct((v.decisions as CoachingDecision[]).map(x=>x.id))&&
    distinct((v.decisions as CoachingDecision[]).flatMap(x=>x.adaptationId?[x.adaptationId]:[]));
}
function save(state:AppState,journal:CoachingJournal):AppState{
  if(!validateCoachingJournal(journal))throw new Error("Coaching journal contains invalid or excessive records. Existing data is unchanged.");
  return {...state,coaching:journal};
}
function evidence(source:JournalSource,label:string,text:string,ref?:EvidenceReference,methodVersion?:number):JournalEvidence{
  return {source,label:clipped(label,200),text:clipped(text),...(ref?{ref}:{}),...(methodVersion?{methodVersion}:{})};
}
type ObservationDraft=Omit<CoachingObservation,"id"|"createdAt"|"archivedAt">;
function appendObservation(state:AppState,draft:ObservationDraft,now:Date):AppState{
  const j=journalFor(state);
  // Exact repeat of a saved report/context is idempotent. A changed snapshot
  // remains a distinct historical observation, not an overwrite.
  if(draft.sourceKey&&j.observations.some(o=>!o.archivedAt&&o.sourceKey===draft.sourceKey&&o.title===draft.title&&o.note===draft.note&&JSON.stringify(o.evidence)===JSON.stringify(draft.evidence)))return state;
  const record:CoachingObservation={...draft,id:crypto.randomUUID(),createdAt:now.toISOString()};
  return save(state,{...j,observations:[record,...j.observations]});
}
export function recordManualObservation(state:AppState,input:{date:string;topic:JournalTopic;title:string;note:string},now=new Date()){
  if(!input.title.trim()||!input.note.trim()||input.date>localDay(now))throw new Error("Enter an observation and a date no later than today.");
  return appendObservation(state,{...input,title:input.title.trim(),note:input.note.trim(),origin:"athlete",
    evidence:[evidence("athlete","Your observation",input.note.trim())]},now);
}
export function recordWorkoutObservation(state:AppState,report:WorkoutReport,now=new Date()){
  const w=state.workouts.find(x=>x.id===report.workoutId);
  if(!w||w.date!==report.date||state.insights?.excludedWorkoutIds.includes(w.id)||report.status==="excluded")return state;
  const ref:EvidenceReference={kind:"workout",id:w.id,date:w.date};
  const facts:ReportFact[]=[...report.summary,...report.sections.filter(s=>["execution","quality","blocks","terrain","feedback","fuel"].includes(s.id)).flatMap(s=>s.facts)];
  const seen=new Set<string>();
  const selected=facts.filter(f=>{const key=f.source+"|"+f.id+"|"+f.text;if(seen.has(key))return false;seen.add(key);return true;}).slice(0,32);
  return appendObservation(state,{date:w.date,topic:"training",title:clipped(report.title,200),note:clipped(report.headline,4000),origin:"workout-report",
    sourceKey:clipped("workout:"+w.id,500),
    evidence:[...report.metrics.slice(0,8).map(m=>evidence("recorded",m.label,m.value+(m.note?" · "+m.note:""),ref,report.version)),
      ...selected.map(f=>evidence(f.source,"Workout report · "+f.id,f.text,ref,report.version)),
      evidence("limitation","Snapshot","This is the report as saved at this time. Later imports, feedback or plan changes may change the current analysis.",ref,report.version)]},now);
}
export function recordRecoveryObservation(state:AppState,context:RecoveryContext,now=new Date()){
  const ref:EvidenceReference={kind:"recovery-window",id:"recovery:"+context.asOf,date:context.asOf};
  const r=context.load.recent;
  const values=[evidence("derived","Recorded training window",r.start+" to "+r.end+": "+r.sessions+" recorded activities, "+Math.round(r.minutes)+" minutes; "+r.ratedCount+"/"+r.sessions+" rated.",ref,context.version),
    evidence("limitation","Coverage",context.load.loadChangeReason,ref,context.version),
    ...context.review.slice(0,24).map(x=>evidence(x.kind==="reported"?"athlete":x.kind==="comparison"?"derived":"limitation",x.kind+" · "+x.id,x.text,ref,context.version))];
  if(context.checkin){const c=context.checkin;values.push(evidence("athlete","Dated check-in","Fatigue "+c.fatigue+"/5, stress "+c.stress+"/5, soreness "+c.soreness+"/5"+(c.notes?". "+c.notes:""),{kind:"check-in",id:c.date,date:c.date}));}
  for(const x of [...context.metrics,...context.subjective].filter(x=>x.status==="comparable").slice(0,18)){
    values.push(evidence("derived",x.key+" · "+x.source,"Recent median "+x.recentMedian+" ("+x.recentDays+" days); prior median "+x.baselineMedian+" ("+x.baselineDays+" days). "+x.reason,ref,context.version));
  }
  return appendObservation(state,{date:context.asOf,topic:"recovery",title:"Recovery and training context",note:"Saved descriptive context, not a readiness or training-adjustment decision.",origin:"recovery-context",sourceKey:"recovery:"+context.asOf+":"+context.load.source,evidence:values},now);
}
/** Save the exact shown evidence only on explicit athlete request. */
export function recordBriefingObservation(state:AppState,input:{date:string;kind:"daily"|"weekly";periodEnd:string;evidence:JournalEvidence[]},now=new Date()){
  if(input.date!==localDay(now)||!day(input.periodEnd)||input.periodEnd>input.date)throw new Error("The coaching day changed. Reopen the briefing before saving.");
  const title=input.kind==="daily"?"Daily coaching briefing":"Friday weekly coaching review";
  return appendObservation(state,{date:input.date,topic:"training",title,note:"Saved coaching snapshot, not approval of a workout or schedule change.",origin:"coaching-briefing",
    sourceKey:"briefing:"+input.kind+":"+input.periodEnd,evidence:input.evidence},now);
}
export function archiveObservation(state:AppState,id:string,now=new Date()){
  const j=journalFor(state);if(!j.observations.some(o=>o.id===id&&!o.archivedAt))return state;
  return save(state,{...j,observations:j.observations.map(o=>o.id===id?{...o,archivedAt:now.toISOString()}:o)});
}
export function removeObservation(state:AppState,id:string){
  const j=journalFor(state);return save(state,{...j,observations:j.observations.filter(o=>o.id!==id)});
}
function selectedEvidence(state:AppState,ids:string[]):JournalEvidence[]{
  const j=journalFor(state),result:JournalEvidence[]=[];
  for(const id of [...new Set(ids)].slice(0,5)){
    const o=j.observations.find(x=>x.id===id&&!x.archivedAt);
    if(!o)continue;
    const ref:EvidenceReference={kind:"observation",id:o.id,date:o.date};
    result.push(evidence(o.origin==="athlete"?"athlete":"derived",o.title,o.note||o.title,ref));
    result.push(...o.evidence.slice(0,8).map(e=>({...e})));
  }
  return result.slice(0,50);
}
export function recordManualDecision(state:AppState,input:{date:string;topic:JournalTopic;title:string;rationale:string;disposition:"accepted"|"declined";observationIds:string[];reviewOn?:string},now=new Date()){
  if(!input.title.trim()||!input.rationale.trim()||input.date>localDay(now))throw new Error("Enter the decision, reason and a date no later than today.");
  if(input.reviewOn&&(!day(input.reviewOn)||input.reviewOn<input.date||input.disposition!=="accepted"))throw new Error("Choose a review date on or after an accepted decision.");
  const j=journalFor(state),ids=[...new Set(input.observationIds)].slice(0,5);
  if(ids.some(id=>!j.observations.some(o=>o.id===id&&!o.archivedAt)))throw new Error("A selected observation is no longer active.");
  const record:CoachingDecision={id:crypto.randomUUID(),date:input.date,createdAt:now.toISOString(),topic:input.topic,title:input.title.trim(),rationale:input.rationale.trim(),
    disposition:input.disposition,origin:"athlete",observationIds:ids,evidence:selectedEvidence(state,ids),reviews:[],...(input.reviewOn?{reviewOn:input.reviewOn}:{})};
  return save(state,{...j,decisions:[record,...j.decisions]});
}
/** Persist an explicit acknowledgement of a deterministic recommendation.
 * The source evidence is copied, not a plan patch or training clearance. */
export function recordRuleDecision(state:AppState,input:{date:string;topic:JournalTopic;title:string;rationale:string;disposition:"accepted"|"declined";evidence:JournalEvidence[];rule:RuleDecisionReference;reviewOn?:string},now=new Date()){
  if(input.date!==localDay(now))throw new Error("The coaching day changed. Refresh the recommendation.");
  const record:CoachingDecision={...input,id:crypto.randomUUID(),createdAt:now.toISOString(),origin:"rule-review",observationIds:[],reviews:[]};
  return appendReviewedRule(state,record);
}
/** Preserve other concurrently saved journal entries while recording the
 * exact rendered evidence. New evidence can trigger a new recommendation. */
export function appendReviewedRule(state:AppState,record:CoachingDecision){
  if(!validDecision(record)||record.origin!=="rule-review"||!record.rule)throw new Error("Invalid rule review.");
  const j=journalFor(state),ref=record.rule;
  if(j.decisions.some(d=>d.rule?.id===ref.id&&d.rule.version===ref.version&&d.rule.key===ref.key&&d.rule.signature===ref.signature&&d.title===record.title&&JSON.stringify(d.evidence)===JSON.stringify(record.evidence)))return state;
  return save(state,{...j,decisions:[record,...j.decisions]});
}
function planSnapshot(record:Adaptation,notes:string[],origin:CoachingDecision["origin"],decisionDate:string,context:JournalEvidence[]=[]):CoachingDecision{
  const ref:EvidenceReference={kind:"adaptation",id:record.id,date:record.week};
  const entries:JournalEvidence[]=[evidence("plan","Original proposal",record.reason||"Plan adjustment",ref)];
  entries.push(...context.slice(0,30));
  entries.push(...notes.filter(Boolean).slice(0,12).map(n=>evidence("plan","Proposal context",n,ref)));
  for(const patch of record.patches.slice(0,30))entries.push(evidence("plan","Session change",(patch.title??patch.sessionId)+": "+JSON.stringify(patch.before??{})+" → "+JSON.stringify(patch.after),{kind:"plan-session",id:patch.sessionId,date:patch.date??record.week}));
  for(const patch of (record.alternativePatches??[]).slice(0,15))entries.push(evidence("plan","Source substitution",patch.title+": "+JSON.stringify(patch.before??{})+" → "+JSON.stringify(patch.after),{kind:"plan-session",id:patch.sessionId,date:patch.date}));
  if(record.patches.length>30||(record.alternativePatches?.length??0)>15)entries.push(evidence("limitation","Full changes","Additional changes are available in the original planning history.",ref));
  if(origin==="legacy-plan")entries.push(evidence("limitation","Earlier decision","The decision predates the journal. Only the saved plan history is available; no historical observations were reconstructed.",ref));
  const defaultReview=record.decision==="accepted"&&origin==="plan-proposal"?dateString(Math.max(civilDay(decisionDate)!+86400000,civilDay(record.week)!+7*86400000)):undefined;
  return {id:"plan:"+record.id,date:decisionDate,createdAt:new Date(record.createdAt).toISOString(),topic:"schedule",title:clipped(record.reason||"Plan adjustment",200),rationale:clipped(notes.join("\n")||record.reason||"Saved plan decision",4000),
    origin,disposition:record.decision,adaptationId:record.id,observationIds:[],evidence:entries.slice(0,60),reviews:[],...(defaultReview?{reviewOn:defaultReview}:{})};
}
export function recordPlanDecision(state:AppState,record:Adaptation,proposal:Proposal,now=new Date()){
  const j=journalFor(state);
  if(j.decisions.some(d=>d.adaptationId===record.id))return state;
  return save(state,{...j,decisions:[planSnapshot(record,proposal.notes,"plan-proposal",localDay(now),proposal.evidence),...j.decisions]});
}
export function recordPlanUndo(state:AppState,record:Adaptation,restored:number,preserved:number,now=new Date()){
  const j=journalFor(state);
  const existing=j.decisions.find(d=>d.adaptationId===record.id)??planSnapshot(record,[],"legacy-plan",record.createdAt.slice(0,10));
  const next:CoachingDecision={...existing,disposition:"undone",reviewOn:undefined,undo:{at:now.toISOString(),restored,preserved}};
  return save(state,{...j,decisions:[next,...j.decisions.filter(d=>d.id!==existing.id)]});
}
/** Older adaptation records are visible without a destructive migration or
 * reconstructing missing evidence. Live planning history is authoritative. */
export function journalDecisions(state:AppState):CoachingDecision[]{
  const j=journalFor(state),history=state.planning?.history??[],byId=new Map(history.map(h=>[h.id,h]));
  const result=j.decisions.map(d=>{
    const actual=d.adaptationId?byId.get(d.adaptationId):undefined;
    return actual&&actual.decision!==d.disposition?{...d,disposition:actual.decision,...(actual.decision==="undone"?{reviewOn:undefined}:{})}:d;
  });
  const captured=new Set(result.map(d=>d.adaptationId));
  for(const h of history)if(!captured.has(h.id))result.push(planSnapshot(h,[],"legacy-plan",h.createdAt.slice(0,10)));
  return result.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
}
export function dueJournalReviews(state:AppState,today:string){
  return journalDecisions(state).filter(d=>d.disposition==="accepted"&&!d.closedAt&&d.reviewOn!==undefined&&d.reviewOn<=today);
}
export function setDecisionReviewDate(state:AppState,id:string,reviewOn:string|undefined){
  const existing=journalDecisions(state).find(d=>d.id===id);
  if(!existing||existing.disposition!=="accepted"||existing.closedAt)throw new Error("Only an open accepted decision can be scheduled for review.");
  if(reviewOn&&(!day(reviewOn)||reviewOn<existing.date))throw new Error("Choose a valid review date on or after the decision.");
  const j=journalFor(state),next={...existing,reviewOn};
  return save(state,{...j,decisions:[next,...j.decisions.filter(d=>d.id!==id)]});
}
export function reviewJournalDecision(state:AppState,id:string,input:{outcome:DecisionReview["outcome"];note:string;observationIds:string[];nextReviewOn?:string},now=new Date()){
  const existing=journalDecisions(state).find(d=>d.id===id),today=localDay(now);
  if(!existing||existing.disposition!=="accepted"||existing.closedAt||today<existing.date||!input.note.trim())throw new Error("Choose an open accepted decision and enter a review note.");
  if(input.nextReviewOn&&(!day(input.nextReviewOn)||input.nextReviewOn<=today))throw new Error("Choose a later date for the next review.");
  const j=journalFor(state);
  if(input.observationIds.some(id=>!j.observations.some(o=>o.id===id&&!o.archivedAt)))throw new Error("A selected observation is no longer active.");
  const next:CoachingDecision={...existing,reviewOn:input.nextReviewOn,reviews:[...existing.reviews,{id:crypto.randomUUID(),date:today,createdAt:now.toISOString(),outcome:input.outcome,note:input.note.trim(),evidence:selectedEvidence(state,input.observationIds)}]};
  return save(state,{...j,decisions:[next,...j.decisions.filter(d=>d.id!==id)]});
}
export function closeJournalDecision(state:AppState,id:string,now=new Date()){
  const existing=journalDecisions(state).find(d=>d.id===id);
  if(!existing||existing.disposition!=="accepted"||existing.closedAt)return state;
  const j=journalFor(state);
  return save(state,{...j,decisions:[{...existing,closedAt:now.toISOString(),reviewOn:undefined},...j.decisions.filter(d=>d.id!==id)]});
}
export function removeManualDecision(state:AppState,id:string){
  const j=journalFor(state);
  if(!j.decisions.some(d=>d.id===id&&(d.origin==="athlete"||d.origin==="rule-review")))return state;
  return save(state,{...j,decisions:j.decisions.filter(d=>d.id!==id)});
}
