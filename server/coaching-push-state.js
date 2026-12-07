import {coachingExact,coachingToken} from "./coaching-state.js";
export const PUSH_POLICY=Object.freeze({version:1,maxDevices:5,leaseDays:14,maxSeen:30});
/** @typedef {{id:string,sessionId:string,token:string,registeredAt:string,renewedAt:string,seen:string[],lastAttempt?:{id:string,at:string,status:"claimed"|"accepted"|"failed"}}} PushDevice */
/** @typedef {{version:1,revision:string,devices:PushDevice[]}} PushState */
/** @param {unknown} v @returns {v is string} */
export const validPushToken=v=>typeof v==="string"&&/^(?:[a-f0-9]{2}){16,256}$/.test(v);
/** @param {unknown} v @returns {v is string} */
export const validPushSession=v=>typeof v==="string"&&/^sess_[A-Za-z0-9_-]{1,290}$/.test(v);
/** @param {unknown} v @returns {v is string} */
const iso=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
/** @param {unknown} v @returns {v is PushState} */
export function validPushState(v){
  return coachingExact(v,["version","revision","devices"])&&v.version===1&&coachingToken(v.revision)&&Array.isArray(v.devices)&&v.devices.length<=PUSH_POLICY.maxDevices&&
    v.devices.every(d=>coachingExact(d,["id","sessionId","token","registeredAt","renewedAt","seen","lastAttempt"])&&coachingToken(d.id)&&validPushSession(d.sessionId)&&validPushToken(d.token)&&iso(d.registeredAt)&&iso(d.renewedAt)&&
      Array.isArray(d.seen)&&d.seen.length<=PUSH_POLICY.maxSeen&&d.seen.every(x=>typeof x==="string"&&x.length>0&&x.length<=240)&&new Set(d.seen).size===d.seen.length&&
      (d.lastAttempt===undefined||coachingExact(d.lastAttempt,["id","at","status"])&&coachingToken(d.lastAttempt.id)&&iso(d.lastAttempt.at)&&["claimed","accepted","failed"].includes(d.lastAttempt.status)))&&
    new Set(v.devices.map(d=>d.id)).size===v.devices.length&&new Set(v.devices.map(d=>d.sessionId)).size===v.devices.length&&new Set(v.devices.map(d=>d.token)).size===v.devices.length;
}
/** @param {PushDevice} device @param {Date} now */
export const leaseActive=(device,now)=>Date.parse(device.renewedAt)<=now.getTime()&&now.getTime()-Date.parse(device.renewedAt)<PUSH_POLICY.leaseDays*86400000;
/** @param {PushDevice} device @param {import("./coaching-delivery.js").ReviewEntry[]} entries */
export function unseenReviews(device,entries){
  const seen=new Set(device.seen);
  return entries.filter(e=>e.createdAt>device.registeredAt&&!seen.has(e.id));
}
/** @param {PushDevice} device @param {import("./coaching-delivery.js").ReviewEntry[]} entries @param {string} attemptId @param {Date} now @returns {PushDevice} */
export function claimReviews(device,entries,attemptId,now){
  return {...device,seen:entries.map(e=>e.id).slice(0,PUSH_POLICY.maxSeen),lastAttempt:{id:attemptId,at:now.toISOString(),status:"claimed"}};
}
