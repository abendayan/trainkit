import {randomUUID} from "node:crypto";
import {get,put} from "@vercel/blob";
import {AppAuthError,permittedOrigin,verifyPushSession} from "./auth-session.js";
import {coachingExact,coachingToken} from "../server/coaching-state.js";
import {loadCoaching,saveCoaching,coachingAccountPath,coachingConflict} from "../server/coaching-store.js";
import {PUSH_POLICY,validPushToken,validPushSession,leaseActive} from "../server/coaching-push-state.js";
import {pushConfigured,bindPushToken} from "../server/apns.js";
import {appendDeliveryEntries,deliveryLocalTime} from "../server/coaching-delivery.js";
const MAX=4096;
class PushError extends Error{
  /** @param {number} status @param {string} message */
  constructor(status,message){super(message);this.status=status;}
}
/** @param {import("node:http").IncomingMessage & {body?:unknown}} req */
async function readBody(req){
  if(Number(req.headers["content-length"]??0)>MAX)throw new PushError(413,"Push request too large.");
  let text;
  if(req.body!==undefined)text=typeof req.body==="string"?req.body:JSON.stringify(req.body);
  else{const chunks=[];let size=0;for await(const c of req){size+=Buffer.byteLength(c);if(size>MAX)throw new PushError(413,"Push request too large.");chunks.push(Buffer.from(c));}text=Buffer.concat(chunks).toString("utf8");}
  if(Buffer.byteLength(text)>MAX)throw new PushError(413,"Push request too large.");
  try{return JSON.parse(text);}catch{throw new PushError(400,"Invalid push request.");}
}
/** @param {Record<string,any>} state @param {import("../server/coaching-delivery.js").DeliveryState|undefined} delivery @param {string} sessionId @param {boolean} configured */
function view(state,delivery,sessionId,configured){
  const device=delivery?.push?.devices.find(d=>d.sessionId===sessionId);
  return {version:1,configured,deliveryEnabled:!!delivery?.settings,generation:state.generation,deliveryRevision:delivery?.revision??null,
    revision:delivery?.push?.revision??null,registrationId:device?.id??null,leaseActive:device?leaseActive(device,new Date()):false,
    lastAttempt:device?.lastAttempt?{at:device.lastAttempt.at,status:device.lastAttempt.status}:null};
}
/** @param {{get:typeof get,put:typeof put}} store @param {typeof verifyPushSession} authenticate @param {()=>boolean} configured */
export function createPushHandler(store,authenticate=verifyPushSession,configured=pushConfigured){
  /** @param {import("node:http").IncomingMessage & {body?:unknown}} req @param {import("node:http").ServerResponse} res */
  return async function handler(req,res){
    res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Vary","Origin");
    /** @param {number} status @param {unknown} value */
    const json=(status,value)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
    const origin=req.headers.origin;
    if(origin&&!permittedOrigin(origin))return json(403,{error:"Origin is not permitted."});
    if(origin)res.setHeader("Access-Control-Allow-Origin",origin);
    if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, PUT, DELETE, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");res.writeHead(204);res.end();return;}
    if(!["GET","PUT","DELETE"].includes(req.method??""))return json(405,{error:"Method not allowed."});
    try{
      const account=await authenticate(req);
      if(!account?.userId||!validPushSession(account.sessionId))throw new AppAuthError(401,"A verified account session is required.");
      if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)throw new PushError(503,"Private storage is unavailable.");
      if(new URL(req.url??"/","https://trainkit.dev").search)throw new PushError(400,"Invalid push query.");
      const path=coachingAccountPath(account.userId),scope=path.split("/")[2],sessionId=account.sessionId;
      const body=req.method==="PUT"?await readBody(req):undefined;
      for(let i=0;i<5;i++){
        const loaded=await loadCoaching(store,path),{state,delivery}=loaded;
        if(req.method==="GET")return json(200,view(state,delivery,sessionId,configured()));
        if(!state.enabled||!delivery?.settings){
          if(req.method==="DELETE")return json(200,view(state,delivery,sessionId,configured()));
          throw new PushError(409,"Enable scheduled coaching first.");
        }
        const push=delivery.push,old=push?.devices.find(d=>d.sessionId===sessionId);
        const now=new Date(),devices=(push?.devices??[]).filter(d=>d.sessionId!==sessionId&&leaseActive(d,now));
        if(req.method==="DELETE"){
          // Revocation rotates the revision even with no matching registration,
          // fencing an in-flight explicit enable from the same old view.
          const next={...delivery,push:{version:/** @type {const} */(1),revision:randomUUID(),devices}};
          try{await saveCoaching(store,path,state,loaded.etag,next);return json(200,view(state,next,sessionId,configured()));}
          catch(e){if(coachingConflict(e))continue;throw e;}
        }
        if(!configured())throw new PushError(503,"Apple push is not configured on the server.");
        if(!coachingExact(body,["action","generation","deliveryRevision","revision","registrationId","token","consent"])||
          !["enable","refresh"].includes(body.action)||!validPushToken(body.token)||!coachingToken(body.generation)||!coachingToken(body.deliveryRevision)||
          !(body.revision===null||coachingToken(body.revision))||!(body.registrationId===null||coachingToken(body.registrationId)))
          throw new PushError(400,"Invalid push registration.");
        if(body.generation!==state.generation||body.deliveryRevision!==delivery.revision||body.revision!==(push?.revision??null)||body.registrationId!==(old?.id??null))
          throw new PushError(409,"Push settings changed. Refresh and review again.");
        const explicit=body.action==="enable";
        if(explicit?body.consent!==true:!old||body.consent!==undefined)throw new PushError(409,"Explicit device consent is required.");
        /** @type {import("../server/coaching-push-state.js").PushDevice} */
        const device=explicit?{id:randomUUID(),sessionId,token:body.token,registeredAt:now.toISOString(),renewedAt:now.toISOString(),seen:delivery.entries.map(e=>e.id)}:
          {.../** @type {import("../server/coaching-push-state.js").PushDevice} */(old),token:body.token,renewedAt:now.toISOString()};
        const others=devices.filter(d=>d.token!==device.token);
        if(others.length>=PUSH_POLICY.maxDevices)throw new PushError(409,"Device limit reached. Disable an older device first.");
        // An explicit opt-in may take ownership; a refresh must never take an
        // already-bound token back from a later account/device registration.
        if(!await bindPushToken(store,scope,device,explicit))throw new PushError(409,"This notification token belongs to a newer registration. Enable again explicitly.");
        const next=appendDeliveryEntries({...delivery,push:{version:1,revision:randomUUID(),devices:[...others,device]}},[],deliveryLocalTime(now,delivery.settings.timezone).date);
        try{await saveCoaching(store,path,state,loaded.etag,next);return json(200,view(state,next,sessionId,configured()));}
        catch(e){if(coachingConflict(e))throw new PushError(409,"Coaching changed while registering. Refresh first.");throw e;}
      }
      throw new PushError(409,"Push registration changed. Retry.");
    }catch(e){
      if(e instanceof AppAuthError||e instanceof PushError)return json(e.status,{error:e.message});
      return json(502,{error:"Push registration is temporarily unavailable."});
    }
  };
}
export default createPushHandler({get,put});
