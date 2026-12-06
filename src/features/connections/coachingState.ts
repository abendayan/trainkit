import type {AppState,Workout,CheckIn} from "../../types";
import type {AthleteState} from "../athlete/model";
import type {InsightsState} from "../insights/model";
import type {CoachingJournal} from "../../coaching/journal";
import {emptyAthlete} from "../athlete/model";
import {emptyInsights} from "../insights/model";
import {emptyJournal} from "../../coaching/journal";
import {initialState,validateTrainingState} from "../../lib/storage";
import {validateWorkoutFeedback} from "../../coaching/feedback";
import {pickWorkoutMetrics} from "../../../server/workout-metrics.js";
import {COACHING_MAX_BYTES,validCoachingSnapshot,validCoachingRemote,validCoachingLocal} from "../../../server/coaching-state.js";

type Annotation=Pick<Workout,"id"|"intent"|"rpe"|"notes"|"benchmark"|"feedback">;
type Summary=Omit<Workout,"track"|"cloudTrack"|"nativeDetailsDisabled"|"segmentReview">;
export interface CoachingSnapshot{
  version:1;
  plan:Pick<AppState,"profile"|"enrollments"|"overrides"|"personalPlans"|"planning">;
  athlete:AthleteState;journal:CoachingJournal;insights:InsightsState;
  checkIns:CheckIn[];workouts:Summary[];healthAnnotations:Annotation[];
}
export interface CoachingRemote{
  version:1;enabled:boolean;generation:string|null;revision:string|null;snapshot:CoachingSnapshot|null;updatedAt:string|null;
}
/** Device-local, atomically saved with AppState. Never included in exported backups. */
export interface CoachingSyncLocal{
  version:1;enabled:boolean;generation:string;revision:string;base:CoachingSnapshot;pendingHealthIds:string[];updatedAt:string;
}
export type ConflictChoice="device"|"cloud";
export interface CoachingConflict{key:string;label:string;reason:string;device:unknown;cloud:unknown}
export interface CoachingMerge{snapshot:CoachingSnapshot;conflicts:CoachingConflict[]}
const shared=(w:Workout)=>w.source==="manual"||w.source==="file";
const health=(w:Workout)=>w.source==="apple-health";
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v)) as T;
const sortId=<T extends {id:string}>(v:T[])=>[...v].sort((a,b)=>a.id.localeCompare(b.id));
function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).filter(([,value])=>value!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,canonical(value)]));
  return v;
}
export const sameCoachingValue=(a:unknown,b:unknown)=>a===b||JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function annotation(w:Workout):Annotation{
  return {id:w.id,intent:w.intent,rpe:w.rpe,notes:w.notes,benchmark:w.benchmark,feedback:w.feedback};
}
const hasAnnotation=(a:Annotation)=>a.intent!=="unspecified"||a.rpe!==undefined||a.notes!==undefined||a.benchmark!==undefined||a.feedback!==undefined;
function summary(w:Workout):Summary{
  return {...annotation(w),sport:w.sport,date:w.date,startDate:w.startDate,durationMin:w.durationMin,distanceKm:w.distanceKm,source:w.source,sourceName:w.sourceName,...pickWorkoutMetrics(w)};
}
function snapshotState(s:CoachingSnapshot):AppState{
  return {...initialState(),...s.plan,athlete:s.athlete,coaching:s.journal,insights:s.insights,checkIns:s.checkIns,workouts:s.workouts};
}
export function validateCoachingData(x:unknown):x is CoachingSnapshot{
  if(!validCoachingSnapshot(x))return false;
  const s=x as CoachingSnapshot;
  return validateTrainingState(snapshotState(s))&&s.healthAnnotations.every(a=>a.feedback===undefined||validateWorkoutFeedback(a.feedback))&&
    new TextEncoder().encode(JSON.stringify(s)).length<=COACHING_MAX_BYTES;
}
export function assertCoachingRemote(x:unknown):CoachingRemote{
  if(!validCoachingRemote(x))throw new Error("Invalid coaching cloud response.");
  const r=x as CoachingRemote;
  if(r.enabled&&!validateCoachingData(r.snapshot))throw new Error("Cloud coaching data is unsupported or invalid. No local changes were made.");
  return r;
}
export function captureCoachingState(state:AppState,includeBaseline=true):CoachingSnapshot{
  const local=includeBaseline?state.coachingSync:undefined,healthWorkouts=state.workouts.filter(health);
  const annotations=new Map((local?.base.healthAnnotations??[]).map(a=>[a.id,a]));
  const pending=new Set(local?.pendingHealthIds??[]);
  for(const w of healthWorkouts){
    const a=annotation(w);
    if(hasAnnotation(a))annotations.set(a.id,a);
    // A freshly imported workout with default fields has not yet received its
    // pending cloud annotation. Do not interpret this as an explicit deletion.
    else if(!pending.has(a.id))annotations.delete(a.id);
  }
  const snapshot:CoachingSnapshot={version:1,plan:{profile:state.profile,enrollments:state.enrollments,overrides:state.overrides,personalPlans:state.personalPlans??[],planning:state.planning},
    athlete:state.athlete??emptyAthlete(),journal:state.coaching??emptyJournal(),insights:state.insights??emptyInsights(),
    checkIns:[...state.checkIns].sort((a,b)=>a.date.localeCompare(b.date)),workouts:sortId(state.workouts.filter(shared).map(summary)),healthAnnotations:sortId([...annotations.values()])};
  const clean=clone(snapshot);
  if(!validateCoachingData(clean))throw new Error("Coaching records exceed the 3 MiB limit or contain unsupported data. Export a backup; sync did not change your records.");
  return clean;
}
export function mergeCoachingState(state:AppState,device:CoachingSnapshot,remote:CoachingSnapshot,base:CoachingSnapshot|undefined,choices:Record<string,ConflictChoice>={}):CoachingMerge{
  if(base&&!validateCoachingData(base))throw new Error("The local coaching baseline is invalid. Pause and review a backup before reconnecting.");
  const before=base??captureCoachingState(initialState()),conflicts:CoachingConflict[]=[];
  function pick<T>(key:string,label:string,l:T,r:T,b:T,forced?:string):T{
    if(sameCoachingValue(l,r))return l;
    if(!forced&&sameCoachingValue(l,b))return r;
    if(!forced&&sameCoachingValue(r,b))return l;
    const choice=Object.hasOwn(choices,key)?choices[key]:undefined;
    if(choice==="device")return l;
    if(choice==="cloud")return r;
    conflicts.push({key,label,reason:forced??"Both versions changed since the last common revision.",device:l,cloud:r});
    return l;
  }
  function records<T>(name:string,l:T[],r:T[],b:T[],keyOf:(x:T)=>string,force?:(id:string,left:T|undefined,right:T|undefined)=>string|undefined){
    const lm=new Map(l.map(x=>[keyOf(x),x])),rm=new Map(r.map(x=>[keyOf(x),x])),bm=new Map(b.map(x=>[keyOf(x),x]));
    const result:T[]=[];
    for(const id of [...new Set([...lm.keys(),...rm.keys(),...bm.keys()])].sort()){
      const a=lm.get(id),c=rm.get(id),chosen=pick(name+":"+id,name+" · "+id,a,c,bm.get(id),force?.(id,a,c));
      if(chosen!==undefined)result.push(chosen);
    }
    return result;
  }
  // Planning history and journal decisions are related to overrides; retain
  // them atomically rather than trying to merge individual undo patches.
  const planning=pick("planning","Plan, calendar and coaching journal",{plan:device.plan,journal:device.journal},{plan:remote.plan,journal:remote.journal},{plan:before.plan,journal:before.journal});
  const pending=new Set(state.coachingSync?.pendingHealthIds??[]),byId=new Map(state.workouts.map(w=>[w.id,w]));
  const result:CoachingSnapshot={version:1,...planning,
    athlete:pick("athlete","Strength, fueling, races and personal context",device.athlete,remote.athlete,before.athlete),
    insights:pick("insights","Workout matches, exclusions and sport details",device.insights,remote.insights,before.insights),
    checkIns:records("Check-in",device.checkIns,remote.checkIns,before.checkIns,c=>c.date),
    workouts:records("Workout",device.workouts,remote.workouts,before.workouts,w=>w.id,(id,l,r)=>{
      const old=byId.get(id);
      if(!old||!(old.track||old.cloudTrack||old.segmentReview)||!l)return undefined;
      if(!r&&base?.workouts.some(w=>w.id===id))return "Cloud deletion would also remove a locally attached recording. Review before removing it.";
      if(r&&(l.sport!==r.sport||l.date!==r.date||l.startDate!==r.startDate))return "The cloud workout identity differs from a locally attached recording. Review before combining these records.";
      return undefined;
    }),
    healthAnnotations:records("Health workout feedback",device.healthAnnotations,remote.healthAnnotations,before.healthAnnotations,a=>a.id,(id,l,r)=>{
      const old=byId.get(id);
      return pending.has(id)&&old&&health(old)&&hasAnnotation(annotation(old))&&!sameCoachingValue(l,r)?"Feedback arrived from another device while this workout was missing locally. Review both versions.":undefined;
    })};
  if(!validateCoachingData(result))throw new Error("The combined coaching data is not valid or exceeds the sync limit. Export a backup before reviewing changes.");
  return {snapshot:result,conflicts};
}
export function applyCoachingState(state:AppState,snapshot:CoachingSnapshot,remote:CoachingRemote):AppState{
  if(!remote.enabled||!remote.generation||!remote.revision||!remote.updatedAt||!validateCoachingData(snapshot)||!sameCoachingValue(snapshot,remote.snapshot))
    throw new Error("Coaching revision does not match the received snapshot.");
  const current=new Map(state.workouts.map(w=>[w.id,w])),annotations=new Map(snapshot.healthAnnotations.map(a=>[a.id,a]));
  const previousAnnotations=new Set(state.coachingSync?.base.healthAnnotations.map(a=>a.id)??[]);
  const other=state.workouts.filter(w=>!shared(w)).map(w=>{
    if(!health(w))return w;
    const a=annotations.get(w.id);
    if(!a&&!previousAnnotations.has(w.id)&&!hasAnnotation(annotation(w)))return w;
    const {intent,rpe,notes,benchmark,feedback}=a??{intent:"unspecified" as const,rpe:undefined,notes:undefined,benchmark:undefined,feedback:undefined};
    return {...w,intent,rpe,notes,benchmark,feedback};
  });
  const workouts=snapshot.workouts.map(w=>{
    const old=current.get(w.id);
    if(old&&!shared(old))throw new Error("A coaching workout identifier conflicts with a local Health recording. No data was changed.");
    // Retain this device's recording and reviewed details only when they
    // belong to the same workout identity. An explicitly accepted identity
    // change detaches the old recording; conflict resolution saved a backup.
    const compatible=old&&old.sport===w.sport&&old.date===w.date&&old.startDate===w.startDate;
    return {...w,track:compatible?old.track:undefined,cloudTrack:compatible?old.cloudTrack:undefined,nativeDetailsDisabled:old?.nativeDetailsDisabled,segmentReview:compatible?old.segmentReview:undefined};
  });
  const present=new Set(other.filter(health).map(w=>w.id));
  const local:CoachingSyncLocal={version:1,enabled:true,generation:remote.generation,revision:remote.revision,updatedAt:remote.updatedAt,base:clone(snapshot),pendingHealthIds:snapshot.healthAnnotations.filter(a=>!present.has(a.id)).map(a=>a.id)};
  const next:AppState={...state,...snapshot.plan,planning:snapshot.plan.planning,personalPlans:snapshot.plan.personalPlans??[],athlete:snapshot.athlete,coaching:snapshot.journal,insights:snapshot.insights,checkIns:snapshot.checkIns,
    workouts:[...other,...workouts],coachingSync:local};
  if(!validCoachingLocal(local)||!validateTrainingState(next))throw new Error("Received coaching data cannot be safely combined with this device. No data was changed.");
  return next;
}
