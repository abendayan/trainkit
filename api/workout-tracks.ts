import type {IncomingMessage,ServerResponse} from "node:http";
import {randomUUID} from "node:crypto";
import {get,put,del,list,BlobPreconditionFailedError} from "@vercel/blob";
import {AppAuthError,permittedOrigin,verifyAppSession} from "./auth-session.js";
import {HealthError,healthScope,object,uuid,MAX_STATE_BYTES,newHealthState} from "../server/health-state.js";
import type {HealthState} from "../server/health-state.js";
import {catalogFor,newTrackCatalog,trackPath,trackPrefix,eligibleRecord,decodeTrack,isAdditiveTrack,validDigest,TRACK_LIMITS} from "../server/workout-track-state.js";
import type {CloudTrackEntry,TrackCatalog} from "../server/workout-track-state.js";
import {queueTrackCleanup,drainTrackCleanup,trackCleanupPending} from "../server/track-cleanup.js";

type Store={get:typeof get;put:typeof put;del:typeof del;list:typeof list};
type Req=IncomingMessage&{body?:unknown};
const conflict=(e:unknown)=>e instanceof BlobPreconditionFailedError||e instanceof Error&&(e.name==="BlobPreconditionFailedError"||e.message.includes("already exists"));
async function readText(stream:ReadableStream<Uint8Array>,limit:number){
  const reader=stream.getReader(),chunks:Buffer[]=[];let size=0;
  try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});throw new HealthError(413,"Workout storage limit exceeded.");}chunks.push(Buffer.from(item.value));}}
  finally{reader.releaseLock();}
  return Buffer.concat(chunks).toString("utf8");
}
async function body(req:Req){
  if(Number(req.headers["content-length"]??0)>TRACK_LIMITS.bodyBytes)throw new HealthError(413,"Workout transfer exceeds the request limit.");
  let text:string;
  if(req.body!==undefined)text=typeof req.body==="string"?req.body:JSON.stringify(req.body);
  else{const chunks:Buffer[]=[];let bytes=0;for await(const chunk of req){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>TRACK_LIMITS.bodyBytes)throw new HealthError(413,"Workout transfer exceeds the request limit.");chunks.push(b);}text=Buffer.concat(chunks).toString("utf8");}
  if(Buffer.byteLength(text)>TRACK_LIMITS.bodyBytes)throw new HealthError(413,"Workout transfer exceeds the request limit.");
  try{const value:unknown=JSON.parse(text);if(!object(value))throw new Error();return value;}catch{throw new HealthError(400,"Provide a valid workout synchronization request.");}
}
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
export function createWorkoutTrackHandler(store:Store,authenticate=verifyAppSession){
  const options={access:"private" as const,useCache:false,headers:{"Accept-Encoding":"identity"}};
  async function load(path:string){
    const r=await store.get(path,options);
    if(!r)return {state:newHealthState(),etag:null as string|null};
    if(r.statusCode!==200||!r.stream||r.blob.size>MAX_STATE_BYTES)throw new Error("Invalid Health origin snapshot");
    const state=JSON.parse(await readText(r.stream,MAX_STATE_BYTES)) as HealthState;
    if(!object(state)||state.format!==1||!uuid(state.generation)||!uuid(state.revision)||!object(state.records)||!object(state.devices)||!object(state.tombstones)||typeof r.blob.etag!=="string")throw new Error("Invalid Health origin state");
    catalogFor(state);
    return {state,etag:r.blob.etag};
  }
  async function save(path:string,state:HealthState,etag:string|null){
    const value=JSON.stringify(state);
    if(Buffer.byteLength(value)>MAX_STATE_BYTES)throw new HealthError(413,"Health metadata capacity reached.");
    await store.put(path,value,{access:"private",addRandomSuffix:false,contentType:"application/json",...(etag?{allowOverwrite:true,ifMatch:etag}:{allowOverwrite:false})});
  }
  async function payload(path:string){
    const r=await store.get(path,options);
    if(!r||r.statusCode!==200||!r.stream)throw new HealthError(502,"The stored workout recording is temporarily unavailable.");
    return readText(r.stream,TRACK_LIMITS.bodyBytes);
  }
  // Every write stages a unique immutable object, then CAS-commits its
  // reference in the existing Health snapshot. An unsuccessful writer cleans
  // its own object; never delete another writer's version.
  async function remove(paths:string[]){
    if(!paths.length)return true;
    try{await store.del(paths);return true;}catch{return false;}
  }
  const descriptor=(state:HealthState,c:TrackCatalog|undefined)=>({generation:state.generation,epoch:c?.epoch??null,revision:c?.revision??null,consentId:c?.consentId??null,enabled:c?.enabled??false,includeGps:c?.includeGps??false});
  return async function handler(req:Req,res:ServerResponse){
    res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Vary","Origin");
    const json=(status:number,value:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
    const origin=req.headers.origin;
    if(origin&&!permittedOrigin(origin))return json(403,{error:"Origin is not permitted."});
    if(origin)res.setHeader("Access-Control-Allow-Origin",origin);
    if(req.method==="OPTIONS"){res.setHeader("Access-Control-Allow-Methods","GET, POST, PUT, DELETE, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");res.writeHead(204);res.end();return;}
    if(!["GET","POST","PUT","DELETE"].includes(req.method??"")){res.setHeader("Allow","GET, POST, PUT, DELETE, OPTIONS");return json(405,{error:"Method not allowed."});}
    let staged:string|undefined,committed=false;
    try{
      const account=await authenticate(req);
      if(!account?.userId)throw new AppAuthError(401,"Sign in to your Trainkit account.");
      if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)throw new HealthError(503,"Private workout storage is not configured.");
      const scope=healthScope(account.userId),statePath="health/accounts/"+scope+"/state-v1.json";
      const url=new URL(req.url??"/api/workout-tracks","https://trainkit.dev");
      if([...url.searchParams.keys()].some(k=>!["id","cursor","view","deviceId","historyDays"].includes(k)||url.searchParams.getAll(k).length!==1))throw new HealthError(400,"Invalid workout query.");
      const id=url.searchParams.get("id"),cursor=url.searchParams.get("cursor"),view=url.searchParams.get("view"),deviceId=url.searchParams.get("deviceId"),days=url.searchParams.get("historyDays");
      if(view!==null?(view!=="missing"||req.method!=="GET"||id!==null||cursor!==null||!uuid(deviceId)||!["7","28","84"].includes(days??"")):deviceId!==null||days!==null)throw new HealthError(400,"Invalid native detail query.");
      if(id!==null&&!uuid(id)||id&&cursor||req.method!=="GET"&&cursor)throw new HealthError(400,"Invalid workout identifier or cursor.");
      const request=req.method==="GET"?null:await body(req);
      if(req.method==="GET"){
        const loaded=await load(statePath),state=loaded.state,c=catalogFor(state);
        if(view==="missing"){
          const device=state.devices[deviceId!];
          if(!device?.enabled)throw new HealthError(403,"This iPhone's Apple Health sharing is not active.");
          const cutoff=Date.now()-Number(days)*86400000;
          const missing=c?.enabled?Object.values(state.records).filter(r=>r.type==="workout"&&Date.parse(r.start)>=cutoff&&
            !state.tombstones[r.id]&&!c.entries[r.id]&&!c.blocked[r.id]).sort((a,b)=>b.start.localeCompare(a.start)||a.id.localeCompare(b.id)).slice(0,200).map(r=>r.id):[];
          return json(200,{...descriptor(state,c),deviceConsentId:device.consentId,missing});
        }
        if(id){
          eligibleRecord(state,id);
          const entry=c?.entries[id];if(!c||!entry)throw new HealthError(404,"No detailed recording has been synced for this workout.");
          const encoded=await payload(trackPath(scope,state.generation,c.epoch,entry));
          // A reset/deletion/replacement during the read must not publish stale data.
          const fresh=(await load(statePath)).state,fc=catalogFor(fresh);
          if(fresh.generation!==state.generation||fc?.epoch!==c.epoch||fc.entries[id]?.version!==entry.version||!fresh.records[id])throw new HealthError(409,"Workout storage changed during the download. Retry.");
          return json(200,{...descriptor(state,c),entry,payload:encoded});
        }
        // First status establishes the same generation used by native sync.
        if(!loaded.etag){try{await save(statePath,state,null);}catch(e){if(conflict(e))throw new HealthError(409,"Health storage changed. Refresh.");throw e;}}
        let offset=0;
        if(cursor){
          if(cursor.length>500||!/^[A-Za-z0-9_-]+$/.test(cursor))throw new HealthError(400,"Invalid workout cursor.");
          let v:unknown;try{v=JSON.parse(Buffer.from(cursor,"base64url").toString());}catch{throw new HealthError(400,"Invalid workout cursor.");}
          if(!object(v)||v.scope!==scope||v.generation!==state.generation||v.healthRevision!==state.revision||v.revision!==(c?.revision??null)||!Number.isSafeInteger(v.offset)||v.offset<0)throw new HealthError(409,"Workout catalog changed. Restart the download.");
          offset=v.offset;
        }
        const entries=Object.values(c?.entries??{}).filter(e=>state.records[e.id]?.type==="workout"&&!state.tombstones[e.id]).sort((a,b)=>a.id.localeCompare(b.id));
        if(offset>entries.length)throw new HealthError(400,"Invalid workout cursor offset.");
        const next=offset+TRACK_LIMITS.pageSize;
        return json(200,{...descriptor(state,c),entries:entries.slice(offset,next),nextCursor:next<entries.length?Buffer.from(JSON.stringify({scope,generation:state.generation,healthRevision:state.revision,revision:c?.revision??null,offset:next})).toString("base64url"):null});
      }
      if(!request||!uuid(request.generation)||!(request.revision===null||uuid(request.revision)))throw new HealthError(400,"Refresh workout sync status first.");
      for(let attempt=0;attempt<6;attempt++){
        const loaded=await load(statePath),state=loaded.state,existing=catalogFor(state);
        if(trackCleanupPending(state))await drainTrackCleanup(store,scope,state);
        if(state.generation!==request.generation)throw new HealthError(409,"Cloud Health was reset. Enable detailed sharing again.");
        const c=existing??newTrackCatalog();
        if(req.method==="POST"){
          if(id||!exact(request,["generation","revision","enabled","includeGps"])||typeof request.enabled!=="boolean"||typeof request.includeGps!=="boolean"||(!request.enabled&&request.includeGps))throw new HealthError(400,"Explicit detailed sharing settings are required.");
          if((existing?.revision??null)!==request.revision)throw new HealthError(409,"Detailed sharing changed. Review settings again.");
          c.enabled=request.enabled;c.includeGps=request.includeGps;c.consentId=randomUUID();c.revision=randomUUID();state.trackCatalog=c;
          try{await save(statePath,state,loaded.etag);return json(200,descriptor(state,c));}catch(e){if(conflict(e))continue;throw e;}
        }
        if(req.method==="DELETE"){
          if(!exact(request,["generation","revision"])||(existing?.revision??null)!==request.revision)throw new HealthError(409,"Detailed storage changed. Refresh before deleting.");
          const removed=id?state.generation+"/"+c.epoch+"/"+id+"/":state.generation+"/"+c.epoch+"/";
          queueTrackCleanup(state,[removed]);
          if(id){delete c.entries[id];c.blocked[id]=true;c.revision=randomUUID();state.trackCatalog=c;}
          else{state.trackCatalog=newTrackCatalog();}
          try{await save(statePath,state,loaded.etag);}catch(e){if(conflict(e))continue;throw e;}
          const cleaned=await drainTrackCleanup(store,scope,state);
          return json(200,{...descriptor(state,state.trackCatalog),deleted:true,cleanupPending:!cleaned});
        }
        if(req.method!=="PUT"||!id||!exact(request,["generation","revision","epoch","consentId","expectedDigest","digest","payload","encoding","deviceId","deviceConsentId"])||
           !validDigest(request.digest)||!(request.expectedDigest===null||validDigest(request.expectedDigest)))throw new HealthError(400,"Invalid workout upload.");
        if(!existing?.enabled||existing.epoch!==request.epoch||existing.consentId!==request.consentId||existing.blocked[id])throw new HealthError(403,"Detailed sharing is disabled or this recording was deleted.");
        const native=request.encoding==="native-deflate";
        if(native){
          if(!uuid(request.deviceId)||!uuid(request.deviceConsentId)||!state.devices[request.deviceId]?.enabled||
            state.devices[request.deviceId]?.consentId!==request.deviceConsentId)throw new HealthError(403,"This iPhone's Apple Health sharing is not active.");
          if(request.expectedDigest!==null)throw new HealthError(409,"Native delivery creates missing recordings only.");
        }else if(request.encoding!==undefined||request.deviceId!==undefined||request.deviceConsentId!==undefined)throw new HealthError(400,"Invalid recording encoding or device fields.");
        const record=eligibleRecord(state,id);
        const decoded=decodeTrack(request.payload,record,c.includeGps,native?"native-deflate":"gzip");
        if(decoded.digest!==request.digest)throw new HealthError(422,"Workout recording integrity check failed.");
        const prior=c.entries[id];
        if(prior?.digest===decoded.digest)return json(200,{...descriptor(state,c),entry:prior});
        if((prior?.digest??null)!==request.expectedDigest)throw new HealthError(409,"A different recording is already synced. Refresh before trying again.");
        // A catalog revision may change because another workout uploaded.
        // The consent and generation are re-read, and the per-workout expected
        // digest protects concurrent versions. A disable cannot be bypassed.
        if(prior){
          const old=decodeTrack(await payload(trackPath(scope,state.generation,c.epoch,prior)),record,true);
          if(old.digest!==prior.digest||!isAdditiveTrack(old.track,decoded.track))throw new HealthError(409,"The cloud already has different recorded measurements. Both copies are kept; automatic replacement is refused.");
        }
        const entry:CloudTrackEntry={id,digest:decoded.digest,bytes:decoded.bytes,plainBytes:decoded.plainBytes,points:decoded.coverage.points,events:decoded.coverage.events,gps:decoded.coverage.gps>0,format:decoded.track.format,updatedAt:new Date().toISOString(),version:randomUUID()};
        if(!prior&&Object.keys(c.entries).length>=TRACK_LIMITS.entries)throw new HealthError(413,"Workout catalog capacity reached.");
        staged=trackPath(scope,state.generation,c.epoch,entry);
        await store.put(staged,decoded.storedPayload,{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:"text/plain"});
        c.entries[id]=entry;c.revision=randomUUID();state.trackCatalog=c;
        if(prior)queueTrackCleanup(state,[state.generation+"/"+c.epoch+"/"+id+"/"+prior.version+".gz.b64"]);
        try{await save(statePath,state,loaded.etag);committed=true;}
        catch(e){
          if(conflict(e)){await remove([staged]);staged=undefined;continue;}
          // A network error may mean the CAS was committed but the response
          // was lost. Never delete an object that the catalog might reference.
          committed=true;
          try{
            const verified=(await load(statePath)).state,vc=catalogFor(verified);
            if(verified.generation===state.generation&&vc?.epoch===c.epoch&&vc.entries[id]?.version===entry.version)
              return json(200,{...descriptor(verified,vc),entry});
          }catch{/* An exact retry will verify the committed digest. */}
          throw e;
        }
        if(prior)await drainTrackCleanup(store,scope,state);
        return json(200,{...descriptor(state,c),entry});
      }
      throw new HealthError(503,"Workout storage is busy. Retry.");
    }catch(error){
      if(staged&&!committed)await remove([staged]);
      const status=error instanceof AppAuthError||error instanceof HealthError?error.status:502;
      console.warn("workout_track_request_rejected",{status,category:error instanceof Error?error.name:"UnknownError"});
      return json(status,{error:error instanceof AppAuthError||error instanceof HealthError?error.message:"Private workout storage is temporarily unavailable."});
    }
  };
}
export default createWorkoutTrackHandler({get,put,del,list});
