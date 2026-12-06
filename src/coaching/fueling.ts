import type {AppState,ScheduledSession,Sport,Workout} from "../types";
import type {AthleteState,FuelEntry} from "../features/athlete/model";
import {civilDay,dateString} from "../lib/planner";
import {completionIndex} from "../lib/sessionCompletion";
import {validateWorkoutFeedback} from "./feedback";
import {effectivePrescription} from "../features/insights/model";

/** During-workout reference guidance, not an individualized prescription. */
export const FUEL_POLICY=Object.freeze({version:1,maxItems:100,maxOccurrences:240,historyDays:90,maxHistory:8,durationTolerance:.25});
const P=FUEL_POLICY;
export const FUEL_SOURCES={
  carbs:"https://www.ausport.gov.au/ais/nutrition/supplements/group_a/sports-foods2/sports-gels",
  hydration:"https://pubmed.ncbi.nlm.nih.gov/28985128/",
  endurance:"https://pubmed.ncbi.nlm.nih.gov/21660838/"
} as const;
export type FuelPhase="before"|"during"|"after";
export interface FuelItem {
  id:string;name:string;phase:FuelPhase;quantity:number;
  /** Values per entered serving. Zero means explicitly none; missing is unknown. */
  carbsG?:number;fluidMl?:number;sodiumMg?:number;
  minute?:number;repeat?:{count:number;everyMin:number};
}
export interface FuelDetail {
  version:1;sport:Sport;items:FuelItem[];
  /** Actual coverage is an explicit athlete report, never derived from entries. */
  completeCarbs?:boolean;completeFluid?:boolean;completeSodium?:boolean;
  /** Athlete-entered planned rates; not assigned by the app. */
  carbTargetGph?:number;fluidTargetMlph?:number;
  sourceKey?:string;
}
export type FuelDraft={durationMin:number;items:FuelItem[];completeCarbs?:boolean;completeFluid?:boolean;completeSodium?:boolean;
  carbTargetGph?:number;fluidTargetMlph?:number;tolerance?:number;notes:string};
export type FuelSubject={kind:"plan";id:string}|{kind:"actual";id:string};
type Nutrient="carbsG"|"fluidMl"|"sodiumMg";
const fields:Nutrient[]=["carbsG","fluidMl","sodiumMg"];
const coverageKeys={carbsG:"completeCarbs",fluidMl:"completeFluid",sodiumMg:"completeSodium"} as const;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const integer=(x:unknown,min:number,max:number)=>number(x,min,max)&&Number.isInteger(x);
const str=(x:unknown,max:number,min=0):x is string=>typeof x==="string"&&x.length<=max&&x.trim().length>=min;
const one=(x:unknown,values:readonly string[])=>typeof x==="string"&&values.includes(x);
const keys=(x:Record<string,unknown>,allowed:string[])=>Object.keys(x).every(k=>allowed.includes(k));
const opt=(x:unknown,f:(v:unknown)=>boolean)=>x===undefined||f(x);
const round=(n:number)=>Math.round(n*100)/100;
const fb=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;

