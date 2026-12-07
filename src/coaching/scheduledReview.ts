import type {AppState,Workout} from "../types";
import type {CoachingSnapshot} from "../features/connections/coachingState";
import {validateCoachingData} from "../features/connections/coachingState";
import {initialState,validateTrainingState} from "../lib/storage";
import {normalizeNativeHealth} from "../features/connections/model";
import type {NativeSample} from "../features/connections/model";
import {buildSchedule,civilDay,dateString} from "../lib/planner";
import {applyAlternatives} from "../features/planning/model";
import {buildCoachingBriefing,briefingEvidence,recentReportCandidates} from "./briefing";
import {buildWorkoutReport} from "./workoutReport";
import {DELIVERY_POLICY,dueDeliverySlots,deliveryLocalTime,appendDeliveryEntries} from "../../server/coaching-delivery.js";
import type {DeliveryState,ReviewEntry} from "../../server/coaching-delivery.js";

type Source={snapshot:CoachingSnapshot;revision:string;updatedAt:string};
type Health={records:NativeSample[];revision:string;updatedAt:string|null};
const clip=(s:string)=>s.slice(0,1200);
const round=(n:number)=>Math.round(n*10)/10;
export function buildScheduledReviews(source:Source,delivery:DeliveryState,health:Health|undefined,now:Date):DeliveryState{
  if(!delivery.settings)return delivery;
  if(!validateCoachingData(source.snapshot))throw new Error("Unsupported coaching snapshot.");
  const settings=delivery.settings,local=deliveryLocalTime(now,settings.timezone),today=local.date;
  const snapshot=source.snapshot;
  const state:AppState={...initialState(),...snapshot.plan,athlete:snapshot.athlete,coaching:snapshot.journal,insights:snapshot.insights,checkIns:snapshot.checkIns,workouts:snapshot.workouts};
  const includedHealth=settings.includeHealth?health:undefined;
  if(includedHealth){
    const cutoff=dateString(civilDay(today)!-35*86400000);
    const h=normalizeNativeHealth({samples:includedHealth.records.filter(s=>s.day>=cutoff&&s.day<=today),queriedAt:includedHealth.updatedAt??now.toISOString()});
    const annotations=new Map(snapshot.healthAnnotations.map(a=>[a.id,a]));
    const existing=new Set(state.workouts.map(w=>w.id));
    if(h.workouts.some(w=>existing.has(w.id)))throw new Error("Conflicting workout identities.");
    state.workouts=[...state.workouts,...h.workouts.map(w=>({...w,...annotations.get(w.id)}))];
    state.dailyMetrics=h.dailyMetrics;state.recoveryMetrics=h.recoveryMetrics;
  }
  if(!validateTrainingState(state))throw new Error("Invalid combined coaching snapshot.");
  const schedule=applyAlternatives(buildSchedule(state.enrollments,state.overrides,state.personalPlans),state.planning,state.personalPlans);
  const due=dueDeliverySlots(delivery,now);
  const existing=new Set(delivery.seenWorkouts.map(x=>x.id));
  const enabledDate=deliveryLocalTime(new Date(delivery.enabledAt!),settings.timezone).date;
  const candidates=settings.postWorkout?recentReportCandidates(state,today).filter(w=>w.date>=enabledDate&&!existing.has(w.id)).slice(0,Math.min(DELIVERY_POLICY.maxWorkoutsPerRun,Math.max(0,DELIVERY_POLICY.maxSeen-existing.size))):[];
  if(!due.kinds.length&&!candidates.length)return appendDeliveryEntries(delivery,[],today);
  const generated=now.toISOString();
  const boundary=settings.includeHealth?includedHealth?
    "Uses the synchronized coaching revision and available Health summaries; no raw tracks or new device readings. Health sync: "+(includedHealth.updatedAt??"no timestamp")+"."
    :"Health summaries were permitted but no cloud Health snapshot was available; activity/recovery coverage may be incomplete."
    :"Uses synchronized coaching data only; Apple Health measurements were not included. Activity/recovery coverage may be incomplete.";
  const common={createdAt:generated,sourceRevision:source.revision,sourceUpdatedAt:source.updatedAt,...(includedHealth?{healthRevision:includedHealth.revision,...(includedHealth.updatedAt?{healthUpdatedAt:includedHealth.updatedAt}:{})}:{})};
  const limitation="Review of available records only; not readiness clearance, a prescription, or approval to change your calendar.";
  const lines=(body:string[])=>[clip(boundary),...body.slice(0,DELIVERY_POLICY.maxLines-2).map(clip),limitation];
  const additions:ReviewEntry[]=[];
  if(due.kinds.length){
    const b=buildCoachingBriefing(state,schedule,today);
    const priorities=b.recommendations.map(r=>r.title+": "+r.recommendation);
    for(const kind of due.kinds){
      const day=kind==="evening"?b.tomorrow:b.today;
      const planned=day.endurance.filter(e=>e.kind==="planned").map(e=>e.title+" · "+(e.minutes===undefined?"duration unknown":round(e.minutes)+" min")+" · "+e.basis);
      const strength=day.strength.filter(s=>s.kind==="planned").map(s=>s.title+" · "+s.bookedMinutes+" min booked");
      const fuel=day.preparations.filter(p=>p.status!=="not-recorded").map(p=>{const e=day.endurance.find(e=>e.id===p.sessionId);return (e?.title??"Session")+": fueling "+(p.status==="needs-review"?"needs review":"saved")+(p.carbsGph===undefined?"":" · "+round(p.carbsGph)+" g/h listed");});
      const tomorrowOrToday=[...planned,...strength,...fuel,...day.unresolvedPlans.map(s=>"Link review: "+s)];
      const body=kind==="weekly"?[...briefingEvidence(b,"weekly").slice(0,8).map(e=>e.label+": "+e.text),"Remaining through "+b.weekEnd+": "+b.remaining.endurance+" endurance, "+b.remaining.strength+" strength bookings.",...priorities]:
        ["Calendar "+day.date+": "+(planned.length+strength.length)+" planned sessions; "+day.endurance.filter(e=>e.kind==="recorded").length+" recorded endurance activities.",...priorities,...tomorrowOrToday,...b.conflicts.slice(0,2).map(r=>r.text),b.checkin?"Today check-in: fatigue "+b.checkin.fatigue+"/5; soreness "+b.checkin.soreness+"/5; stress "+b.checkin.stress+"/5.":"No current subjective check-in in synchronized data.",b.dueCount+" journal follow-ups due."];
      additions.push({...common,id:kind+":"+today,kind,date:today,title:kind==="morning"?"Morning coaching briefing":kind==="evening"?"Tomorrow's training preview":"Friday weekly coaching review",lines:lines(body)});
    }
  }
  for(const w of candidates){
    const r=buildWorkoutReport(state,schedule,w.id,{scanRoutes:false});
    additions.push({...common,id:"workout:"+w.id,kind:"workout",date:w.date,workoutId:w.id,title:("Post-workout review · "+r.title).slice(0,300),
      lines:lines([r.headline,...r.summary.map(f=>f.text),...r.questions.slice(0,3).map(q=>"Follow-up: "+q.text),"Detailed sensor and GPS history are available only in the full app report."])});
  }
  return appendDeliveryEntries(delivery,additions,today);
}
