import {timingSafeEqual} from "node:crypto";
import {get,put,list} from "@vercel/blob";
import {loadCoaching,saveCoaching,boundedJson,coachingConflict} from "../server/coaching-store.js";
import {MAX_STATE_BYTES,validateHealthRecord,object,uuid} from "../server/health-state.js";
import {coachingObject} from "../server/coaching-state.js";
import {dueDeliverySlots} from "../server/coaching-delivery.js";
import {schedulerConfigured} from "./coaching-delivery.js";
import {dispatchCoachingPush} from "../server/coaching-push-dispatch.js";

const PREFIX="coaching/accounts/",PATH=/^coaching\/accounts\/([a-f0-9]{64})\/state-v1\.json$/;
const CURSOR="coaching/scheduler-cursor-v1.json",PAGE=20;
/** @param {string|undefined} header @param {string} secret */
export function authorizedCron(header,secret){
  if(!header||secret.length<32)return false;
  const a=Buffer.from(header),b=Buffer.from("Bearer "+secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}
/** @param {{get:typeof get,put:typeof put,list:typeof list}} store @param {string} scope */
async function readHealth(store,scope){
  const result=await store.get("health/accounts/"+scope+"/state-v1.json",{access:"private",useCache:false,headers:{"Accept-Encoding":"identity"}});
  if(!result)return undefined;
  if(result.statusCode!==200)throw new Error("Health origin read failed");
  if(result.blob.size>MAX_STATE_BYTES){await result.stream.cancel().catch(()=>{});throw new Error("Health exceeds limit");}
  const h=await boundedJson(result.stream,MAX_STATE_BYTES);
  if(!object(h)||h.format!==1||!uuid(h.generation)||!uuid(h.revision)||!object(h.records)||Object.keys(h.records).length>50000)throw new Error("Invalid Health snapshot");
  const records=Object.values(h.records).map(validateHealthRecord);
  return {records,revision:h.revision,updatedAt:typeof h.lastSyncedAt==="string"?h.lastSyncedAt:null};
}
/** @param {{get:typeof get,put:typeof put,list:typeof list}} store */
async function readCursor(store){
  const r=await store.get(CURSOR,{access:"private",useCache:false,headers:{"Accept-Encoding":"identity"}});
  if(!r)return {cursor:undefined,etag:null};
  if(r.statusCode!==200||r.blob.size>4096){if(r.statusCode===200)await r.stream.cancel().catch(()=>{});throw new Error("Invalid scheduler cursor");}
  const data=await boundedJson(r.stream,4096);
  if(!coachingObject(data)||data.cursor!==null&&(typeof data.cursor!=="string"||data.cursor.length>3000)||typeof r.blob.etag!=="string")throw new Error("Invalid scheduler cursor");
  return {cursor:typeof data.cursor==="string"?data.cursor:undefined,etag:r.blob.etag};
}
/** @param {{get:typeof get,put:typeof put,list:typeof list}} store @param {string|null} cursor @param {string|null} etag */
async function saveCursor(store,cursor,etag){
  try{await store.put(CURSOR,JSON.stringify({cursor}),{access:"private",addRandomSuffix:false,contentType:"application/json",...(etag?{allowOverwrite:true,ifMatch:etag}:{allowOverwrite:false})});}
  catch(e){if(!coachingConflict(e))throw e;}
}
/** @param {any} source @param {import("../server/coaching-delivery.js").DeliveryState} delivery @param {any} health @param {Date} now */
async function generated(source,delivery,health,now){
  // Build the exact shared deterministic engine into a Node ESM bundle at
  // deploy time. The dynamic path avoids extensionless TS imports in Node.
  const url=new URL("../server/generated/coaching-review.mjs",import.meta.url).href;
  const engine=await import(url);
  return engine.buildScheduledReviews(source,delivery,health,now);
}
/** @param {{get:typeof get,put:typeof put,list:typeof list}} store @param {typeof generated} generate */
export function createCoachingCron(store,generate=generated){
  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  return async function handler(req,res){
    res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");
    /** @param {number} status @param {unknown} value */
    const json=(status,value)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
    if(req.method!=="GET")return json(405,{error:"Method not allowed."});
    if(!schedulerConfigured())return json(503,{error:"Scheduled coaching is not configured."});
    if(!authorizedCron(req.headers.authorization,process.env.CRON_SECRET??""))return json(401,{error:"Unauthorized."});
    if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)return json(503,{error:"Private storage unavailable."});
    const counts={scanned:0,enabled:0,updated:0,conflicts:0,failed:0,pushClaimed:0,pushAccepted:0,pushFailed:0,pushInvalid:0};
    try{
      const checkpoint=await readCursor(store);
      const page=await store.list({prefix:PREFIX,limit:PAGE,...(checkpoint.cursor?{cursor:checkpoint.cursor}:{})});
      const now=new Date();
      const paths=[...new Set(page.blobs.map(b=>b.pathname).filter(p=>PATH.test(p)))];
      // Small bounded parallel batches: no public URLs, logs, or report content
      // leave this handler. Cursor rotation prevents starvation as users grow.
      for(let i=0;i<paths.length;i+=2)await Promise.all(paths.slice(i,i+2).map(async path=>{
        counts.scanned++;
        try{
          const loaded=await loadCoaching(store,path),{state,delivery}=loaded;
          if(!state.enabled||!delivery?.settings)return;
          counts.enabled++;
          const due=dueDeliverySlots(delivery,now);
          if(due.kinds.length||delivery.settings.postWorkout){
            const scope=PATH.exec(path)?.[1];if(!scope)return;
            const health=delivery.settings.includeHealth?await readHealth(store,scope):undefined;
            const next=await generate({snapshot:state.snapshot,revision:state.revision,updatedAt:state.updatedAt},delivery,health,now);
            if(JSON.stringify(next)!==JSON.stringify(delivery)){
              // Health changes and coaching CAS fence stale generated content.
              if(delivery.settings.includeHealth){
                const current=await readHealth(store,scope);
                if(current?.revision!==health?.revision){counts.conflicts++;return;}
              }
              try{await saveCoaching(store,path,state,loaded.etag,next);counts.updated++;}
              catch(e){if(coachingConflict(e)){counts.conflicts++;return;}throw e;}
            }
          }
          // Claim and send only after a durable inbox write. Also sweep
          // already-created unclaimed reviews when no schedule slot is due.
          const sent=await dispatchCoachingPush(store,path,now);
          counts.pushClaimed+=sent.claimed;counts.pushAccepted+=sent.accepted;counts.pushFailed+=sent.failed;counts.pushInvalid+=sent.invalid;
        }catch{counts.failed++;}
      }));
      if(page.hasMore&&!page.cursor)throw new Error("Invalid list cursor");
      await saveCursor(store,page.hasMore?page.cursor??null:null,checkpoint.etag);
      return json(counts.failed?502:200,{...counts,moreAccounts:page.hasMore});
    }catch{return json(502,{...counts,error:"Scheduled coaching sweep unavailable."});}
  };
}
export default createCoachingCron({get,put,list});
