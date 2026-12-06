import type {AppState,PlanDefinition,ScheduledSession,Workout,SessionOverride} from "../../types";
import {plans} from "../../data/plans";
import {buildSchedule,civilDay,dateString} from "../../lib/planner";
import {completionIndex} from "../../lib/sessionCompletion";
import {effectivePrescription} from "../insights/model";
import {evaluateCoachingRules} from "../../coaching/rules";
import type {JournalEvidence} from "../../coaching/journal";
import {addCivilDays,applyAlternatives,conflicts,decideProposal,planningFor,sessionMinutes,weekStart} from "./model";
import type {OverridePatch,Proposal} from "./model";

/** Calendar constraints, not a physiological recovery model. The source
 * distance, blocks, intensity and enrollment are never rewritten. */
export const ADAPTIVE_POLICY=Object.freeze({version:1,goalBeforeDays:14,otherEventBeforeDays:7,eventAfterDays:2,maxOptions:6});
export type AdaptiveIntent="move"|"recovery"|"missed"|"hold";
export interface AdaptiveInput {sessionId:string;intent:AdaptiveIntent;bookingMinutes?:number}
export interface AdaptiveChange {sessionId:string;title:string;from:string;to?:string;status:"planned"|"skipped";bookingMinutes?:number}
export interface AdaptiveOption {
  key:string;kind:"move"|"swap"|"skip";input:AdaptiveInput;today:string;
  changes:AdaptiveChange[];proposal:Proposal;explanation:string;constraints:string[];
}
export interface AdaptivePreview {options:AdaptiveOption[];notes:string[];blocked:string[]}
const P=ADAPTIVE_POLICY,DAY=86400000;
const active=(s:ScheduledSession)=>s.status!=="skipped"&&!s.beforeContinuation;
const day=(date:string)=>new Date(civilDay(date)!).getUTCDay();
const planFor=(state:AppState,s:ScheduledSession)=>[...plans,...(state.personalPlans??[])].find(p=>p.id===state.enrollments.find(e=>e.id===s.enrollmentId)?.planId);
const fixedGoal=(s:ScheduledSession,p?:PlanDefinition)=>p?.calendarMode==="fixed"&&
  (s.week-1)*7+(s.dayOffset??-1)===(p.goalDayOffset??(p.totalDays??0)-1);
const raceEvent=(s:ScheduledSession)=>{
  if(s.prescription?.purpose==="race")return true;
  // Do not treat marathon-pace or race-pace training as the goal race.
  if(/\brace[- ]pace\b|\brace[- ]specific\b/i.test(s.title))return false;
  return /\brace\b/i.test(s.title);
};
const goal=(s:ScheduledSession,p?:PlanDefinition)=>raceEvent(s)||fixedGoal(s,p)||
  /\b(event|time trial|test day|qualification|brick|lesson)\b/i.test(s.title);
