import {strengthCalendarReview} from "./concurrentTraining";
import type {ConcurrentReview} from "./concurrentTraining";
import type {AppState,CheckIn} from "../types";
import type {AthleteState,StrengthBooking} from "../features/athlete/model";
import {civilDay} from "../lib/planner";

/** User-authored targets and exact recorded setups. No inferred kilograms
 * for bands/bodyweight and no inferred RIR for missing observations. */
export const STRENGTH_POLICY=Object.freeze({version:1,maxGapDays:42,topExposures:2,repIncrement:1,highFatigue:4,maxExercises:30,maxSets:20});
export const resistanceKinds=["bodyweight","external","assistance-kg","band-assist","band-resist","other"] as const;
export type ResistanceKind=typeof resistanceKinds[number];
export interface StrengthResistance {kind:ResistanceKind;kg?:number;count?:number;label?:string}
export interface StrengthSetup {variant:string;resistance:StrengthResistance}
export interface StrengthExercise {
  id:string;name:string;setup:StrengthSetup;measure:"reps"|"seconds";sides:"both"|"per-side";
  targets:number[];rangeMin:number;rangeMax:number;minRir?:number;restSec?:number;
}
export type StrengthEmphasis="upper"|"lower"|"full"|"unknown";
export interface StrengthRoutine {id:string;version:1;revision:number;name:string;notes:string;emphasis?:StrengthEmphasis;exercises:StrengthExercise[]}
export interface StrengthSetResult {
  slot:number;amount?:number;right?:number;rir?:number;rightRir?:number;
  quality:"clean"|"modified"|"stopped";resistance?:StrengthResistance;
}
export interface StrengthExerciseResult {exerciseId:string;setup:StrengthSetup;sets:StrengthSetResult[];notes:string}
export interface StrengthSessionLog {version:1;recordedAt:string;outcome:"full"|"partial";durationMin?:number;sessionRpe?:number;emphasis?:StrengthEmphasis;notes:string;exercises:StrengthExerciseResult[]}
export type ProgressionKind="baseline"|"repeat"|"increase-reps"|"review-resistance"|"review";
export interface StrengthProgressionRecord {
  version:1;exerciseId:string;kind:"increase-reps"|"repeat";sourceBookingIds:string[];
  before:number[];after:number[];reason:string;
}
export interface StrengthSuggestion {
  exerciseId:string;kind:ProgressionKind;targets:number[];reason:string;
  sourceBookingIds:string[];last?:{date:string;bookingId:string;prescribed:StrengthExercise;setup:StrengthSetup;sets:StrengthSetResult[];outcome:StrengthSessionLog["outcome"]};
}
const P=STRENGTH_POLICY,DAY=86400000;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown,max:number,min=0):v is string=>typeof v==="string"&&v.length<=max&&v.trim().length>=min;
const id=(v:unknown):v is string=>str(v,200,1);
const number=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v:unknown,min:number,max:number):v is number=>number(v,min,max)&&Number.isInteger(v);
const optional=(v:unknown,f:(x:unknown)=>boolean)=>v===undefined||f(v);
const choice=(v:unknown,values:readonly string[])=>typeof v==="string"&&values.includes(v);
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
const iso=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x)) as T;
const upper=(measure:StrengthExercise["measure"])=>measure==="seconds"?3600:1000;
export function validateResistance(v:unknown):v is StrengthResistance{
  if(!object(v)||!keys(v,["kind","kg","count","label"])||!choice(v.kind,resistanceKinds))return false;
  if(v.kind==="bodyweight")return v.kg===undefined&&v.count===undefined&&v.label===undefined;
  if(v.kind==="external")return number(v.kg,.01,1000)&&integer(v.count,1,10)&&optional(v.label,x=>str(x,200,1));
  if(v.kind==="assistance-kg")return number(v.kg,.01,1000)&&v.count===undefined&&optional(v.label,x=>str(x,200,1));
  return v.kg===undefined&&v.count===undefined&&str(v.label,200,1);
}
export function validateStrengthSetup(v:unknown):v is StrengthSetup{
  return object(v)&&keys(v,["variant","resistance"])&&str(v.variant,500,1)&&validateResistance(v.resistance);
}
function validTargets(v:unknown,min:number,max:number):v is number[]{
  return Array.isArray(v)&&v.length>=1&&v.length<=P.maxSets&&v.every(x=>integer(x,min,max));
}
export function validateStrengthExercise(v:unknown):v is StrengthExercise{
  if(!object(v)||!keys(v,["id","name","setup","measure","sides","targets","rangeMin","rangeMax","minRir","restSec"])||!id(v.id)||!str(v.name,200,1)||
    !validateStrengthSetup(v.setup)||!choice(v.measure,["reps","seconds"])||!choice(v.sides,["both","per-side"]))return false;
  const max=upper(v.measure as StrengthExercise["measure"]);
  return integer(v.rangeMin,1,max)&&integer(v.rangeMax,v.rangeMin,max)&&validTargets(v.targets,v.rangeMin,v.rangeMax)&&
    (v.measure==="seconds"?v.minRir===undefined:optional(v.minRir,x=>integer(x,0,10)))&&optional(v.restSec,x=>integer(x,0,3600));
}
export function validateStrengthRoutine(v:unknown):v is StrengthRoutine{
  return object(v)&&keys(v,["id","version","revision","name","notes","emphasis","exercises"])&&id(v.id)&&v.version===1&&integer(v.revision,1,1000000)&&
    str(v.name,200,1)&&str(v.notes,4000)&&optional(v.emphasis,x=>choice(x,["upper","lower","full","unknown"]))&&Array.isArray(v.exercises)&&v.exercises.length>=1&&v.exercises.length<=P.maxExercises&&
    v.exercises.every(validateStrengthExercise)&&new Set(v.exercises.map(e=>e.id)).size===v.exercises.length;
}
export function validateStrengthRoutines(v:unknown):v is StrengthRoutine[]{
  return Array.isArray(v)&&v.length<=1000&&v.every(validateStrengthRoutine)&&new Set(v.map(r=>r.id)).size===v.length;
}
function validSet(v:unknown,e:StrengthExercise):v is StrengthSetResult{
  const max=upper(e.measure);
  return object(v)&&keys(v,["slot","amount","right","rir","rightRir","quality","resistance"])&&integer(v.slot,1,P.maxSets)&&optional(v.amount,x=>integer(x,0,max))&&
    choice(v.quality,["clean","modified","stopped"])&&optional(v.resistance,validateResistance)&&
    (e.sides==="both"?v.amount!==undefined&&v.right===undefined&&v.rightRir===undefined:optional(v.right,x=>integer(x,0,max))&&(v.amount!==undefined||v.right!==undefined))&&
    (e.measure==="seconds"?v.rir===undefined&&v.rightRir===undefined:optional(v.rir,x=>v.amount!==undefined&&integer(x,0,10))&&optional(v.rightRir,x=>v.right!==undefined&&integer(x,0,10)))&&
    (v.quality!=="clean"||(v.amount===undefined||Number(v.amount)>0)&&(v.right===undefined||Number(v.right)>0));
}
export function validateStrengthLog(v:unknown,routine:StrengthRoutine):v is StrengthSessionLog{
  if(!object(v)||!keys(v,["version","recordedAt","outcome","durationMin","sessionRpe","emphasis","notes","exercises"])||v.version!==1||!iso(v.recordedAt)||
    !choice(v.outcome,["full","partial"])||!optional(v.durationMin,x=>number(x,1,1440))||!optional(v.sessionRpe,x=>integer(x,0,10))||!optional(v.emphasis,x=>choice(x,["upper","lower","full","unknown"]))||!str(v.notes,4000)||!Array.isArray(v.exercises)||
    !v.exercises.length||v.exercises.length>routine.exercises.length)return false;
  const seen=new Set<string>();let count=0;
  for(const x of v.exercises){
    if(!object(x)||!keys(x,["exerciseId","setup","sets","notes"])||!id(x.exerciseId)||seen.has(x.exerciseId)||!validateStrengthSetup(x.setup)||!str(x.notes,2000)||!Array.isArray(x.sets))return false;
    const e=routine.exercises.find(e=>e.id===x.exerciseId);
    if(!e||!x.sets.length||x.sets.length>P.maxSets||!x.sets.every(s=>validSet(s,e))||new Set(x.sets.map(s=>s.slot)).size!==x.sets.length)return false;
    const sets=x.sets as StrengthSetResult[];
    if(v.outcome==="full"&&e.targets.some((_,i)=>!sets.some(s=>s.slot===i+1&&s.amount!==undefined&&s.quality!=="stopped"&&(e.sides!=="per-side"||s.right!==undefined))))return false;
    seen.add(x.exerciseId);count+=x.sets.length;
  }
  return count>0&&(v.outcome!=="full"||seen.size===routine.exercises.length);
}
export function validateStrengthProgression(v:unknown,routine:StrengthRoutine):v is StrengthProgressionRecord[]{
  return Array.isArray(v)&&v.length<=routine.exercises.length&&v.every(x=>{
    if(!object(x)||!keys(x,["version","exerciseId","kind","sourceBookingIds","before","after","reason"])||x.version!==1||!id(x.exerciseId)||
      !choice(x.kind,["increase-reps","repeat"])||!Array.isArray(x.sourceBookingIds)||!x.sourceBookingIds.length||x.sourceBookingIds.length>2||!x.sourceBookingIds.every(id)||!str(x.reason,1000,1))return false;
    const e=routine.exercises.find(e=>e.id===x.exerciseId);
    return !!e&&validTargets(x.before,e.rangeMin,e.rangeMax)&&validTargets(x.after,e.rangeMin,e.rangeMax)&&x.before.length===e.targets.length&&
      JSON.stringify(x.after)===JSON.stringify(e.targets)&&x.after.every((n,i)=>n>=Number((x.before as number[])[i]));
  })&&new Set(v.map(x=>x.exerciseId)).size===v.length;
}
export function strengthBookingTitle(b:StrengthBooking){return b.routine?.name??"NHS strength foundations";}
export function strengthBookingStatus(b:StrengthBooking){return b.log?b.log.outcome==="full"?"Completed · logged":"Partial · logged":b.status==="done"?"Marked completed":b.status==="skipped"?"Skipped":"Planned";}
export const resistanceLabels:Record<ResistanceKind,string>={bodyweight:"Bodyweight",external:"External weight", "assistance-kg":"Measured assistance", "band-assist":"Band assistance","band-resist":"Band resistance",other:"Other setup"};
export function resistanceText(r:StrengthResistance){
  if(r.kind==="bodyweight")return "Bodyweight";
  if(r.kind==="external")return (r.count===1?"":r.count+" × ")+r.kg+" kg"+(r.label?" · "+r.label:"");
  if(r.kind==="assistance-kg")return r.kg+" kg assistance"+(r.label?" · "+r.label:"");
  return resistanceLabels[r.kind]+": "+(r.label??"");
}
export const setupText=(s:StrengthSetup)=>s.variant+" · "+resistanceText(s.resistance);
const normalized=(v:string)=>v.trim().replace(/\s+/g," ").toLowerCase();
const resistanceEqual=(a:StrengthResistance,b:StrengthResistance)=>a.kind===b.kind&&a.kg===b.kg&&a.count===b.count&&normalized(a.label??"")===normalized(b.label??"");
const setupEqual=(a:StrengthSetup,b:StrengthSetup)=>normalized(a.variant)===normalized(b.variant)&&resistanceEqual(a.resistance,b.resistance);
function comparable(previous:StrengthExercise,e:StrengthExercise,actual:StrengthExerciseResult){
  return previous.id===e.id&&normalized(previous.name)===normalized(e.name)&&previous.measure===e.measure&&previous.sides===e.sides&&
    previous.targets.length===e.targets.length&&previous.rangeMin===e.rangeMin&&previous.rangeMax===e.rangeMax&&previous.minRir===e.minRir&&
    previous.restSec===e.restSec&&setupEqual(previous.setup,e.setup)&&setupEqual(actual.setup,e.setup)&&actual.sets.every(s=>!s.resistance||resistanceEqual(s.resistance,e.setup.resistance));
}
function attained(e:StrengthExercise,set:StrengthSetResult){return e.sides==="per-side"?set.amount===undefined||set.right===undefined?undefined:Math.min(set.amount,set.right):set.amount;}
function reserve(e:StrengthExercise,set:StrengthSetResult){return e.sides==="per-side"?set.rir===undefined||set.rightRir===undefined?undefined:Math.min(set.rir,set.rightRir):set.rir;}
type Exposure={booking:StrengthBooking;prescribed:StrengthExercise;actual?:StrengthExerciseResult};
function exposures(athlete:AthleteState,routineId:string,exerciseId:string,plannedDate:string,today:string):Exposure[]{
  return athlete.strength.filter(b=>b.routine?.id===routineId&&b.log&&b.status==="done"&&b.date<plannedDate&&b.date<=today)
    .flatMap(b=>{const prescribed=b.routine!.exercises.find(e=>e.id===exerciseId);return prescribed?[{booking:b,prescribed,actual:b.log!.exercises.find(e=>e.exerciseId===exerciseId)}]:[];})
    .sort((a,b)=>b.booking.date.localeCompare(a.booking.date)||b.booking.log!.recordedAt.localeCompare(a.booking.log!.recordedAt)||a.booking.id.localeCompare(b.booking.id));
}
const getTodayCheck=(state:AppState,today:string):CheckIn|undefined=>state.checkIns.find(c=>c.date===today);
function qualified(e:StrengthExercise,x:Exposure){
  if(x.booking.log?.outcome!=="full"||!x.actual||!comparable(x.prescribed,e,x.actual)||x.actual.sets.length!==e.targets.length)return;
  const sets=[...x.actual.sets].sort((a,b)=>a.slot-b.slot);
  if(sets.some((s,i)=>s.slot!==i+1||s.quality!=="clean"||attained(e,s)===undefined))return;
  const amounts=sets.map(s=>attained(e,s)!);
  const reserves=sets.map(s=>reserve(e,s));
  if(amounts.some((n,i)=>n<x.prescribed.targets[i]))return;
  if(e.measure==="reps"&&(e.minRir===undefined||reserves.some(n=>n===undefined||n<e.minRir!)))return;
  return {amounts,reserves};
}
/** Pure, conservative progression within a user-authored range. Compare the
 * latest exposure, never cherry-pick an older better set after a difficult one. */
