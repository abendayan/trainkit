import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
import {gzipSync,deflateRawSync,gunzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {createWorkoutTrackHandler} from "../../api/workout-tracks";
import {createHealthHandler} from "../../api/health.js";
import {AppAuthError} from "../../api/auth-session.js";
import {healthScope,newHealthState} from "../../server/health-state.js";
import {decodeTrack,isAdditiveTrack} from "../../server/workout-track-state.js";
import type {WorkoutTrack} from "../coaching/tracks";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const start=Date.parse("2026-12-01T09:00:00Z");
const record=(n=1)=>({id:id(n),type:"workout" as const,sourceName:"Watch",sourceBundle:"watch",start:new Date(start).toISOString(),end:new Date(start+3600000).toISOString(),day:"2026-12-01",sport:"run" as const,durationMin:60,distanceKm:10});
const track:WorkoutTrack={version:1,format:"healthkit",startMs:start,workoutEndMs:start+3600000,points:[{timeMs:start,segment:0,heartRate:140},{timeMs:start+1000,segment:0,heartRate:141}],laps:[],events:[{kind:"segment",startMs:start,endMs:start+600000}],nativeRead:{version:2,routeRequested:false}};
const encode=(t:WorkoutTrack)=>{const plain=Buffer.from(JSON.stringify(t));return {digest:createHash("sha256").update(plain).digest("hex"),payload:gzipSync(plain).toString("base64")};};
function fixture(){
  let version=0;
  const entries=new Map<string,{text:string;etag:string}>();
  const store={
    get:vi.fn(async(path:string,_options:unknown)=>{const e=entries.get(path);if(!e)return null;return {statusCode:200,blob:{size:Buffer.byteLength(e.text),etag:e.etag},stream:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(e.text));c.close();}})};}),
    put:vi.fn(async(path:string,text:string,options:{ifMatch?:string;allowOverwrite:boolean})=>{await Promise.resolve();const old=entries.get(path);if(options.ifMatch&&old?.etag!==options.ifMatch||!options.allowOverwrite&&old){const e=new Error("precondition");e.name="BlobPreconditionFailedError";throw e;}entries.set(path,{text,etag:"v"+(++version)});return {};}),
    list:vi.fn(async({prefix}:{prefix:string})=>({blobs:[...entries.keys()].filter(k=>k.startsWith(prefix)).map(pathname=>({pathname})),hasMore:false})),
    del:vi.fn(async(paths:string|string[])=>{for(const p of Array.isArray(paths)?paths:[paths])entries.delete(p);})
  };
  const auth=async(req:IncomingMessage)=>{const token=req.headers.authorization;if(!["Bearer a","Bearer b"].includes(String(token)))throw new AppAuthError(401,"Invalid app session");return {userId:token==="Bearer a"?"a":"b",email:"test@example.test"};};
  const detail=createWorkoutTrackHandler(store as unknown as Parameters<typeof createWorkoutTrackHandler>[0],auth);
  const health=createHealthHandler(store as unknown as Parameters<typeof createHealthHandler>[0],auth);
  function seed(user="a",records=[record()]){const state=newHealthState();for(const r of records)state.records[r.id]=r;entries.set("health/accounts/"+healthScope(user)+"/state-v1.json",{text:JSON.stringify(state),etag:"v"+(++version)});return state;}
  async function request(method="GET",body?:unknown,opts:{user?:string;query?:string;health?:boolean;origin?:string}={}){
    let status=0,text="";const headers=new Map<string,unknown>();
    const req={method,body,url:(opts.health?"/api/health":"/api/workout-tracks")+(opts.query??""),headers:{authorization:"Bearer "+(opts.user??"a"),...(opts.origin?{origin:opts.origin}:{})}};
    const res={setHeader(k:string,v:unknown){headers.set(k.toLowerCase(),v);},writeHead(n:number,h:Record<string,unknown>={}){status=n;for(const [k,v] of Object.entries(h))headers.set(k.toLowerCase(),v);},end(v?:string){text=v??"";}};
    await (opts.health?health:detail)(req as unknown as IncomingMessage,res as unknown as ServerResponse);
    return {status,data:text?JSON.parse(text):null,headers};
  }
  async function configure(gps=false,user="a"){
    const s=(await request("GET",undefined,{user})).data;
    const res=await request("POST",{generation:s.generation,revision:s.revision,enabled:true,includeGps:gps},{user});
    expect(res.status).toBe(200);return res.data;
  }
  function upload(s:any,t=track,expectedDigest:string|null=null,user="a",n=1){return request("PUT",{generation:s.generation,revision:s.revision,epoch:s.epoch,consentId:s.consentId,expectedDigest,...encode(t)},{query:"?id="+id(n),user});}
  return {seed,request,configure,upload,entries,store};
}
beforeEach(()=>vi.stubEnv("BLOB_READ_WRITE_TOKEN","test"));
afterEach(()=>vi.unstubAllEnvs());
describe("private per-workout recording storage",()=>{
  it("authenticates every method and isolates account storage before reading details",async()=>{
    const f=fixture();f.seed();f.seed("b",[record(2)]);
    expect((await f.request("GET",undefined,{user:"forged"})).status).toBe(401);
    expect(f.store.get).not.toHaveBeenCalled();
    expect((await f.request("GET",undefined,{origin:"https://bad.example"})).status).toBe(403);
    const s=await f.configure();expect((await f.upload(s)).status).toBe(200);
    expect((await f.request("GET",undefined,{user:"b",query:"?id="+id(1)})).status).toBe(404);
    expect((await f.request("GET",undefined,{user:"b"})).data.entries).toEqual([]);
    const read=await f.request("GET",undefined,{query:"?id="+id(1)});
    expect(read.headers.get("cache-control")).toBe("private, no-store");
    expect(read.data.payload).toBe(encode(track).payload);
    expect([...f.entries.keys()].filter(p=>p.includes("/tracks/"))).toHaveLength(1);
    const summary=(await f.request("GET",undefined,{health:true})).data;
    expect(summary.records).toEqual([record()]);expect(summary.entries).toBeUndefined();
  });
  it("requires explicit consent and GPS scope, validates clocks and hashes, and makes exact retry idempotent",async()=>{
    const f=fixture();const state=f.seed();
    expect((await f.upload({generation:state.generation,revision:null})).status).toBe(403);
    const s=await f.configure();
    const gps:WorkoutTrack={...track,points:[...track.points,{timeMs:start+2000,segment:0,latitude:32,longitude:34}]};
    expect((await f.upload(s,gps)).status).toBe(403);
    expect((await f.upload(s,{...track,points:[...track.points,{timeMs:start+2000,segment:0,altitudeM:20}]})).status).toBe(403);
    expect((await f.upload(s,{...track,startMs:start-60000})).status).toBe(422);
    const first=await f.upload(s);expect(first.status).toBe(200);
    const puts=f.store.put.mock.calls.length;
    expect((await f.upload(s)).data.entry).toEqual(first.data.entry);
    expect(f.store.put.mock.calls.length).toBe(puts);
    expect((await f.request("PUT",{generation:s.generation,revision:s.revision,epoch:s.epoch,consentId:s.consentId,expectedDigest:null,...encode(track),digest:"0".repeat(64)},{query:"?id="+id(1)})).status).toBe(422);
  });
  it("accepts additive measurements using the expected digest and keeps conflicts intact",async()=>{
    const f=fixture();f.seed();const s=await f.configure();const first=await f.upload(s);
    const newer={...track,points:[...track.points,{timeMs:start+2000,segment:0,watts:200}]};
    expect((await f.upload(s,newer)).status).toBe(409);
    const uploaded=await f.upload(s,newer,first.data.entry.digest);
    expect(uploaded.status).toBe(200);
    expect((await f.request("GET")).data.entries[0].points).toBe(3);
    expect([...f.entries.keys()].filter(k=>k.includes("/tracks/"))).toHaveLength(1);
    expect((await f.upload(s,track,uploaded.data.entry.digest)).status).toBe(409);
  });
  it("fences stale consent, individual deletion and full Health deletion",async()=>{
    const f=fixture();f.seed();let s=await f.configure(true);await f.upload(s);
    const disabled=await f.request("POST",{generation:s.generation,revision:(await f.request()).data.revision,enabled:false,includeGps:false});
    expect(disabled.status).toBe(200);expect((await f.upload(s)).status).toBe(403);
    s=await f.configure();const old=s;
    const removed=await f.request("DELETE",{generation:s.generation,revision:s.revision},{query:"?id="+id(1)});
    expect(removed.status).toBe(200);expect(removed.data.cleanupPending).toBe(false);
    expect((await f.upload(s)).status).toBe(403);
    expect((await f.request("GET",undefined,{query:"?id="+id(1)})).status).toBe(404);
    expect([...f.entries.keys()].some(k=>k.includes("/tracks/"))).toBe(false);
    await f.request("DELETE",undefined,{health:true});
    expect((await f.upload(old)).status).toBe(409);
  });
  it("purges referenced and staged objects after deleting all Health records",async()=>{
    const f=fixture();f.seed();const s=await f.configure();await f.upload(s);
    const key=[...f.entries.keys()].find(k=>k.includes("/tracks/"))!;
    f.entries.set(key.replace(/[^/]+\.gz\.b64$/,id(999)+".gz.b64"),{text:"orphan",etag:"orphan"});
    expect((await f.request("DELETE",undefined,{health:true})).status).toBe(200);
    expect([...f.entries.keys()].filter(k=>k.includes("/tracks/"))).toHaveLength(0);
    expect((await f.request()).data.enabled).toBe(false);
  });
  it("keeps a committed recording when the catalog write acknowledgement is lost",async()=>{
    const f=fixture();f.seed();const s=await f.configure();
    const put=f.store.put.getMockImplementation()!;
    let lost=false;
    f.store.put.mockImplementation(async(path,text,options)=>{
      const result=await put(path,text,options);
      if(!lost&&path.endsWith("/state-v1.json")&&JSON.parse(text).trackCatalog?.entries?.[id(1)]){
        lost=true;throw new Error("network acknowledgement lost");
      }
      return result;
    });
    const first=await f.upload(s);expect(first.status).toBe(200);expect(lost).toBe(true);
    expect((await f.request("GET",undefined,{query:"?id="+id(1)})).data.payload).toBe(encode(track).payload);
    expect([...f.entries.keys()].filter(k=>k.includes("/tracks/"))).toHaveLength(1);
    expect((await f.upload(s)).data.entry).toEqual(first.data.entry);
  });
  it("delivers missing recordings to a currently consenting native device and normalizes DEFLATE",async()=>{
    const f=fixture();const health=f.seed();
    const device=id(101),consent=id(102);
    health.devices[device]={revision:1,enabled:true,consentId:consent,consent:{version:1,grantedAt:new Date().toISOString()},sequence:0,batchId:null,batchHash:null};
    const key="health/accounts/"+healthScope("a")+"/state-v1.json";
    f.entries.set(key,{text:JSON.stringify(health),etag:"native-seed"});
    const status=await f.configure();
    const query="?view=missing&deviceId="+device+"&historyDays=84";
    const clock=vi.spyOn(Date,"now").mockReturnValue(start+86400000);
    try { expect((await f.request("GET",undefined,{query})).data.missing).toContain(id(1)); } finally { clock.mockRestore(); }
    const plain=Buffer.from(JSON.stringify(track));
    const body={generation:status.generation,revision:status.revision,epoch:status.epoch,consentId:status.consentId,expectedDigest:null,
      digest:createHash("sha256").update(plain).digest("hex"),payload:deflateRawSync(plain).toString("base64"),encoding:"native-deflate",deviceId:device,deviceConsentId:consent};
    expect((await f.request("PUT",{...body,deviceConsentId:id(999)},{query:"?id="+id(1)})).status).toBe(403);
    const uploaded=await f.request("PUT",body,{query:"?id="+id(1)});
    expect(uploaded.status).toBe(200);
    expect((await f.request("GET",undefined,{query})).data.missing).not.toContain(id(1));
    const download=await f.request("GET",undefined,{query:"?id="+id(1)});
    expect(gunzipSync(Buffer.from(download.data.payload,"base64"))).toEqual(plain);
    expect((await f.request("PUT",body,{query:"?id="+id(1)})).data.entry).toEqual(uploaded.data.entry);
    const stopped=JSON.parse(f.entries.get(key)!.text);stopped.devices[device].enabled=false;f.entries.set(key,{text:JSON.stringify(stopped),etag:"stopped"});
    expect((await f.request("GET",undefined,{query})).status).toBe(403);
    expect((await f.request("PUT",body,{query:"?id="+id(1)})).status).toBe(403);
  });
  it("rejects malformed compressed data and changes to original measurements",()=>{
    expect(()=>decodeTrack("abcd",record(),true)).toThrow();
    const changed={...track,points:track.points.map(p=>({...p,heartRate:150}))};
    expect(isAdditiveTrack(track,changed)).toBe(false);
    expect(isAdditiveTrack(track,{...track,points:track.points.map(p=>({...p,watts:200}))})).toBe(true);
  });
});