const evidence=(source:JournalEvidence["source"],label:string,text:string,ref?:JournalEvidence["ref"]):JournalEvidence=>({source,label:label.slice(0,200),text:text.slice(0,2000),...(ref?{ref}:{})});
const ref=(s:ScheduledSession)=>({kind:"plan-session" as const,id:s.id,date:s.date});
const workoutRows=(state:AppState,today:string)=>state.workouts.filter(w=>w.date<=today);
const explicitHard=new Set(["threshold","marathon-pace","vo2max","intervals","race","long","medium-long","strides"]);
function demand(state:AppState,s:ScheduledSession):"easy"|"demanding"|"unknown"{
  const intent=state.planning?.sessionEffort[s.id];
  const p=effectivePrescription(state,s)?.prescription??s.prescription;
  if(intent==="hard"||intent==="moderate"||p&&(explicitHard.has(p.purpose)||p.blocks.some(b=>b.role==="quality")))return "demanding";
  if(p&&["easy","recovery","aerobic"].includes(p.purpose)||intent==="easy")return "easy";
  return "unknown";
}
function protectedReason(state:AppState,s:ScheduledSession,allowPast:boolean,today:string):string|undefined{
  if(s.beforeContinuation||s.status!=="planned"||s.progression==="skills")return "Completed, skipped, earlier continuation and skills sessions are protected.";
  if(!allowPast&&s.date<today)return "Past workouts cannot be moved forward as training debt.";
  if(state.insights?.matches.some(m=>m.sessionId===s.id))return "A recording is already linked. Review its match first.";
  const p=planFor(state,s);
  if(!p||p.mode!=="embedded")return "The original source plan is not available.";
  if(p.multiSport||goal(s,p))return "Race, goal, test, lesson and linked multisport sessions need manual review.";
  if(state.overrides[s.id]?.date!==undefined||s.substitutionSource||state.planning?.alternatives?.[s.id]||
    state.planning?.history.some(h=>h.decision==="accepted"&&(h.patches.some(p=>p.sessionId===s.id)||(h.alternativePatches??[]).some(p=>p.sessionId===s.id))))
    return "This session already has an approved or manual adjustment. Review that decision instead of replacing it.";
  const sameDay=workoutRows(state,today).filter(w=>w.date===s.date&&w.sport===s.sport);
  if(sameDay.some(w=>!state.insights?.matches.some(m=>m.workoutId===w.id&&m.sessionId!==s.id)))
    return "A same-day recording could be this workout. Review or link the activity before changing the plan.";
}
function eventProtection(state:AppState,schedule:ScheduledSession[],s:ScheduledSession,from:string,to:string){
  const lo=Math.min(civilDay(from)!,civilDay(to)!),hi=Math.max(civilDay(from)!,civilDay(to)!);
  const events=(state.athlete?.events??[]).filter(e=>e.sport===s.sport||e.sport==="triathlon").map(e=>({date:e.date,before:e.priority==="A"?P.goalBeforeDays:P.otherEventBeforeDays}));
  for(const other of schedule){
    if(other.enrollmentId!==s.enrollmentId||!goal(other,planFor(state,other)))continue;
    // A source race or fixed goal is protected. Other tests/lesson titles
    // are protected as sessions but need not create a separate taper window.
    if(raceEvent(other)||fixedGoal(other,planFor(state,other)))
      events.push({date:other.date,before:P.goalBeforeDays});
  }
  return events.some(e=>{const stamp=civilDay(e.date);return stamp!==null&&lo<=stamp+P.eventAfterDays*DAY&&hi>=stamp-e.before*DAY;});
}
function stableKey(value:unknown){
  const s=JSON.stringify(value);let a=2166136261,b=0x9e3779b9;
  for(let i=0;i<s.length;i++){a=Math.imul(a^s.charCodeAt(i),16777619);b=Math.imul(b^s.charCodeAt(i),2246822519);}
  return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0")+"-"+s.length;
}
export function adaptiveSchedule(state:AppState){
  return applyAlternatives(buildSchedule(state.enrollments,state.overrides,state.personalPlans),state.planning,state.personalPlans);
}
function eligibleDate(state:AppState,projected:ScheduledSession[],date:string,changed:Set<string>,today:string):string|undefined{
  const p=planningFor(state);
  if(date<today)return "Destination is in the past.";
  if(p.restDays.includes(day(date))||p.unavailable.some(r=>date>=r.start&&date<=r.end)||p.days[day(date)].minutes<=0)return "Protected rest or unavailable day.";
  if(workoutRows(state,today).some(w=>w.date===date))return "A recorded activity is already on that date.";
  if((state.athlete?.strength??[]).some(b=>b.date===date&&b.status!=="skipped"))return "Strength work is already booked or recorded on that date.";
  const assigned=projected.filter(s=>s.date===date&&active(s));
  if(assigned.length!==1||!changed.has(assigned[0].id))return "Another session is already on that date.";
  const s=assigned[0];
  if(s.sport==="swim"&&!p.poolDays.includes(day(date)))return "Pool access is unavailable.";
  if(sessionMinutes(s,p)===undefined)return "Set a booking duration before checking time fit.";
  const issues=conflicts(projected,p,date,state.athlete?.strength)[0].messages;
  if(issues.length)return issues[0];
}
function validateSpacing(state:AppState,original:ScheduledSession[],projected:ScheduledSession[],changed:Set<string>,today:string){
  const before=new Map(original.map(s=>[s.id,s]));
  const workouts=workoutRows(state,today);
  for(const s of projected.filter(s=>changed.has(s.id))){
    const start=before.get(s.id)!;
    if(demand(state,s)==="unknown")return "The source effort is not established. Review manually instead of assuming a light session.";
    if(demand(state,s)==="demanding"){
      if(projected.some(other=>other.id!==s.id&&active(other)&&demand(state,other)!=="easy"&&Math.abs(civilDay(other.date)!-civilDay(s.date)!)<=DAY))return "Demanding or unknown-effort work is on the same or adjacent day.";
      if(workouts.some(w=>w.intent!=="easy"&&Math.abs(civilDay(w.date)!-civilDay(s.date)!)<=DAY))return "A hard, moderate or unknown-intent actual workout is adjacent to the proposed session.";
      if((state.athlete?.strength??[]).some(b=>b.status!=="skipped"&&Math.abs(civilDay(b.date)!-civilDay(s.date)!)<=DAY))return "Strength work is on the same or adjacent day; its impact is not yet modeled.";
    }
    // Do not cross another demanding or unknown session in the source
    // program. An explicitly easy same-program day may swap, but key order
    // remains intact across both calendar and source weeks.
    const lo=Math.min(civilDay(start.date)!,civilDay(s.date)!),hi=Math.max(civilDay(start.date)!,civilDay(s.date)!);
    if(original.some(other=>other.id!==s.id&&other.enrollmentId===s.enrollmentId&&active(other)&&!changed.has(other.id)&&demand(state,other)!=="easy"&&civilDay(other.date)!>=lo&&civilDay(other.date)!<=hi))
      return "The move would cross another key or unknown-effort source session.";
    if(demand(state,s)!=="easy"&&projected.some(other=>other.id!==s.id&&other.enrollmentId===s.enrollmentId&&active(other)&&demand(state,other)!=="easy"&&
      Math.sign(civilDay(before.get(other.id)!.date)!-civilDay(start.date)!)!==Math.sign(civilDay(other.date)!-civilDay(s.date)!)))return "Key-session order would change.";
  }
}
/** Pure preview of existing calendar options. Nothing is applied unless
 * the athlete selects an option and it is regenerated against current data. */