export function suggestStrengthExercise(state:AppState,routine:StrengthRoutine,e:StrengthExercise,plannedDate:string,today:string,calendarReviews?:ConcurrentReview[]):StrengthSuggestion{
  if(civilDay(plannedDate)===null||civilDay(today)===null)throw new Error("Invalid strength date.");
  const history=state.athlete?exposures(state.athlete,routine.id,e.id,plannedDate,today):[],latest=history[0];
  const base={exerciseId:e.id,targets:[...e.targets],sourceBookingIds:latest?[latest.booking.id]:[]};
  const result=(kind:ProgressionKind,reason:string,targets=e.targets,sourceBookingIds=base.sourceBookingIds):StrengthSuggestion=>({
    ...base,kind,reason,targets:[...targets],sourceBookingIds,...(latest?.actual?{last:{date:latest.booking.date,bookingId:latest.booking.id,prescribed:latest.prescribed,setup:latest.actual.setup,sets:latest.actual.sets,outcome:latest.booking.log!.outcome}}:{})
  });
  if(!latest)return result("baseline","No previous logged exposure for this routine exercise. Use your authored baseline; no increase inferred.");
  const check=getTodayCheck(state,today);
  if(check&&(check.illness===true||(check.pain??0)>0||check.fatigue>=P.highFatigue))return result("review","Today's reported recovery context needs review before progressing. No increase suggested.");
  if(civilDay(plannedDate)!-civilDay(latest.booking.date)!>P.maxGapDays*DAY)return result("review","More than 42 days since the latest logged exposure at booking time. Review the starting workload.");
  if(history[1]?.booking.date===latest.booking.date)return result("review","Multiple exposures on the latest date; the order is not established. Review manually.");
  if(!latest.actual||!comparable(latest.prescribed,e,latest.actual))return result("review","The latest exercise setup, prescription or recorded set resistance differs, or the exercise was not logged. No equivalence assumed.");
  const q=qualified(e,latest);
  if(!q)return result("review","Latest session did not establish clean completion at the prescribed work and reserve. Repeat or adjust the target manually; missing reserve is not zero.");
  // Never exceed the athlete's range, or promote an unverified target. Known
  // achieved values can be repeated; only one new repetition is suggested.
  if(q.amounts.some((n,i)=>n<e.targets[i]))return result("review","The latest clean work is below at least one current target. Review before increasing.");
  const reviews=calendarReviews??strengthCalendarReview(state,routine,plannedDate,today);
  if(reviews.length)return result("review","Review combined endurance and strength demands before increasing targets. "+reviews[0].text);
  const achieved=q.amounts.map(n=>Math.min(n,e.rangeMax));
  if(e.measure==="seconds")return result("repeat","Repeat verified hold times within your range. No extra hold time is inferred from repetition reserve.",achieved);
  const previous=history[1];
  const previousQualified=previous&&previous.booking.date!==latest.booking.date&&history[2]?.booking.date!==previous.booking.date&&civilDay(latest.booking.date)!-civilDay(previous.booking.date)!<=P.maxGapDays*DAY?qualified(e,previous):undefined;
  if(achieved.every(n=>n===e.rangeMax)){
    if(previousQualified?.amounts.every(n=>n>=e.rangeMax))return result("review-resistance","Two separate clean top-of-range exposures with reported reserve. Review a harder variation or smaller available resistance increment; no load or band change is prescribed.",achieved,[latest.booking.id,previous!.booking.id]);
    return result("repeat","Top of your range reached with reserve. Confirm it on another comparable day before reviewing a harder setup.",achieved);
  }
  const candidates=achieved.map((n,i)=>({n,i,rir:q.reserves[i]!})).filter(x=>x.n<e.rangeMax&&x.rir>=e.minRir!+1).sort((a,b)=>a.n-b.n||b.rir-a.rir||a.i-b.i);
  if(candidates.length){
    const next=[...achieved];next[candidates[0].i]+=P.repIncrement;
    return result("increase-reps","Repeat the clean achieved work and add one repetition to a set with at least one extra reported rep in reserve. Match the weaker side for unilateral work. Stop at the intended reserve.",next);
  }
  return result("repeat","Repeat clean achieved work within your range; the reported reserve does not support an additional rep.",achieved);
}
export function strengthSuggestions(state:AppState,routine:StrengthRoutine,date:string,today:string){
  const calendarReviews=strengthCalendarReview(state,routine,date,today);
  return routine.exercises.map(e=>suggestStrengthExercise(state,routine,e,date,today,calendarReviews));
}
export function saveStrengthRoutine(athlete:AthleteState,draft:StrengthRoutine):AthleteState{
  const existing=athlete.strengthRoutines?.find(r=>r.id===draft.id);
  if(existing&&existing.revision!==draft.revision)throw new Error("The routine changed. Reopen it before saving.");
  const next:StrengthRoutine={...clone(draft),revision:existing?existing.revision+1:1};
  if(!validateStrengthRoutine(next))throw new Error("Review exercise names, setup, target ranges, sets and reserve.");
  const routines=[...(athlete.strengthRoutines??[]).filter(r=>r.id!==next.id),next];
  if(!validateStrengthRoutines(routines))throw new Error("Routine limit reached.");
  return {...athlete,strengthRoutines:routines};
}
export function scheduleStrengthRoutine(state:AppState,athlete:AthleteState,routineId:string,date:string,durationMin:number,today:string,approved:StrengthSuggestion[]=[],expectedRevision?:number):AthleteState{
  if(civilDay(date)===null||!number(durationMin,1,1440))throw new Error("Choose a valid date and booking duration.");
  const routine=athlete.strengthRoutines?.find(r=>r.id===routineId);
  if(!routine||!validateStrengthRoutine(routine)||expectedRevision!==undefined&&routine.revision!==expectedRevision)throw new Error("The routine changed or is unavailable. Review the current routine.");
  // Past booking is allowed for logging; targets then remain historical
  // baseline unless explicitly generated for that date from earlier records.
  const suggestions=strengthSuggestions({...state,athlete},routine,date,today),snapshot=clone(routine),progression:StrengthProgressionRecord[]=[];
  if(new Set(approved.map(s=>s.exerciseId)).size!==approved.length)throw new Error("Duplicate progression selection.");
  if(date<today&&approved.length)throw new Error("Do not retroactively apply new progression targets to a past booking.");
  for(const shown of approved){
    const key=shown.exerciseId,s=suggestions.find(x=>x.exerciseId===key&&JSON.stringify(x)===JSON.stringify(shown)),e=snapshot.exercises.find(x=>x.id===key);
    if(!s||!e||(s.kind!=="increase-reps"&&s.kind!=="repeat"&&s.kind!=="review-resistance")||JSON.stringify(s.targets)===JSON.stringify(e.targets))throw new Error("A selected progression is no longer available. Review the targets again.");
    progression.push({version:1,exerciseId:key,kind:s.kind==="increase-reps"?"increase-reps":"repeat",sourceBookingIds:[...s.sourceBookingIds],before:[...e.targets],after:[...s.targets],reason:s.reason});
    e.targets=[...s.targets];
  }
  const booking:StrengthBooking={id:crypto.randomUUID(),date,durationMin,status:"planned",routineId:"custom-strength",routine:snapshot,...(progression.length?{progression}:{})};
  if(!validateStrengthRoutine(snapshot)||!validateStrengthProgression(progression,snapshot))throw new Error("Invalid target snapshot.");
  return {...athlete,strength:[...athlete.strength,booking]};
}
export function recordStrengthLog(athlete:AthleteState,bookingId:string,expected:StrengthSessionLog|undefined,input:Omit<StrengthSessionLog,"version"|"recordedAt">,today:string,now=new Date()):AthleteState{
  const b=athlete.strength.find(x=>x.id===bookingId);
  if(!b?.routine||b.log!==expected||b.date>today||civilDay(today)===null||b.status==="skipped")throw new Error("This booking changed, was skipped, or is dated in the future.");
  const log:StrengthSessionLog={...clone(input),version:1,recordedAt:now.toISOString()};
  if(!validateStrengthLog(log,b.routine))throw new Error("Enter actual set values. Full completion needs all prescribed sets and both sides; select partial for incomplete work.");
  return {...athlete,strength:athlete.strength.map(x=>x.id===bookingId?{...x,log,status:"done"}:x)};
}
export function removeStrengthLog(athlete:AthleteState,bookingId:string):AthleteState{
  return {...athlete,strength:athlete.strength.map(b=>b.id===bookingId&&b.log?{...b,log:undefined,status:"planned"}:b)};
}
export function strengthHistory(athlete:AthleteState,routineId:string,exerciseId:string,today:string){
  return exposures(athlete,routineId,exerciseId,"2200-12-31",today).slice(0,20);
}

/** Counts recorded work, not planned sets or an estimated strength load.
 * A per-side slot is one recorded set entry, even if both sides are present. */
export function strengthRecordedSummary(athlete:AthleteState|undefined,start:string,end:string){
  const rows=(athlete?.strength??[]).filter(b=>b.date>=start&&b.date<=end&&b.status==="done"&&b.log);
  const actual=rows.filter(b=>b.log!.durationMin!==undefined);
  return {logged:rows.length,full:rows.filter(b=>b.log!.outcome==="full").length,partial:rows.filter(b=>b.log!.outcome==="partial").length,
    actualDurationCount:actual.length,actualMinutes:actual.reduce((n,b)=>n+b.log!.durationMin!,0),
    recordedSets:rows.reduce((n,b)=>n+b.log!.exercises.reduce((s,e)=>s+e.sets.length,0),0)};
}
