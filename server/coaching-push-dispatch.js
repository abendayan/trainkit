import {randomUUID} from "node:crypto";
import {loadCoaching,saveCoaching,coachingConflict} from "./coaching-store.js";
import {leaseActive,unseenReviews,claimReviews} from "./coaching-push-state.js";
import {pushConfigured,activePushSession,sendCoachingPush,ownsPushToken} from "./apns.js";
import {appendDeliveryEntries,deliveryLocalTime} from "./coaching-delivery.js";
/** @typedef {{get:typeof import("@vercel/blob").get,put:typeof import("@vercel/blob").put}} Store */
/** @param {Store} store @param {string} path @param {import("./coaching-push-state.js").PushDevice} device @param {string} attemptId @param {"accepted"|"invalid-token"|"failed"} outcome */
async function finish(store,path,device,attemptId,outcome){
  for(let i=0;i<3;i++){
    const loaded=await loadCoaching(store,path),{state,delivery}=loaded,push=delivery?.push;
    if(!state.enabled||!delivery?.settings||!push)return;
    const current=push.devices.find(d=>d.id===device.id&&d.token===device.token&&d.lastAttempt?.id===attemptId);
    if(!current)return;
    const devices=outcome==="invalid-token"?push.devices.filter(d=>d.id!==device.id):push.devices.map(d=>d.id!==device.id?d:{...d,lastAttempt:{...current.lastAttempt,id:attemptId,at:current.lastAttempt?.at??new Date().toISOString(),status:/** @type {"accepted"|"failed"} */(outcome)}});
    const next={...delivery,push:{...push,revision:outcome==="invalid-token"?randomUUID():push.revision,devices}};
    try{await saveCoaching(store,path,state,loaded.etag,next);return;}
    catch(e){if(!coachingConflict(e))throw e;}
  }
}
/** One durable claim per device per batch, before sending. A crash or ambiguous
 * provider failure can lose an alert, but never loses the inbox review or
 * causes a retry storm. No content is included in the notification.
 * @param {Store} store @param {string} path @param {Date} now
 * @param {{configured:()=>boolean,active:typeof activePushSession,send:typeof sendCoachingPush,owns:typeof ownsPushToken}} deps */
export async function dispatchCoachingPush(store,path,now,deps={configured:pushConfigured,active:activePushSession,send:sendCoachingPush,owns:ownsPushToken}){
  const counts={claimed:0,accepted:0,failed:0,invalid:0};
  if(!deps.configured())return counts;
  const scope=path.split("/")[2],loaded=await loadCoaching(store,path),{state,delivery}=loaded,push=delivery?.push;
  if(!state.enabled||!delivery?.settings||!push)return counts;
  const claims=push.devices.filter(d=>leaseActive(d,now)&&unseenReviews(d,delivery.entries).length>0).slice(0,2)
    .map(d=>claimReviews(d,delivery.entries,randomUUID(),now));
  if(!claims.length)return counts;
  const next=appendDeliveryEntries({...delivery,push:{...push,devices:push.devices.map(d=>claims.find(c=>c.id===d.id)??d)}},[],deliveryLocalTime(now,delivery.settings.timezone).date);
  try{await saveCoaching(store,path,state,loaded.etag,next);}
  catch(e){if(coachingConflict(e))return counts;throw e;}
  counts.claimed=claims.length;
  await Promise.all(claims.map(async device=>{
    const attemptId=device.lastAttempt?.id;if(!attemptId)return;
    /** @type {"accepted"|"invalid-token"|"failed"} */
    let result="failed";
    try{
      // Verify a live session and global token binding, then re-read account
      // consent immediately before APNs. An already in-flight generic alert
      // cannot be recalled if the athlete revokes consent at the same instant.
      if(await deps.active(scope,device.sessionId,now)&&await deps.owns(store,scope,device)){
        const latest=await loadCoaching(store,path);
        const current=latest.delivery?.push?.devices.find(d=>d.id===device.id&&d.token===device.token&&d.lastAttempt?.id===attemptId);
        if(latest.state.enabled&&latest.state.generation===state.generation&&latest.delivery?.settings&&current&&leaseActive(current,now))
          result=await deps.send(device.token);
      }
    }catch{}
    if(result==="accepted")counts.accepted++;else if(result==="invalid-token")counts.invalid++;else counts.failed++;
    await finish(store,path,device,attemptId,result);
  }));
  return counts;
}