export function previewAdaptiveOptions(state:AppState,input:AdaptiveInput,today:string):AdaptivePreview{
  const result:AdaptivePreview={options:[],notes:[],blocked:[]};
  if(civilDay(today)===null||!["move","recovery","missed","hold"].includes(input.intent))throw new Error("Choose a valid coaching date and reason.");
  if(input.bookingMinutes!==undefined&&(!Number.isFinite(input.bookingMinutes)||input.bookingMinutes<1||input.bookingMinutes>1440))throw new Error("Choose a booking duration between 1 and 1440 minutes.");
  const schedule=adaptiveSchedule(state),s=schedule.find(x=>x.id===input.sessionId);
  if(!s)return {...result,blocked:["This planned session is no longer in the current schedule."]};
  const status=completionIndex(state,[s],today).get(s.id);
  if(status?.kind!=="planned")return {...result,blocked:["The session is completed, linked or needs match review. Its existing record is protected."]};
  const protection=protectedReason(state,s,input.intent==="missed",today);
  if(protection)return {...result,blocked:[protection]};
  if(input.intent==="missed"&&s.date>=today)return {...result,blocked:["Use Hold a session for today or a future date. Missed-session review is for past dates only."]};
  const relevant=evaluateCoachingRules(state,schedule,today).filter(r=>(r.sessionId===s.id||r.ruleId==="symptoms")&&(r.ruleId==="symptoms"||r.reviewed!=="declined"));
  const contextEvidence=relevant.flatMap(r=>r.evidence.slice(0,10)).slice(0,20);
  const currentSymptoms=state.checkIns.some(c=>c.date===today&&(c.illness===true||(c.pain??0)>0));
  const week=weekStart(s.date,state.profile.weekStartsOn??1),end=addCivilDays(week,6),p=planningFor(state);
  const noteBase=["Original source blocks, target distance/intensity and race dates are unchanged. No extra or catch-up workout is added.","Only calendar dates, booking estimates or skip status change. Time fit and spacing are conservative engineering checks, not a recovery or injury-risk model."];
  if(relevant.length)result.notes.push(...relevant.map(r=>r.title+": "+r.recommendation));
  if(relevant.some(r=>r.ruleId==="distance"))result.notes.push("Moving this session does not reduce its distance. Review the distance concern separately before training.");
  if(input.intent==="recovery")result.notes.push("Review current symptoms and recovery before training. A later date does not establish that you will be recovered.");
  if(input.intent==="missed")result.notes.push("Record a missed workout without automatically moving the work forward.");
  const build=(kind:AdaptiveOption["kind"],moves:{s:ScheduledSession;to?:string;booking?:number}[],explanation:string,constraints:string[])=>{
    const patches:OverridePatch[]=moves.map(m=>{
      const before=state.overrides[m.s.id]?{...state.overrides[m.s.id]}:undefined;
      const after:SessionOverride={...before,...(m.to?{date:m.to}:{status:"skipped" as const}),...(m.booking===undefined?{}:{durationMin:m.booking})};
      return {sessionId:m.s.id,date:m.s.date,title:m.s.title,before,after};
    });
    const changes:AdaptiveChange[]=moves.map(m=>({sessionId:m.s.id,title:m.s.title,from:m.s.date,...(m.to?{to:m.to}:{}),status:m.to?"planned":"skipped",...(m.booking===undefined?{}:{bookingMinutes:m.booking})}));
    const reason=kind==="skip"?(input.intent==="missed"?"Missed workout: no catch-up":"Hold selected workout without replacement"):kind==="swap"?"Coaching calendar option: swap two sessions":"Coaching calendar option: move session";
    const items=[...contextEvidence,...moves.map(m=>evidence("plan","Source session",m.s.title+" · "+m.s.date+(m.s.distanceKm===undefined?"":" · "+m.s.distanceKm+" km")+(m.s.durationMin===undefined?"":" · "+m.s.durationMin+" min"),ref(m.s))),...constraints.map(t=>evidence("limitation","Planning check",t))];
    const key=stableKey({version:P.version,today,input,changes,patches,items,explanation,constraints});
    const proposal:Proposal={week,reason,notes:[...noteBase,explanation,...constraints],patches,evidence:items.slice(0,48),adaptive:{version:P.version,key,kind}};
    result.options.push({key,kind,input,today,changes,proposal,explanation,constraints});
  };
  if(input.intent!=="move"){
    build("skip",[{s}],"Mark the selected session skipped. Its source prescription and all other sessions remain visible.",[
      demand(state,s)==="demanding"?"This omits demanding source work. Review the remaining key workouts; do not automatically compensate.":"This removes one planned session; no training benefit or safety is guaranteed.",
      ...(eventProtection(state,schedule,s,s.date,s.date)?["This is near a saved goal/event; review the taper and the remaining plan."]:[])
    ]);
  }
  if(input.intent==="missed"||input.intent==="hold")return result;
  if(currentSymptoms){result.blocked.push("Today's symptom report needs review. No automatic move/swap options are generated; an explicit hold remains available in recovery mode.");return result;}
  if(eventProtection(state,schedule,s,s.date,s.date)){result.blocked.push("This session falls within a protected goal/event period. Review the source taper manually.");return result;}
  if(demand(state,s)==="unknown"){result.blocked.push("The source effort is unknown; an automatic move could alter key-session spacing.");return result;}
  const booking=s.durationMin===undefined?input.bookingMinutes:undefined;
  if(s.durationMin===undefined&&booking===undefined){result.blocked.push("This distance-based workout has no booking duration. Enter an estimate to verify calendar fit; the source prescription will not be shortened.");return result;}
  const rejections=new Set<string>();
  const dates=Array.from({length:7},(_,i)=>addCivilDays(week,i)).filter(d=>d!==s.date&&d>=today&&(input.intent!=="recovery"||d>s.date)).sort((a,b)=>Math.abs(civilDay(a)!-civilDay(s.date)!)-Math.abs(civilDay(b)!-civilDay(s.date)!)||a.localeCompare(b));
  for(const target of dates){
    if(result.options.length>=P.maxOptions)break;
    if(eventProtection(state,schedule,s,s.date,target)){rejections.add("Protected goal/event period.");continue;}
    const occupants=schedule.filter(x=>x.id!==s.id&&x.date===target&&active(x));
    const moves:{s:ScheduledSession;to:string;booking?:number}[]=[{s,to:target,...(booking===undefined?{}:{booking})}];
    let kind:AdaptiveOption["kind"]="move";
    if(occupants.length){
      if(occupants.length!==1){rejections.add("Multiple sessions on a candidate date.");continue;}
      const other=occupants[0];
      if(other.enrollmentId!==s.enrollmentId||other.sport!==s.sport||other.week!==s.week||demand(state,other)!=="easy"||other.durationMin===undefined||protectedReason(state,other,false,today)||eventProtection(state,schedule,other,other.date,s.date)){
        rejections.add("Occupied days can only swap with an unmodified, explicitly easy, same-source-week session with known booking time.");continue;
      }
      kind="swap";moves.push({s:other,to:s.date});
    }
    // Preserve the source program week: no placing work outside the current
    // civil week or after/before known sessions from another source week.
    if(moves.some(m=>schedule.some(other=>other.enrollmentId===m.s.enrollmentId&&active(other)&&other.id!==m.s.id&&
      (other.week<m.s.week&&other.date>=m.to||other.week>m.s.week&&other.date<=m.to)))){
      rejections.add("Move would cross a source-week boundary.");continue;
    }
    const byId=new Map(moves.map(m=>[m.s.id,m]));
    const changed=new Set(byId.keys());
    const projected=schedule.map(x=>{
      const m=byId.get(x.id);return m?{...x,date:m.to,...(m.booking===undefined?{}:{durationMin:m.booking})}:x;
    });
    const issue=moves.map(m=>eligibleDate(state,projected,m.to,changed,today)).find(Boolean)??validateSpacing(state,schedule,projected,changed,today);
    if(issue){rejections.add(issue);continue;}
    const check=moves.map(m=>{const moved=projected.find(x=>x.id===m.s.id)!;return m.to+": "+sessionMinutes(moved,p)+" min including setup/travel, "+p.days[day(m.to)].minutes+" min available.";});
    const plannedWeek=projected.filter(x=>x.status==="planned"&&!x.beforeContinuation&&x.date>=week&&x.date<=end);
    const total=plannedWeek.reduce((n,x)=>n+(sessionMinutes(x,p)??0),0)+(state.athlete?.strength??[]).filter(b=>b.status==="planned"&&b.date>=week&&b.date<=end).reduce((n,b)=>n+b.durationMin,0);
    check.push("Calendar week: "+Math.round(total)+" known planned minutes including overhead and strength"+(plannedWeek.some(x=>sessionMinutes(x,p)===undefined)?"; other durations unknown":"")+"; weekly budget "+state.profile.weeklyBudgetMin+" min.");
    if(total>state.profile.weeklyBudgetMin)check.push("This does not resolve the existing weekly time-budget overrun.");
    if(moves.some(m=>!p.sessionTimes[m.s.id]))check.push("No start clock is saved for at least one moved session. The date fit is checked; confirm the exact time separately.");
    if(booking!==undefined)check.push("Your "+booking+"-minute booking estimate is calendar time only, not a change to the distance or intensity prescription.");
    if(input.intent==="recovery")check.push("A scheduling alternative only; review how you feel before executing either session.");
    build(kind,moves,kind==="swap"?"Exchange the selected session with an explicitly easy session from the same source week.":"Move the complete existing workout to an available date in the same week.",check);
  }
  if(rejections.size)result.blocked.push(...[...rejections].slice(0,6));
  if(!result.options.some(o=>o.kind!=="skip"))result.notes.push("No verified move fits the recorded constraints. Keep the plan or review it manually rather than forcing a swap.");
  return result;
}
export function decideAdaptiveOption(state:AppState,shown:AdaptiveOption,decision:"accepted"|"declined",today:string):AppState{
  if(shown.today!==today)throw new Error("The coaching date changed. Preview the calendar options again.");
  const fresh=previewAdaptiveOptions(state,shown.input,today).options.find(o=>o.key===shown.key&&JSON.stringify(o)===JSON.stringify(shown));
  if(!fresh)throw new Error("The workout, evidence or availability changed. Preview the options again.");
  return decideProposal(state,fresh.proposal,decision);
}
