import {workoutMetricKeys} from "./workout-metrics.js";

// Shared transport/storage envelope. The client also runs the full training
// validators before accepting a snapshot. This is not a server coaching API.
export const COACHING_MAX_BYTES=3*1024*1024;
export const coachingUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const coachingSections=["plan","athlete","journal","insights","checkIns","workouts","healthAnnotations"];
/** @param {unknown} x @returns {x is Record<string,any>} */
export const coachingObject=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
/** @param {unknown} x @param {string[]} keys @returns {x is Record<string,any>} */
export const coachingExact=(x,keys)=>coachingObject(x)&&Object.keys(x).every(k=>keys.includes(k));
/** @param {unknown} x */
export const coachingId=x=>typeof x==="string"&&x.length>0&&x.length<=200&&!["__proto__","constructor","prototype"].includes(x);
/** @param {unknown} x */
export const coachingDate=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
/** @param {unknown} x */
export const coachingToken=x=>typeof x==="string"&&coachingUuid.test(x);
/** @param {unknown} x */
const iso=x=>typeof x==="string"&&x.length<=30&&Number.isFinite(Date.parse(x));
const forbiddenKeys=new Set(["__proto__","constructor","prototype","track","cloudTrack","nativeDetailsDisabled","segmentReview","connections","dailyMetrics","recoveryMetrics","coachingSync"]);
/** @param {unknown} x @param {number} depth @param {{nodes:number}} budget @returns {boolean} */
function safeJson(x,depth,budget){
  if(++budget.nodes>600000||depth>30)return false;
  if(x===null||x===undefined||typeof x==="boolean"||typeof x==="string")return x===undefined||typeof x!=="string"||x.length<=100000;
  if(typeof x==="number")return Number.isFinite(x);
  if(Array.isArray(x))return x.length<=100000&&x.every(v=>safeJson(v,depth+1,budget));
  return coachingObject(x)&&Object.keys(x).length<=100000&&Object.entries(x).every(([k,v])=>k.length<=500&&!forbiddenKeys.has(k)&&safeJson(v,depth+1,budget));
}
/** @param {unknown} x @param {string} key @param {(x:any)=>boolean} item */
const unique=(x,key,item)=>Array.isArray(x)&&x.length<=100000&&x.every(item)&&new Set(x.map(v=>v[key])).size===x.length;
const annotationKeys=["id","intent","rpe","notes","benchmark","feedback"];
/** @param {any} x */
const annotation=x=>coachingObject(x)&&coachingId(x.id)&&["easy","moderate","hard","unspecified"].includes(x.intent)&&
  (x.rpe===undefined||typeof x.rpe==="number"&&x.rpe>=0&&x.rpe<=10)&&
  (x.notes===undefined||typeof x.notes==="string"&&x.notes.length<=10000)&&
  (x.benchmark===undefined||typeof x.benchmark==="string"&&x.benchmark.length<=300)&&
  (x.feedback===undefined||coachingObject(x.feedback));
const summaryKeys=[...annotationKeys,"sport","date","startDate","durationMin","distanceKm","source","sourceName",...workoutMetricKeys];
/** @param {any} x */
const summary=x=>coachingExact(x,summaryKeys)&&annotation(x)&&["manual","file"].includes(x.source)&&["run","bike","swim"].includes(x.sport)&&coachingDate(x.date)&&
  typeof x.durationMin==="number"&&x.durationMin>=.001&&x.durationMin<=10080&&typeof x.sourceName==="string"&&x.sourceName.length<=300;
/** @param {unknown} x */
export function validCoachingSnapshot(x){
  if(!coachingObject(x)||!coachingExact(x,["version",...coachingSections])||x.version!==1||!safeJson(x,0,{nodes:0}))return false;
  const p=x.plan;
  return coachingExact(p,["profile","enrollments","overrides","personalPlans","planning"])&&coachingObject(p.profile)&&Array.isArray(p.enrollments)&&coachingObject(p.overrides)&&Array.isArray(p.personalPlans)&&
    (p.planning===undefined||coachingObject(p.planning))&&coachingObject(x.athlete)&&coachingObject(x.journal)&&coachingObject(x.insights)&&
    unique(x.checkIns,"date",c=>coachingObject(c)&&coachingDate(c.date))&&unique(x.workouts,"id",summary)&&
    unique(x.healthAnnotations,"id",a=>coachingExact(a,annotationKeys)&&annotation(a));
}
/** @param {unknown} x */
export function validCoachingLocal(x){
  if(!coachingExact(x,["version","enabled","generation","revision","base","pendingHealthIds","updatedAt"])||x.version!==1||typeof x.enabled!=="boolean"||
    !coachingToken(x.generation)||!coachingToken(x.revision)||!validCoachingSnapshot(x.base)||!iso(x.updatedAt)||
    !Array.isArray(x.pendingHealthIds)||x.pendingHealthIds.length>100000||!x.pendingHealthIds.every(coachingId)||new Set(x.pendingHealthIds).size!==x.pendingHealthIds.length)return false;
  const ids=new Set(/** @type {{id:string}[]} */(x.base.healthAnnotations).map(a=>a.id));
  return x.pendingHealthIds.every(id=>ids.has(id))&&new TextEncoder().encode(JSON.stringify(x.base)).length<=COACHING_MAX_BYTES;
}
/** @param {unknown} x */
export function validCoachingRemote(x){
  return coachingExact(x,["version","enabled","generation","revision","snapshot","updatedAt"])&&x.version===1&&typeof x.enabled==="boolean"&&
    ((x.generation===null&&x.revision===null&&x.updatedAt===null&&!x.enabled)||(coachingToken(x.generation)&&coachingToken(x.revision)&&iso(x.updatedAt)))&&
    (x.enabled?validCoachingSnapshot(x.snapshot):x.snapshot===null);
}
