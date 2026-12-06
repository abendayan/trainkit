import {createHash,randomUUID} from "node:crypto";
import {get,put,BlobPreconditionFailedError} from "@vercel/blob";
import {AppAuthError,permittedOrigin,verifyAppSession} from "./auth-session.js";
import {COACHING_MAX_BYTES,coachingExact,coachingToken,validCoachingSnapshot,validCoachingRemote} from "../server/coaching-state.js";

const EMPTY={version:1,enabled:false,generation:null,revision:null,snapshot:null,updatedAt:null};
const MAX=COACHING_MAX_BYTES+4096;
class RequestError extends Error{
  /** @param {number} status @param {string} message */
  constructor(status,message){super(message);this.status=status;}
}
/** @param {ReadableStream<Uint8Array>} stream */
async function readStream(stream){
  const reader=stream.getReader(),chunks=[];let size=0;
  try{
    while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;
      if(size>MAX){await reader.cancel().catch(()=>{});throw new RequestError(413,"Coaching snapshot exceeds the supported size.");}
      chunks.push(Buffer.from(r.value));
    }
  }finally{reader.releaseLock();}
  return Buffer.concat(chunks).toString("utf8");
}
/** @param {import('node:http').IncomingMessage & {body?:unknown}} req */
async function body(req){
  if(Number(req.headers["content-length"]??0)>MAX)throw new RequestError(413,"Coaching snapshot exceeds the supported size.");
  let text;
  if(req.body!==undefined)text=typeof req.body==="string"?req.body:JSON.stringify(req.body);
  else{
    const chunks=[];let size=0;
    for await(const c of req){size+=Buffer.byteLength(c);if(size>MAX)throw new RequestError(413,"Coaching snapshot exceeds the supported size.");chunks.push(Buffer.from(c));}
    text=Buffer.concat(chunks).toString("utf8");
  }
  if(Buffer.byteLength(text)>MAX)throw new RequestError(413,"Coaching snapshot exceeds the supported size.");
  try{return JSON.parse(text);}catch{throw new RequestError(400,"Provide a valid coaching request.");}
}
/** @param {unknown} e */
const conflict=e=>e instanceof BlobPreconditionFailedError||e instanceof Error&&(e.name==="BlobPreconditionFailedError"||e.message.includes("already exists"));
/** @param {{get:typeof get,put:typeof put}} store @param {typeof verifyAppSession} authenticate */
export function createCoachingStateHandler(store,authenticate=verifyAppSession){
  /** @param {string} path */
  async function load(path){
    const result=await store.get(path,{access:"private",useCache:false,headers:{"Accept-Encoding":"identity"}});
    if(!result)return {state:EMPTY,etag:null};
    if(result.statusCode!==200)throw new Error("Origin read failed");
    if(result.blob.size>MAX){await result.stream.cancel().catch(()=>{});throw new Error("Oversized saved snapshot");}
    const state=JSON.parse(await readStream(result.stream));
    if(!validCoachingRemote(state)||!state.generation||typeof result.blob.etag!=="string")throw new Error("Invalid saved coaching state");
    return {state,etag:result.blob.etag};
  }
  /** @param {import('node:http').IncomingMessage & {body?:unknown}} req @param {import('node:http').ServerResponse} res */
  return async function handler(req,res){
    res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Vary","Origin");
    /** @param {number} code @param {unknown} value */
    const json=(code,value)=>{res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
    const origin=req.headers.origin;
    if(origin&&!permittedOrigin(origin))return json(403,{error:"Origin is not permitted."});
    if(origin)res.setHeader("Access-Control-Allow-Origin",origin);
    if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, PUT, DELETE, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");res.writeHead(204);res.end();return;}
    if(!["GET","PUT","DELETE"].includes(req.method??"")){res.setHeader("Allow","GET, PUT, DELETE, OPTIONS");return json(405,{error:"Method not allowed."});}
    try{
      const account=await authenticate(req);
      if(!account||typeof account.userId!=="string"||!account.userId)throw new AppAuthError(401,"Sign in to your Trainkit account.");
      if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)throw new RequestError(503,"Private coaching storage is not configured.");
      const url=new URL(req.url??"/api/coaching-state","https://trainkit.dev");
      if(url.search)throw new RequestError(400,"Invalid coaching query.");
      const path="coaching/accounts/"+createHash("sha256").update(account.userId).digest("hex")+"/state-v1.json";
      const loaded=await load(path),old=loaded.state;
      if(req.method==="GET")return json(200,old);
      const request=await body(req),deleting=req.method==="DELETE";
      if(!coachingExact(request,deleting?["generation","revision"]:["generation","revision","action","snapshot"])||
        !(request.generation===null||coachingToken(request.generation))||!(request.revision===null||coachingToken(request.revision)))
        throw new RequestError(400,"Invalid coaching revision.");
      if(request.generation!==old.generation||request.revision!==old.revision)throw new RequestError(409,"Coaching data changed. Refresh and review again.");
      if(deleting&&!old.enabled)return json(200,old);
      if(!deleting){
        if(!["enable","replace"].includes(request.action)||!validCoachingSnapshot(request.snapshot))throw new RequestError(400,"Invalid coaching snapshot.");
        if(Buffer.byteLength(JSON.stringify(request.snapshot))>COACHING_MAX_BYTES)throw new RequestError(413,"Coaching snapshot exceeds 3 MiB.");
        if(request.action==="enable"&&old.enabled||request.action==="replace"&&!old.enabled)throw new RequestError(409,"Coaching consent changed. Refresh before continuing.");
      }
      // Deletion leaves a new empty generation, not a missing blob: old devices
      // cannot recreate a deleted cloud copy by retrying an earlier write.
      const next={version:1,enabled:!deleting,generation:deleting||!old.enabled?randomUUID():old.generation,revision:randomUUID(),
        snapshot:deleting?null:request.snapshot,updatedAt:new Date().toISOString()};
      try{
        await store.put(path,JSON.stringify(next),{access:"private",addRandomSuffix:false,contentType:"application/json",
          ...(loaded.etag?{allowOverwrite:true,ifMatch:loaded.etag}:{allowOverwrite:false})});
      }catch(e){if(conflict(e))throw new RequestError(409,"Another device changed coaching data. Refresh before continuing.");throw e;}
      return json(200,next);
    }catch(e){
      if(e instanceof RequestError||e instanceof AppAuthError)return json(e.status,{error:e.message});
      return json(502,{error:"Coaching sync is unavailable. Your device records are unchanged; retry when connected."});
    }
  };
}
export default createCoachingStateHandler({get,put});
