import {coachingExact,coachingDate,coachingId,coachingToken} from "./coaching-state.js";
import {validPushState} from "./coaching-push-state.js";

export const DELIVERY_POLICY=Object.freeze({version:1,maxBytes:256*1024,maxEntries:30,maxLines:16,maxSeen:1000,workoutDays:3,maxWorkoutsPerRun:3});
export const SLOT_KINDS=["morning","evening","weekly"];
export const REVIEW_KINDS=[...SLOT_KINDS,"workout"];
/** @param {unknown} value @returns {value is string} */
export function validTimezone(value){
  if(typeof value!=="string"||!value||value.length>80)return false;
  try{new Intl.DateTimeFormat("en",{timeZone:value});return true;}catch{return false;}
}
/** @param {unknown} value @returns {value is string|null} */
const clock=value=>value===null||typeof value==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
/** @param {unknown} value @returns {value is string} */
const iso=value=>typeof value==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
/** @typedef {{timezone:string,morning:string|null,evening:string|null,weekly:string|null,postWorkout:boolean,includeHealth:boolean}} DeliverySettings */
/** @typedef {{id:string,kind:"morning"|"evening"|"weekly"|"workout",date:string,createdAt:string,sourceRevision:string,sourceUpdatedAt:string,healthRevision?:string,healthUpdatedAt?:string,title:string,lines:string[],workoutId?:string}} ReviewEntry */
/** @typedef {{version:1,revision:string,settings:DeliverySettings|null,enabledAt:string|null,lastSlots:Record<string,string>,seenWorkouts:{id:string,date:string}[],entries:ReviewEntry[],push?:import("./coaching-push-state.js").PushState}} DeliveryState */
/** @param {unknown} v @returns {v is DeliverySettings} */
export function validDeliverySettings(v){
  return coachingExact(v,["timezone","morning","evening","weekly","postWorkout","includeHealth"])&&validTimezone(v.timezone)&&
    clock(v.morning)&&clock(v.evening)&&clock(v.weekly)&&typeof v.postWorkout==="boolean"&&typeof v.includeHealth==="boolean"&&
    (v.morning!==null||v.evening!==null||v.weekly!==null||v.postWorkout);
}
/** @param {unknown} v @returns {v is ReviewEntry} */
export function validReviewEntry(v){
  return coachingExact(v,["id","kind","date","createdAt","sourceRevision","sourceUpdatedAt","healthRevision","healthUpdatedAt","title","lines","workoutId"])&&
    typeof v.id==="string"&&v.id.length>0&&v.id.length<=240&&REVIEW_KINDS.includes(v.kind)&&coachingDate(v.date)&&iso(v.createdAt)&&
    coachingToken(v.sourceRevision)&&iso(v.sourceUpdatedAt)&&
    (v.healthRevision===undefined||coachingToken(v.healthRevision))&&(v.healthUpdatedAt===undefined||iso(v.healthUpdatedAt))&&
    typeof v.title==="string"&&v.title.length>0&&v.title.length<=300&&Array.isArray(v.lines)&&v.lines.length<=DELIVERY_POLICY.maxLines&&
    v.lines.every(x=>typeof x==="string"&&x.length>0&&x.length<=1200)&&
    (v.kind==="workout"?coachingId(v.workoutId)&&v.id==="workout:"+v.workoutId:v.workoutId===undefined&&v.id===v.kind+":"+v.date);
}
/** @param {unknown} v @returns {v is DeliveryState} */
export function validDeliveryState(v){
  if(!coachingExact(v,["version","revision","settings","enabledAt","lastSlots","seenWorkouts","entries","push"])||v.version!==1||!coachingToken(v.revision)||
    !coachingExact(v.lastSlots,SLOT_KINDS)||!Object.values(v.lastSlots).every(coachingDate)||
    !Array.isArray(v.seenWorkouts)||v.seenWorkouts.length>DELIVERY_POLICY.maxSeen||
    !v.seenWorkouts.every(x=>coachingExact(x,["id","date"])&&coachingId(x.id)&&coachingDate(x.date))||
    new Set(v.seenWorkouts.map(x=>x.id)).size!==v.seenWorkouts.length||
    !Array.isArray(v.entries)||v.entries.length>DELIVERY_POLICY.maxEntries||!v.entries.every(validReviewEntry)||new Set(v.entries.map(x=>x.id)).size!==v.entries.length)return false;
  if(v.settings===null){if(v.enabledAt!==null||v.entries.length||v.seenWorkouts.length||Object.keys(v.lastSlots).length||v.push!==undefined)return false;}
  else if(!validDeliverySettings(v.settings)||!iso(v.enabledAt)||v.push!==undefined&&!validPushState(v.push))return false;
  return new TextEncoder().encode(JSON.stringify(v)).length<=DELIVERY_POLICY.maxBytes;
}
/** Civil time is calculated in the athlete's chosen IANA timezone, including DST.
 * @param {Date} now @param {string} timezone */
export function deliveryLocalTime(now,timezone){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  const date=p.year+"-"+p.month+"-"+p.day;
  return {date,time:p.hour+":"+p.minute,weekday:new Date(date+"T12:00:00Z").getUTCDay()};
}
/** @param {DeliveryState} delivery @param {Date} now @returns {{date:string,kinds:("morning"|"evening"|"weekly")[]}} */
export function dueDeliverySlots(delivery,now){
  if(!delivery.settings)return {date:"",kinds:[]};
  const settings=delivery.settings,local=deliveryLocalTime(now,settings.timezone);
  /** @type {("morning"|"evening"|"weekly")[]} */
  const kinds=[];
  for(const kind of /** @type {const} */(["morning","evening","weekly"])){
    const time=settings[kind];
    // Never regenerate on the same or an earlier civil day, including clock
    // rollback, a repeated DST hour or a westward timezone change.
    if(time!==null&&local.time>=time&&(!delivery.lastSlots[kind]||delivery.lastSlots[kind]<local.date)&&(kind!=="weekly"||local.weekday===5))kinds.push(kind);
  }
  return {date:local.date,kinds};
}
/** @param {DeliveryState} delivery @param {ReviewEntry[]} additions @param {string} today @returns {DeliveryState} */
export function appendDeliveryEntries(delivery,additions,today){
  if(!delivery.settings)return delivery;
  const cutoff=new Date(Date.parse(today+"T00:00:00Z")-(DELIVERY_POLICY.workoutDays-1)*86400000).toISOString().slice(0,10);
  const seen=new Map(delivery.seenWorkouts.filter(x=>x.date>=cutoff).map(x=>[x.id,x]));
  const lastSlots={...delivery.lastSlots},entries=[...delivery.entries];
  for(const entry of additions){
    if(!validReviewEntry(entry))throw new Error("Invalid generated coaching review.");
    if(entry.kind==="workout"){
      if(!entry.workoutId||seen.has(entry.workoutId)||seen.size>=DELIVERY_POLICY.maxSeen)continue;
      seen.set(entry.workoutId,{id:entry.workoutId,date:entry.date});
    }else{
      if(lastSlots[entry.kind]&&lastSlots[entry.kind]>=entry.date)continue;
      lastSlots[entry.kind]=entry.date;
    }
    entries.unshift(entry);
  }
  entries.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
  const next={...delivery,lastSlots,seenWorkouts:[...seen.values()],entries:entries.slice(0,DELIVERY_POLICY.maxEntries)};
  while(next.entries.length&&new TextEncoder().encode(JSON.stringify(next)).length>DELIVERY_POLICY.maxBytes)next.entries.pop();
  if(!validDeliveryState(next))throw new Error("Invalid delivery state.");
  return next;
}
