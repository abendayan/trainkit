/** Athlete-confirmed reference inputs, not inferred from ordinary workouts.
 * Stored in Insights so backup and opted-in coaching sync use the existing
 * validated account-local persistence and revision/conflict boundaries. */
export const RACE_DISTANCES=[5,10,21.0975,42.195] as const;
export type RaceDistance=typeof RACE_DISTANCES[number];
export const raceName=(distance:RaceDistance)=>distance===5?"5K":distance===10?"10K":distance===21.0975?"Half marathon":"Marathon";
export interface RaceResult{
  id:string;date:string;distanceKm:RaceDistance;timeSec:number;
  /** Athlete confirms a maximal/near-maximal continuous road race or time
   * trial with an accurate distance and elapsed/chip time. */
  confirmed:true;workoutId?:string;
}
export interface RunningAnchors{
  date:string;
  /** Tested or coach-defined running caps; not estimated from age/peak samples. */
  recoveryCap?:number;easyCap?:number;thresholdHr?:number;maxHr?:number;
}
export interface MileageReference{date:string;kmPerWeek:number}
export interface RunningCalibration{
  version:1;races:RaceResult[];hr?:RunningAnchors;mileage?:MileageReference;
}
export const emptyRunningCalibration=():RunningCalibration=>({version:1,races:[]});
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).every(k=>keys.includes(k));
const num=(v:unknown,lo:number,hi:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=lo&&v<=hi;
const optional=(v:unknown,test:(x:unknown)=>boolean)=>v===undefined||test(v);
const id=(v:unknown)=>typeof v==="string"&&v.trim().length>0&&v.length<=200&&!["__proto__","constructor","prototype"].includes(v);
export const validRunningDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v)&&v>="1900-01-01"&&v<="2200-12-31"&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export const raceDistance=(v:unknown):v is RaceDistance=>typeof v==="number"&&RACE_DISTANCES.includes(v as RaceDistance);
export function validRaceResult(v:unknown):v is RaceResult{
  return exact(v,["id","date","distanceKm","timeSec","confirmed","workoutId"])&&id(v.id)&&validRunningDate(v.date)&&raceDistance(v.distanceKm)&&
    num(v.timeSec,v.distanceKm*120,v.distanceKm*1200)&&Number.isInteger(v.timeSec)&&v.confirmed===true&&optional(v.workoutId,id);
}
export function validRunningAnchors(v:unknown):v is RunningAnchors{
  if(!exact(v,["date","recoveryCap","easyCap","thresholdHr","maxHr"])||!validRunningDate(v.date))return false;
  const fields=[v.recoveryCap,v.easyCap,v.thresholdHr,v.maxHr];
  if(fields.every(x=>x===undefined)||!fields.every(x=>optional(x,y=>num(y,60,250)&&Number.isInteger(y))))return false;
  const present=fields.filter((x):x is number=>typeof x==="number");
  // Nondecreasing caps; LT2 must be above the easy cap, and below HRmax.
  if(present.some((x,i)=>i>0&&present[i-1]>x))return false;
  if(typeof v.easyCap==="number"&&typeof v.thresholdHr==="number"&&v.easyCap>=v.thresholdHr)return false;
  if(typeof v.thresholdHr==="number"&&typeof v.maxHr==="number"&&v.thresholdHr>=v.maxHr)return false;
  return v.maxHr===undefined||num(v.maxHr,100,250);
}
export function validMileage(v:unknown):v is MileageReference{
  return exact(v,["date","kmPerWeek"])&&validRunningDate(v.date)&&num(v.kmPerWeek,0,300);
}
export function validateRunningCalibration(v:unknown):v is RunningCalibration{
  return exact(v,["version","races","hr","mileage"])&&v.version===1&&Array.isArray(v.races)&&v.races.length<=100&&v.races.every(validRaceResult)&&
    new Set(v.races.map(r=>r.id)).size===v.races.length&&new Set(v.races.map(r=>r.date+":"+r.distanceKm)).size===v.races.length&&
    new Set(v.races.filter(r=>r.workoutId).map(r=>r.workoutId)).size===v.races.filter(r=>r.workoutId).length&&
    optional(v.hr,validRunningAnchors)&&optional(v.mileage,validMileage);
}
/** Accept m:ss or h:mm:ss; no moving-time assumption or fractional seconds. */
export function parseRaceTime(text:string):number|undefined{
  const parts=text.trim().split(":");
  if(parts.length!==2&&parts.length!==3||!/^\d{1,4}$/.test(parts[0])||parts.slice(1).some(p=>!/^\d{2}$/.test(p)||Number(p)>=60))return;
  const sec=parts.reduce((n,p)=>n*60+Number(p),0);
  return Number.isSafeInteger(sec)&&sec>0?sec:undefined;
}
export function formatRaceTime(seconds:number):string{
  const n=Math.round(seconds),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=String(n%60).padStart(2,"0");
  return h?h+":"+String(m).padStart(2,"0")+":"+s:m+":"+s;
}
export function upsertRaceResult(old:RunningCalibration,race:RaceResult):RunningCalibration{
  if(!validRaceResult(race))throw new Error("Enter a confirmed race distance and elapsed time.");
  const races=old.races.filter(r=>r.id!==race.id&&!(r.date===race.date&&r.distanceKm===race.distanceKm)&&!(race.workoutId&&r.workoutId===race.workoutId));
  const next={...old,races:[race,...races].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,100)};
  if(!validateRunningCalibration(next))throw new Error("Invalid running references.");
  return next;
}
