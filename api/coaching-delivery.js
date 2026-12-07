import {randomUUID} from "node:crypto";
import {get,put} from "@vercel/blob";
import {AppAuthError,permittedOrigin,verifyAppSession} from "./auth-session.js";
import {coachingExact,coachingToken} from "../server/coaching-state.js";
import {validDeliverySettings} from "../server/coaching-delivery.js";
import {coachingAccountPath,loadCoaching,saveCoaching,coachingConflict} from "../server/coaching-store.js";
const MAX=8192;
export const schedulerConfigured=()=>typeof process.env.CRON_SECRET==="string"&&process.env.CRON_SECRET.length>=32;
class DeliveryError extends Error{
  /** @param {number} status @param {string} message */
  constructor(status,message){super(message);this.status=status;}
}
/** @param {import('node:http').IncomingMessage & {body?:unknown}} req */
async function readBody(req){
  if(Number(req.headers["content-length"]??0)>MAX)throw new DeliveryError(413,"Settings request too large.");
  let text;
  if(req.body!==undefined)text=typeof req.body==="string"?req.body:JSON.stringify(req.body);
  else{const chunks=[];let size=0;for await(const c of req){size+=Buffer.byteLength(c);if(size>MAX)throw new DeliveryError(413,"Settings request too large.");chunks.push(Buffer.from(c));}text=Buffer.concat(chunks).toString("utf8");}
  if(Buffer.byteLength(text)>MAX)throw new DeliveryError(413,"Settings request too large.");
  try{return JSON.parse(text);}catch{throw new DeliveryError(400,"Invalid settings request.");}
}
/** @param {Record<string,any>} state @param {import("../server/coaching-delivery.js").DeliveryState|undefined} delivery */
function view(state,delivery){
  return {version:1,cloudEnabled:state.enabled,generation:state.generation,revision:delivery?.revision??null,settings:delivery?.settings??null,entries:delivery?.entries??[],schedulerConfigured:schedulerConfigured()};
}
/** @param {{get:typeof get,put:typeof put}} store @param {typeof verifyAppSession} authenticate */
export function createDeliveryHandler(store,authenticate=verifyAppSession){
  /** @param {import('node:http').IncomingMessage & {body?:unknown}} req @param {import('node:http').ServerResponse} res */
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
      if(!account||!account.userId)throw new AppAuthError(401,"Sign in to your Trainkit account.");
      if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)throw new DeliveryError(503,"Private storage is not configured.");
      if(new URL(req.url??"/","https://trainkit.dev").search)throw new DeliveryError(400,"Invalid settings query.");
      const path=coachingAccountPath(account.userId),loaded=await loadCoaching(store,path),{state,delivery}=loaded;
      if(req.method==="GET")return json(200,view(state,delivery));
      const deleting=req.method==="DELETE",body=await readBody(req);
      if(!coachingExact(body,deleting?["generation","revision"]:["generation","revision","settings","consent"])||
        !coachingToken(body.generation)||!(body.revision===null||coachingToken(body.revision)))throw new DeliveryError(400,"Invalid delivery revision.");
      if(!state.enabled||body.generation!==state.generation||body.revision!==(delivery?.revision??null))throw new DeliveryError(409,"Coaching sharing or delivery settings changed. Refresh first.");
      if(!deleting&&(!validDeliverySettings(body.settings)||body.consent!==true))throw new DeliveryError(400,"Choose valid settings and explicitly confirm scheduled coaching consent.");
      if(!deleting&&!schedulerConfigured())throw new DeliveryError(503,"Scheduled coaching is not configured on the server.");
      // Retain a disabled settings tombstone to fence replay of old enables.
      // Removing Health scope purges earlier generated summaries too.
      const preserve=!deleting&&delivery?.settings&&delivery.settings.includeHealth===body.settings.includeHealth;
      /** @type {import("../server/coaching-delivery.js").DeliveryState} */
      const next={version:1,revision:randomUUID(),settings:deleting?null:body.settings,enabledAt:deleting?null:preserve?delivery?.enabledAt??new Date().toISOString():new Date().toISOString(),
        lastSlots:preserve?delivery.lastSlots:{},seenWorkouts:preserve?delivery.seenWorkouts:[],entries:preserve?delivery.entries:[],...(preserve&&delivery.push?{push:delivery.push}:{})};
      try{await saveCoaching(store,path,state,loaded.etag,next);}catch(e){if(coachingConflict(e))throw new DeliveryError(409,"Coaching changed while saving settings. Refresh first.");throw e;}
      return json(200,view(state,next));
    }catch(e){
      if(e instanceof DeliveryError||e instanceof AppAuthError)return json(e.status,{error:e.message});
      return json(502,{error:"Scheduled coaching settings are unavailable. Retry when connected."});
    }
  };
}
export default createDeliveryHandler({get,put});
