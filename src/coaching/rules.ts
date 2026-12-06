import {fuelReview} from "./fueling";
import {buildConcurrentContext} from "./concurrentTraining";
import type {AppState,ScheduledSession,Workout} from "../types";
import type {JournalEvidence,JournalTopic,RuleDecisionReference} from "./journal";
import {journalFor,recordRuleDecision} from "./journal";
import {civilDay,dateString} from "../lib/planner";
import {completionIndex} from "../lib/sessionCompletion";
import {effectivePrescription,duplicateCandidates} from "../features/insights/model";
import {buildRecoveryContext} from "./trainingContext";
import {validateWorkoutFeedback} from "./feedback";
import {validWorkoutTrack} from "./tracks";
import {analyzeTrackQuality} from "./trackQuality";
import {RULE_CATALOG,RULE_SOURCES} from "./ruleCatalog";
import type {RuleId,RuleAction,RuleSourceId} from "./ruleCatalog";

export const RULE_POLICY=Object.freeze({version:1,historyDays:30,minRunDays:6,minRunSpanDays:14,maxLatestRunAgeDays:7,distanceIncrease:.10,lookAheadDays:2,recentWorkoutDays:3,maxWorkoutRules:3,maxRawQualityWorkouts:2,highFatigue:4});
const P=RULE_POLICY,DAY=86400000;
const add=(day:string,n:number)=>dateString(civilDay(day)!+n*DAY);
const feedback=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;
const km=(n:number)=>Number(n.toFixed(2))+" km";
const finiteDistance=(w:Workout):w is Workout&{distanceKm:number}=>typeof w.distanceKm==="number"&&Number.isFinite(w.distanceKm)&&w.distanceKm>0;
const evidence=(source:JournalEvidence["source"],label:string,text:string,ref?:JournalEvidence["ref"],version?:number):JournalEvidence=>({source,label:label.slice(0,200),text:text.slice(0,2000),...(ref?{ref}:{}),...(version?{methodVersion:version}:{})});
const workRef=(w:Workout)=>({kind:"workout" as const,id:w.id,date:w.date});
const sessionRef=(s:ScheduledSession)=>({kind:"plan-session" as const,id:s.id,date:s.date});
const dayRef=(day:string)=>({kind:"recovery-window" as const,id:"recovery:"+day,date:day});
const checkRef=(day:string)=>({kind:"check-in" as const,id:day,date:day});
const planEvidence=(s:ScheduledSession)=>evidence("plan","Upcoming session",s.title+" · "+s.date+(s.distanceKm===undefined?"":" · "+km(s.distanceKm)),sessionRef(s));
export interface RuleReviewInput {disposition:"accepted"|"declined";note:string}
export interface CoachingRecommendation {
  ruleId:RuleId;version:number;key:string;signature:string;topic:JournalTopic;priority:number;
  title:string;recommendation:string;limitations:string;action:RuleAction;
  workoutId?:string;sessionId?:string;reviewOn?:string;
  evidence:JournalEvidence[];sources:readonly RuleSourceId[];
  /** Acknowledgement only; even accepting a rule never edits the schedule. */
  requiresApproval:true;reviewed?:"accepted"|"declined";decisionId?:string;
}
type Draft={ruleId:RuleId;subject:string;title:string;recommendation:string;limitations:string;evidence:JournalEvidence[];workoutId?:string;sessionId?:string;reviewOn?:string};
function signature(s:string){
  // Non-security UI key. The full serialized evidence is also compared
  // when saving/reconciling decisions, so hash collisions cannot hide a rule.
  let a=2166136261,b=0x9e3779b9;
  for(let i=0;i<s.length;i++){a=Math.imul(a^s.charCodeAt(i),16777619);b=Math.imul(b^s.charCodeAt(i),2246822519);}
  return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0")+"-"+s.length;
}
function snapshot(d:Draft){return [
  ...d.evidence,
  evidence("limitation","Review boundary",d.limitations),
  evidence("limitation","Rule basis",RULE_CATALOG[d.ruleId].basis,undefined,RULE_CATALOG[d.ruleId].version),
  ...RULE_CATALOG[d.ruleId].sources.map(id=>{const s=RULE_SOURCES[id];return evidence("limitation","Research · "+s.title,s.strength+". "+s.limit+" "+s.url);})
];}
function rule(state:AppState,d:Draft):CoachingRecommendation{
  const def=RULE_CATALOG[d.ruleId],key=d.ruleId+":"+d.subject.slice(0,420),items=snapshot(d);
  const sig=signature(JSON.stringify([d.title,d.recommendation,items]));
  const previous=journalFor(state).decisions.find(x=>x.rule?.id===d.ruleId&&x.rule.version===def.version&&x.rule.key===key&&x.rule.signature===sig&&
    x.title===d.title&&JSON.stringify(x.evidence)===JSON.stringify(items));
  return {...d,key,signature:sig,version:def.version,topic:def.topic,priority:def.priority,action:def.action,sources:def.sources,evidence:items,requiresApproval:true,
    ...(previous&&(previous.disposition==="accepted"||previous.disposition==="declined")?{reviewed:previous.disposition,decisionId:previous.id}:{})};
}
const hardPurpose=new Set(["threshold","marathon-pace","vo2max","intervals","race","long","medium-long"]);
function demanding(state:AppState,s:ScheduledSession){
  const p=effectivePrescription(state,s)?.prescription??s.prescription;
  return state.planning?.sessionEffort[s.id]==="hard"||!!p&&(hardPurpose.has(p.purpose)||p.blocks.some(b=>b.role==="quality"));
}
function upcoming(state:AppState,schedule:ScheduledSession[],today:string){
  const near=schedule.filter(s=>s.date>=today&&s.date<=add(today,P.lookAheadDays)&&s.status==="planned"&&!s.beforeContinuation&&s.progression!=="skills");
  const index=completionIndex(state,near,today);
  return near.filter(s=>index.get(s.id)?.kind==="planned").sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
function eligibleWorkouts(state:AppState,today:string,days:number,includeToday=true){
  const ignored=new Set(state.insights?.excludedWorkoutIds??[]),seen=new Set<string>();
  return state.workouts.filter(w=>w.date>=add(today,-days)&&w.date<=(includeToday?today:add(today,-1))&&!ignored.has(w.id)&&!seen.has(w.id)&&Number.isFinite(w.durationMin)&&w.durationMin>0&&!!seen.add(w.id))
    .sort((a,b)=>b.date.localeCompare(a.date)||(b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id));
}
function distanceEvidence(state:AppState,today:string,s:ScheduledSession):Draft|undefined{
  if(s.sport!=="run"||!s.distanceKm||!Number.isFinite(s.distanceKm)||s.distanceKm<=0)return;
  // This is the observed history as of today, not a forecast of the actual
  // preceding 30 days of a future session. Include today's completed records
  // separately from future plans; never count the scheduled distance as done.
  const runs=eligibleWorkouts(state,today,P.historyDays-1).filter(w=>w.sport==="run");
  if(runs.length>400||runs.some(w=>!finiteDistance(w)||feedback(w)?.gpsSensor==="suspect"))return;
  if(duplicateCandidates(runs).length)return;
  const dates=[...new Set(runs.map(w=>w.date))].sort();
  if(dates.length<P.minRunDays||civilDay(dates.at(-1)!)!-civilDay(dates[0])!<P.minRunSpanDays*DAY||civilDay(today)!-civilDay(dates.at(-1)!)!>P.maxLatestRunAgeDays*DAY)return;
  const longest=(runs as (Workout&{distanceKm:number})[]).slice().sort((a,b)=>b.distanceKm-a.distanceKm||a.id.localeCompare(b.id))[0];
  if(s.distanceKm<=longest.distanceKm*(1+P.distanceIncrease)+1e-9)return;
  const increase=(s.distanceKm/longest.distanceKm-1)*100;
  return {ruleId:"distance",subject:s.id,title:"Review the next longer run",recommendation:"Review the planned distance against recent running, recovery and the source plan before changing it. Do not add compensatory distance just to meet a target.",
    limitations:"Recorded history may omit runs. This comparison is as of today, not a prediction of future injury or an instruction to cap the workout at 10%.",
    sessionId:s.id,reviewOn:today,evidence:[planEvidence(s),evidence("recorded","Longest recorded run",km(longest.distanceKm)+" on "+longest.date,workRef(longest)),
      evidence("derived","Recent distance comparison",increase.toFixed(1)+"% above the longest included run in "+add(today,-P.historyDays+1)+" to "+today+"; "+dates.length+" observed running days.") ]};
}
/** Pure local recommendation evaluation. No clock/network, no mutations,
 * no physiological prediction or automatic calendar edits. */
export function evaluateCoachingRules(state:AppState,schedule:ScheduledSession[],today:string):CoachingRecommendation[]{
  if(civilDay(today)===null)throw new Error("Invalid coaching date.");
  const result:CoachingRecommendation[]=[],push=(d:Draft)=>result.push(rule(state,d));
  const recovery=buildRecoveryContext(state,today),check=recovery.checkin,near=upcoming(state,schedule,today);
  const nextDemanding=near.find(s=>s.date<=add(today,1)&&demanding(state,s));
  const nextLongRun=near.filter(s=>s.sport==="run"&&!!s.distanceKm).sort((a,b)=>b.distanceKm!-a.distanceKm!||a.date.localeCompare(b.date)||a.id.localeCompare(b.id))[0];
  const symptoms=!!check&&(check.illness===true||(check.pain??0)>0);
  if(symptoms&&check){
    const items:JournalEvidence[]=[];
    if(check.illness===true)items.push(evidence("athlete","Today's check-in","Feeling unwell reported today.",checkRef(today)));
    if((check.pain??0)>0)items.push(evidence("athlete","Today's check-in","Pain "+check.pain+"/10 reported"+(check.painLocation?" at "+check.painLocation:"")+".",checkRef(today)));
    if(nextDemanding)items.push(planEvidence(nextDemanding));
    push({ruleId:"symptoms",subject:today,title:"Review current symptoms before training",recommendation:"If you are still unwell or have pain, hold off on strenuous exercise until you have assessed the symptoms. Seek medical advice for persistent, worsening or concerning symptoms.",limitations:"Only today's explicit report triggered this prompt. It is not a diagnosis, clearance, or a recommendation based on old symptoms.",
      sessionId:nextDemanding?.id,reviewOn:add(today,1),evidence:items});
  }
  const comparisons=recovery.review.filter(r=>r.kind==="comparison");
  const metrics=[...recovery.metrics,...recovery.subjective].filter(v=>comparisons.some(r=>r.id===v.key+":"+v.source));
  const distinct=new Set(metrics.map(v=>v.key));
  const hasSubjective=metrics.some(v=>v.source==="Manual check-in"&&["fatigue","stress","soreness","sleepQuality","mood","motivation"].includes(v.key));
  const highFatigue=check!==undefined&&check.fatigue>=P.highFatigue;
  if(!symptoms&&nextDemanding&&(distinct.size>=2&&hasSubjective||highFatigue)){
    const items=metrics.slice(0,8).map(v=>evidence("derived",v.key+" · "+v.source,"Recent median "+v.recentMedian+" ("+v.recentDays+" observed days); earlier median "+v.baselineMedian+" ("+v.baselineDays+" days); earlier central range "+v.baselineQ1+"–"+v.baselineQ3+". Latest: "+v.latest?.date+".",dayRef(today),recovery.version));
    if(highFatigue)items.push(evidence("athlete","Today's fatigue",check!.fatigue+"/5 (reported).",checkRef(today)));
    items.push(planEvidence(nextDemanding));
    push({ruleId:"recovery",subject:nextDemanding.id,title:"Review the demanding session against recovery",recommendation:"Review how you feel and the upcoming workout before committing to its full demand. Consider an easier or moved session if appropriate, preserving the plan's key purpose. Review any proposed change explicitly.",
      limitations:"The personal comparison bands and 4/5 fatigue prompt are app review conventions, not a validated readiness cutoff. A single wearable metric cannot clear or block training.",sessionId:nextDemanding.id,reviewOn:add(today,1),evidence:items});
  }
  if(!symptoms&&nextLongRun){
    const d=distanceEvidence(state,today,nextLongRun);if(d)push(d);
  }
  if(!symptoms){
    const concurrent=buildConcurrentContext(state,schedule,today);
    const nearPairings=concurrent.reviews.filter(r=>(r.firstDate>=today&&r.firstDate<=add(today,2)&&r.firstKind==="planned")||
      (r.secondDate>=today&&r.secondDate<=add(today,2)&&r.secondKind==="planned")).slice(0,3);
    for(const r of nearPairings){
      const firstRef=r.kind==="strength-endurance"?{kind:"strength-booking" as const,id:r.firstId,date:r.firstDate}:
        {kind:r.firstKind==="planned"?"plan-session" as const:"workout" as const,id:r.firstId,date:r.firstDate};
      const secondRef={kind:r.secondKind==="planned"?"plan-session" as const:"workout" as const,id:r.secondId,date:r.secondDate};
      push({ruleId:"concurrent",subject:r.id,title:r.kind==="strength-endurance"?"Review combined strength and endurance demands":"Review nearby demanding endurance sessions",
        recommendation:"Review the priority, recorded effort and actual spacing of these sessions before adding training demand. Deliberate double sessions can be appropriate. Keep the source workouts unless you explicitly approve a change.",
        limitations:"The rule uses calendar proximity and recorded or source intent, not measured recovery hours, physiological interference or an injury-risk prediction.",
        evidence:[evidence("derived","Concurrent calendar pairing",r.text,firstRef,concurrent.version),
          evidence(r.secondKind==="planned"?"plan":"recorded","Endurance session",r.secondKind+" · "+r.secondDate,secondRef)],
        reviewOn:today});
    }
  }
  const recent=eligibleWorkouts(state,today,P.recentWorkoutDays-1).slice(0,30);
  const matched=state.insights?.matches??[],bySession=new Map(schedule.map(s=>[s.id,s]));
  let executions=0,fueling=0,sensors=0,rawChecks=0;
  for(const w of recent){
    const f=feedback(w),m=matched.find(x=>x.workoutId===w.id),session=m?bySession.get(m.sessionId):undefined;
    const conflict=!!m&&(m.outcome==="full"&&(f?.execution==="modified"||f?.execution==="stopped-early"||f?.execution==="unplanned")||m.outcome!=="full"&&f?.execution==="as-planned"||m.outcome!=="substitution"&&!!session&&session.sport!==w.sport);
    if(executions<P.maxWorkoutRules&&(conflict||f?.execution==="stopped-early")){
      executions++;
      const items:JournalEvidence[]=[evidence("recorded","Recorded activity",w.date+" · "+w.sport+" · "+Math.round(w.durationMin)+" min",workRef(w))];
      if(f?.execution)items.push(evidence("athlete","Reported execution",f.execution.replace(/-/g," "),workRef(w)));
      if(m)items.push(evidence("plan","Accepted match",m.outcome+(session?" · "+session.title:""),session?sessionRef(session):undefined));
      push({ruleId:"execution",subject:w.id,title:conflict?"Review the workout's completion link":"Review the shortened workout",
        recommendation:conflict?"Resolve the disagreement between the actual workout and its accepted plan link before using it to adapt training.":"Review why the workout ended early before deciding whether later training needs an adjustment. Do not automatically make up the missed work.",
        limitations:"Reported execution does not establish why the workout was changed or whether its physiological goal was achieved.",workoutId:w.id,sessionId:session?.id,reviewOn:add(today,1),evidence:items});
    }
    const nutrition=fuelReview(state,w);
    if(fueling<P.maxWorkoutRules&&nutrition.concern){
      fueling++;
      const items:JournalEvidence[]=[];
      if(f?.energy)items.push(evidence("athlete","Reported energy",f.energy.replace(/-/g," "),workRef(w)));
      if(f?.gut)items.push(evidence("athlete","Reported fueling tolerance",f.gut.replace(/-/g," "),workRef(w)));
      if(nutrition.validActual&&nutrition.actual?.tolerance!==undefined)items.push(evidence("athlete","Recorded intake tolerance",nutrition.actual.tolerance+"/5",workRef(w)));
      if(nutrition.totals){
        for(const [k,label,unit] of [["carbsG","During-workout carbohydrate","g"],["fluidMl","During-workout fluid","ml"]] as const){const t=nutrition.totals[k];items.push(evidence("derived",label,t.known===undefined?"Unknown":t.known+" "+unit+(t.complete?" reported complete":" partial known subtotal")+(t.perHour===undefined?"":"; "+t.perHour+" "+unit+"/h"),workRef(w),1));}
      }else items.push(evidence("limitation","Linked actual fueling",nutrition.legacy.length?"Older unscoped intake notes exist; during-workout intake unknown.":"No valid structured actual fueling entry linked; intake unknown.",workRef(w)));
      push({ruleId:"fueling",subject:w.id,title:"Review workout fueling and tolerance",recommendation:"Review the actual intake and reported energy or stomach tolerance before repeating similar work. Record missing intake if known and consider practical adjustments to your fueling plan.",limitations:"The report does not establish underfueling, dehydration, a medical cause or a required carbohydrate/fluid dose.",workoutId:w.id,reviewOn:add(today,1),evidence:items});
    }
    if(sensors>=P.maxWorkoutRules)continue;
    const items:JournalEvidence[]=[];
    for(const [key,label] of [["hrSensor","Heart rate"],["gpsSensor","GPS"],["powerSensor","Power"]] as const)
      if(f?.[key]==="suspect")items.push(evidence("athlete",label+" reliability","Reported suspect.",workRef(w)));
    if(rawChecks<P.maxRawQualityWorkouts&&validWorkoutTrack(w.track)){
      rawChecks++;
      const q=analyzeTrackQuality(w.track,w.sport);
      for(const metric of ["heartRate","gps","distance"] as const){
        const x=q.metrics[metric];if(x.invalidSamples+x.suspectSamples>0)items.push(evidence("derived",metric+" quality flags",x.invalidSamples+" invalid and "+x.suspectSamples+" suspect samples among "+x.samples+" recorded samples.",workRef(w),q.policyVersion));
      }
    }
    if(items.length){
      sensors++;push({ruleId:"sensor",subject:w.id,title:"Review recording reliability",recommendation:"Inspect the recording and your sensor feedback before using the affected readings to compare fitness or verify intensity. Keep the original samples.",limitations:"Heuristic flags indicate possible artifacts, not proof of sensor failure. No raw readings are edited.",workoutId:w.id,evidence:items});
    }
  }
  const load=recovery.load;
  if(load.recent.duplicateReview||load.recent.sessions>load.recent.ratedCount){
    const items:JournalEvidence[]=[];
    if(load.recent.duplicateReview)items.push(evidence("derived","Potential duplicate recordings",load.recent.duplicatePairs+" candidate pairs in the previous seven complete days; review before interpreting totals.",dayRef(load.recent.end),recovery.version));
    if(load.recent.sessions>load.recent.ratedCount)items.push(evidence("derived","Session-RPE coverage",load.recent.ratedCount+" of "+load.recent.sessions+" recorded workouts have RPE.",dayRef(load.recent.end),recovery.version));
    push({ruleId:"loadCoverage",subject:load.recent.end,title:"Improve the training load evidence",recommendation:"Review possible duplicates and add remembered session RPE where available. Leave unknown effort blank rather than guessing.",limitations:"Recorded load is incomplete; missing records and duplicate candidates are not silently corrected.",evidence:items});
  }
  if(!check&&nextDemanding){
    push({ruleId:"checkin",subject:today,title:"Check in before the demanding workout",recommendation:"Record how you feel today before interpreting the next demanding session. Missing recovery information is not evidence that you need to reduce training.",limitations:"The diary is optional and not a medical screening or readiness score.",sessionId:nextDemanding.id,evidence:[evidence("limitation","Check-in coverage","No check-in for "+today+".",checkRef(today)),planEvidence(nextDemanding)]});
  }
  return result.sort((a,b)=>a.priority-b.priority||a.key.localeCompare(b.key));
}
export function pendingCoachingRules(items:CoachingRecommendation[]){
  return items.filter(r=>!r.reviewed);
}
/** Validate against the current evaluation at the moment of review. The
 * resulting journal entry is not a plan adaptation. */
export function decideCoachingRule(state:AppState,schedule:ScheduledSession[],today:string,shown:CoachingRecommendation,disposition:"accepted"|"declined",note:string,now=new Date()){
  const current=evaluateCoachingRules(state,schedule,today).find(r=>r.key===shown.key&&r.version===shown.version&&r.signature===shown.signature&&r.title===shown.title&&r.recommendation===shown.recommendation&&JSON.stringify(r.evidence)===JSON.stringify(shown.evidence));
  if(!current)throw new Error("The evidence changed. Review the current recommendation before recording a decision.");
  if(current.reviewed)return state;
  const ref:RuleDecisionReference={id:current.ruleId,version:current.version,key:current.key,signature:current.signature};
  return recordRuleDecision(state,{date:today,topic:current.topic,title:current.title,rationale:current.recommendation+(note.trim()?"\nYour reason: "+note.trim():""),
    disposition,evidence:current.evidence,rule:ref,...(disposition==="accepted"&&current.reviewOn?{reviewOn:current.reviewOn}:{})},now);
}