export function fuelGuidance(durationMin:number|undefined){
  if(!number(durationMin,1,10080))return {kind:"unknown" as const,text:"Enter an expected workout duration to see general during-exercise guidance."};
  if(durationMin<45)return {kind:"brief" as const,text:"During brief exercise, carbohydrate intake during the activity is generally unnecessary. Pre-session food and individual needs still matter."};
  if(durationMin<60)return {kind:"short" as const,text:"For sustained high-intensity efforts around 45–75 minutes, small carbohydrate amounts can be useful; easy sessions may not need them."};
  if(durationMin<=75)return {kind:"overlap" as const,min:30,max:60,text:"The general guidelines overlap at 60–75 minutes: small amounts for sustained high-intensity exercise, or 30–60 g/h for endurance work. Choose according to the session, goals and tolerance."};
  if(durationMin<=150)return {kind:"endurance" as const,min:30,max:60,text:"General endurance reference: 30–60 g/h during 1–2.5 hours. Practice a tolerable approach; this is not a mandatory minimum."};
  return {kind:"prolonged" as const,max:90,text:"For prolonged endurance events beyond about 2.5–3 hours, higher intakes up to 90 g/h may be useful when practiced. At higher rates, multiple transportable carbohydrate sources and gut tolerance matter. Do not jump straight to the upper reference."};
}
export const fuelSourceKey=(s:ScheduledSession)=>JSON.stringify([s.sport,s.title,s.templateId,s.distanceKm??null,s.durationMin??null,s.substitutionSource??null,s.prescription??null,s.sourceUrl]);
const occurrences=(item:FuelItem)=>item.repeat?.count??1;
function validItem(x:unknown,kind:FuelEntry["kind"],duration:number):x is FuelItem{
  if(!obj(x)||!keys(x,["id","name","phase","quantity","carbsG","fluidMl","sodiumMg","minute","repeat"])||
    !str(x.id,200,1)||!str(x.name,300,1)||!one(x.phase,["before","during","after"])||!number(x.quantity,.001,1000)||
    !opt(x.carbsG,v=>number(v,0,3000))||!opt(x.fluidMl,v=>number(v,0,30000))||!opt(x.sodiumMg,v=>number(v,0,30000))||
    !opt(x.minute,v=>x.phase==="during"&&number(v,0,duration)))return false;
  if(x.repeat!==undefined){
    if(kind!=="plan"||x.phase!=="during"||!obj(x.repeat)||!keys(x.repeat,["count","everyMin"])||!integer(x.repeat.count,2,P.maxOccurrences)||
      !number(x.repeat.everyMin,1,10080)||typeof x.minute!=="number"||
      x.minute+(Number(x.repeat.count)-1)*x.repeat.everyMin>duration)return false;
  }
  return true;
}
export function validFuelDetail(entry:Record<string,unknown>):boolean{
  const d=entry.detail,kind=entry.kind,duration=entry.durationMin;
  if(!obj(d)||!keys(d,["version","sport","items","completeCarbs","completeFluid","completeSodium","carbTargetGph","fluidTargetMlph","sourceKey"])||
    d.version!==1||!one(d.sport,["run","bike","swim"])||!number(duration,1,10080)||
    (kind!=="plan"&&kind!=="actual")||!Array.isArray(d.items)||d.items.length>P.maxItems||
    !d.items.every(x=>validItem(x,kind,duration))||new Set(d.items.map(x=>x.id)).size!==d.items.length||
    d.items.reduce((n,x)=>n+occurrences(x),0)>P.maxOccurrences||
    entry.carbsG!==undefined||entry.fluidMl!==undefined)return false;
  if(kind==="plan"){
    if(!str(entry.sessionId,500,1)||entry.workoutId!==undefined||entry.tolerance!==undefined||
       !str(d.sourceKey,100000,1)||!opt(d.carbTargetGph,x=>number(x,0,150))||!opt(d.fluidTargetMlph,x=>number(x,0,3000))||
       ["completeCarbs","completeFluid","completeSodium"].some(k=>d[k]!==undefined))return false;
    if(!d.items.length&&d.carbTargetGph===undefined&&d.fluidTargetMlph===undefined&&!String(entry.notes??"").trim())return false;
  }else{
    if(!str(entry.workoutId,200,1)||entry.sessionId!==undefined||d.sourceKey!==undefined||
       d.carbTargetGph!==undefined||d.fluidTargetMlph!==undefined)return false;
    for(const k of fields){
      const flag=d[coverageKeys[k]];
      if(typeof flag!=="boolean"||flag&&d.items.some(i=>i.phase==="during"&&i[k]===undefined))return false;
    }
    if(!d.items.length&&!fields.some(k=>d[coverageKeys[k]]===true)&&entry.tolerance===undefined&&!String(entry.notes??"").trim())return false;
  }
  const items=d.items as FuelItem[];
  // Bound expanded sums as well as individual label values. These are
  // storage/validation limits, not recommendations or safe-intake thresholds.
  return fields.every(k=>items.reduce((n,i)=>n+(i[k]??0)*i.quantity*occurrences(i),0)<=(k==="carbsG"?3000:30000));
}
export function validFuelDetailUniqueness(entries:unknown):boolean{
  if(!Array.isArray(entries))return false;
  const ids=new Set<string>();
  for(const e of entries){
    if(!e?.detail)continue;
    const key=e.kind+":"+(e.kind==="plan"?e.sessionId:e.workoutId);
    if(ids.has(key))return false;ids.add(key);
  }
  return true;
}
export function structuredFuel(entries:FuelEntry[],subject:FuelSubject){
  return entries.find(e=>!!e.detail&&e.kind===subject.kind&&(subject.kind==="plan"?e.sessionId===subject.id:e.workoutId===subject.id));
}
export function canPlanFuel(state:AppState,session:ScheduledSession,today:string){
  return session.date>=today&&!session.beforeContinuation&&session.status==="planned"&&completionIndex(state,[session],today).get(session.id)?.kind==="planned";
}
export function saveStructuredFuel(state:AppState,athlete:AthleteState,schedule:ScheduledSession[],subject:FuelSubject,draft:FuelDraft,expected:FuelEntry|undefined,today:string):AthleteState{
  if(civilDay(today)===null||!number(draft.durationMin,1,10080))throw new Error("Choose a valid workout duration.");
  if(structuredFuel(athlete.fuel,subject)!==expected)throw new Error("The fueling record changed. Reopen it before saving.");
  let entry:FuelEntry;
  const items=JSON.parse(JSON.stringify(draft.items)) as FuelItem[];
  if(subject.kind==="plan"){
    const s=schedule.find(x=>x.id===subject.id);
    if(!s||!canPlanFuel(state,s,today))throw new Error("Choose an upcoming, uncompleted plan session.");
    entry={id:expected?.id??crypto.randomUUID(),kind:"plan",date:s.date,sessionId:s.id,durationMin:draft.durationMin,foods:"Structured fueling plan",notes:draft.notes,
      detail:{version:1,sport:s.sport,sourceKey:fuelSourceKey(s),items,...(draft.carbTargetGph===undefined?{}:{carbTargetGph:draft.carbTargetGph}),...(draft.fluidTargetMlph===undefined?{}:{fluidTargetMlph:draft.fluidTargetMlph})}};
  }else{
    const w=state.workouts.find(x=>x.id===subject.id);
    if(!w||w.date>today||state.insights?.excludedWorkoutIds.includes(w.id)||!number(w.durationMin,1,10080))throw new Error("Choose an included recorded workout.");
    entry={id:expected?.id??crypto.randomUUID(),kind:"actual",date:w.date,workoutId:w.id,durationMin:w.durationMin,foods:"Structured actual intake",notes:draft.notes,
      ...(draft.tolerance===undefined?{}:{tolerance:draft.tolerance}),
      detail:{version:1,sport:w.sport,items,completeCarbs:!!draft.completeCarbs,completeFluid:!!draft.completeFluid,completeSodium:!!draft.completeSodium}};
  }
  if(!str(entry.notes,10000)||!opt(entry.tolerance,x=>integer(x,1,5))||!validFuelDetail(entry as unknown as Record<string,unknown>))throw new Error("Review item quantities, timing, values, and coverage. Repeated timings must fit the duration; complete actual totals need every during-workout value.");
  const fuel=[...athlete.fuel.filter(e=>e.id!==entry.id),entry];
  if(fuel.length>10000||!validFuelDetailUniqueness(fuel))throw new Error("Fueling record limit reached.");
  return {...athlete,fuel};
}
export type FuelMeasure={known?:number;complete:boolean;knownItems:number;items:number;perHour?:number};
export interface FuelTotals {carbsG:FuelMeasure;fluidMl:FuelMeasure;sodiumMg:FuelMeasure}
export function fuelTotals(entry:FuelEntry,phase:FuelPhase="during",duration=entry.durationMin):FuelTotals{
  if(!entry.detail)return {carbsG:{complete:false,knownItems:0,items:0},fluidMl:{complete:false,knownItems:0,items:0},sodiumMg:{complete:false,knownItems:0,items:0}};
  const d=entry.detail,items=d.items.filter(i=>i.phase===phase);
  const value=(key:Nutrient):FuelMeasure=>{
    const knownItems=items.filter(x=>x[key]!==undefined);
    const complete=entry.kind==="plan"?items.length>0&&knownItems.length===items.length:
      phase==="during"&&d[coverageKeys[key]]===true&&knownItems.length===items.length;
    const known=knownItems.length?round(knownItems.reduce((n,i)=>n+i[key]!*i.quantity*occurrences(i),0)):complete?0:undefined;
    const timingFits=items.every(i=>i.minute===undefined||i.minute+(occurrences(i)-1)*(i.repeat?.everyMin??0)<=(duration??-1));
    return {known,complete,knownItems:knownItems.length,items:items.length,
      ...(phase==="during"&&complete&&known!==undefined&&number(duration,1,10080)&&timingFits?{perHour:round(known*60/duration)}:{})};
  };
  return {carbsG:value("carbsG"),fluidMl:value("fluidMl"),sodiumMg:value("sodiumMg")};
}
export function itemDescription(i:FuelItem){
  return i.phase+" · "+i.name+" × "+i.quantity+(i.minute===undefined?"":" at "+i.minute+" min")+
    (i.repeat?" (repeat every "+i.repeat.everyMin+" min, "+i.repeat.count+" occasions)":"")+
    (i.carbsG===undefined?"":"; "+i.carbsG+" g carbohydrate/serving")+(i.fluidMl===undefined?"":"; "+i.fluidMl+" ml/serving")+(i.sodiumMg===undefined?"":"; "+i.sodiumMg+" mg sodium/serving");
}
export function fuelPlanCurrent(entry:FuelEntry,session:ScheduledSession){
  return entry.detail?.sourceKey===fuelSourceKey(session)&&entry.detail.sport===session.sport;
}
export function fuelPlanCalendarText(entry:FuelEntry,session:ScheduledSession){
  if(!entry.detail)return "";
  if(!fuelPlanCurrent(entry,session))return "Saved structured fueling plan needs review: the source workout changed. Open Trainkit before using it.";
  const d=entry.detail,t=fuelTotals(entry);
  return ["Personal fueling plan (not actual intake) · "+entry.durationMin+" min estimate",
    ...(d.carbTargetGph===undefined?[]:["Your carbohydrate target: "+d.carbTargetGph+" g/h"]),
    ...(d.fluidTargetMlph===undefined?[]:["Your fluid planning rate: "+d.fluidTargetMlph+" ml/h"]),
    ...(t.carbsG.known===undefined?[]:["During-workout carbohydrate: "+t.carbsG.known+" g"+(t.carbsG.complete?"":" known; partial")]),
    ...(t.fluidMl.known===undefined?[]:["During-workout fluid: "+t.fluidMl.known+" ml"+(t.fluidMl.complete?"":" known; partial")]),
    ...d.items.map(itemDescription),entry.notes].filter(Boolean).join("\n");
}
export interface FuelHistoryRow {
  workout:Workout;entry:FuelEntry;totals:FuelTotals;energy?:string;gut?:string;
  supported:boolean;concern:boolean;
}
export function comparableFuelHistory(state:AppState,sport:Sport,duration:number|undefined,intent:Workout["intent"]|undefined,asOf:string,excludeId?:string):FuelHistoryRow[]{
  const stamp=civilDay(asOf);
  if(stamp===null||!number(duration,1,10080)||!intent||intent==="unspecified")return [];
  const cutoff=dateString(stamp-P.historyDays*86400000),ignored=new Set(state.insights?.excludedWorkoutIds??[]);
  const entries=state.athlete?.fuel??[],records=new Map(entries.filter(e=>e.kind==="actual"&&e.detail).map(e=>[e.workoutId,e]));
  const seen=new Set<string>();
  return state.workouts.filter(w=>w.id!==excludeId&&w.sport===sport&&w.intent===intent&&w.date>=cutoff&&w.date<asOf&&!ignored.has(w.id)&&!seen.has(w.id)&&
    Math.abs(w.durationMin-duration)<=duration*P.durationTolerance&&records.get(w.id)?.date===w.date&&records.get(w.id)?.detail?.sport===w.sport&&!!seen.add(w.id))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,P.maxHistory).map(w=>{
      const entry=records.get(w.id)!,totals=fuelTotals(entry,"during",w.durationMin),f=fb(w);
      const concern=f?.energy==="dipped"||f?.energy==="low-throughout"||f?.gut==="mild-issues"||f?.gut==="significant-issues"||(entry.tolerance!==undefined&&entry.tolerance<=2);
      const supported=entry.date===w.date&&entry.detail?.sport===w.sport&&totals.carbsG.perHour!==undefined&&f?.energy==="stable"&&
        (f.gut==="no-issues"||f.gut===undefined&&entry.tolerance!==undefined&&entry.tolerance>=4)&&!concern&&(entry.tolerance===undefined||entry.tolerance>=4);
      return {workout:w,entry,totals,energy:f?.energy,gut:f?.gut,supported,concern};
    });
}
export function sessionFuelIntent(state:AppState,s:ScheduledSession):Workout["intent"]|undefined{
  const p=effectivePrescription(state,s)?.prescription??s.prescription;
  const explicit=state.planning?.sessionEffort?.[s.id];
  if(explicit&&explicit!=="unknown")return explicit;
  if(p&&(["threshold","marathon-pace","vo2max","intervals","race","strides"].includes(p.purpose)||p.blocks.some(b=>b.role==="quality")))return "hard";
  if(p&&["easy","recovery","aerobic","run-walk"].includes(p.purpose))return "easy";
  return undefined; // long runs or unknown purposes are not automatically easy/hard
}
export function fuelComparisonSession(state:AppState,schedule:ScheduledSession[],w:Workout){
  const match=state.insights?.matches.find(m=>m.workoutId===w.id);
  const session=match?schedule.find(s=>s.id===match.sessionId):undefined;
  return session&&session.sport===w.sport&&!session.beforeContinuation&&completionIndex(state,[session],w.date).get(session.id)?.kind==="linked-full"?session:undefined;
}
export function fuelReview(state:AppState,w:Workout,session?:ScheduledSession){
  const entries=state.athlete?.fuel??[],actual=structuredFuel(entries,{kind:"actual",id:w.id});
  // All consumers must use the same accepted-match validation, including
  // reports that pass a candidate session rather than a prevalidated link.
  const matched=session?fuelComparisonSession(state,[session],w):undefined;
  const plan=matched?structuredFuel(entries,{kind:"plan",id:matched.id}):undefined;
  const validActual=!!actual&&actual.date===w.date&&actual.detail?.sport===w.sport;
  const totals=validActual?fuelTotals(actual!,"during",w.durationMin):undefined;
  const currentPlan=!!plan&&!!matched&&fuelPlanCurrent(plan,matched);
  const legacy=entries.filter(e=>!e.detail&&e.kind==="actual"&&e.workoutId===w.id);
  const f=fb(w),concern=f?.energy==="dipped"||f?.energy==="low-throughout"||f?.gut==="mild-issues"||f?.gut==="significant-issues"||(validActual&&actual?.tolerance!==undefined&&actual.tolerance<=2);
  return {actual,plan,totals,validActual,currentPlan,legacy,concern,energy:f?.energy,gut:f?.gut,
    comparison:validActual&&currentPlan&&totals?.carbsG.perHour!==undefined&&plan!.detail!.carbTargetGph!==undefined?
      {actualGph:totals.carbsG.perHour,targetGph:plan!.detail!.carbTargetGph,difference:round(totals.carbsG.perHour-plan!.detail!.carbTargetGph)}:undefined,
    fluidComparison:validActual&&currentPlan&&totals?.fluidMl.perHour!==undefined&&plan!.detail!.fluidTargetMlph!==undefined?
      {actualMlph:totals.fluidMl.perHour,targetMlph:plan!.detail!.fluidTargetMlph,difference:round(totals.fluidMl.perHour-plan!.detail!.fluidTargetMlph)}:undefined};
}
