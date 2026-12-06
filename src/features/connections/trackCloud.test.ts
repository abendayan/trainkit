import {describe,it,expect,vi} from "vitest";
import {initialState,parseBackup} from "../../lib/storage";
import type {Workout,AppState} from "../../types";
import type {WorkoutTrack,CloudTrackPointer} from "../../coaching/tracks";
import {compactCloudTracks,isCloudBacked,validCloudTrackPointer} from "../../coaching/tracks";
import {configureTrackCloud,encodeCloudTrack,decodeCloudTrack,withoutRoute,attachCloudRecording,reconcileCloudCatalog,cloudWorkingSet,trimCloudWorkingSet} from "./trackCloud";
import type {TrackCatalog} from "./trackCloud";
const uuid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const start=Date.parse("2026-12-06T06:00:00Z"),id="healthkit-"+uuid(1);
const track:WorkoutTrack={version:1,format:"healthkit",startMs:start,workoutEndMs:start+3600000,points:[{timeMs:start,segment:0,heartRate:140},{timeMs:start+1000,segment:0,latitude:32,longitude:34,altitudeM:20}],laps:[],events:[{kind:"segment",startMs:start,endMs:start+600000}],nativeRead:{version:2,routeRequested:true}};
const workout:Workout={id,date:"2026-12-06",startDate:new Date(start).toISOString(),sport:"run",durationMin:60,distanceKm:10,source:"apple-health",sourceName:"Watch",intent:"easy",notes:"Keep",track};
const state=(w:Workout=workout):AppState=>({...initialState(),workouts:[w],connections:{healthEnabled:true,healthStatus:"ready",healthCloud:{workoutIds:[w.id],dailyKeys:[],recoveryKeys:[]}}});
async function fixture(){
  const encoded=await encodeCloudTrack(track);
  const ref:CloudTrackPointer={generation:uuid(10),epoch:uuid(11),version:uuid(12),digest:encoded.digest,bytes:encoded.bytes,plainBytes:encoded.plainBytes,points:2,events:1,gps:true,format:"healthkit"};
  const catalog:TrackCatalog={generation:ref.generation,epoch:ref.epoch,revision:uuid(13),consentId:uuid(14),enabled:true,includeGps:true,entries:[{...ref,id:uuid(1),updatedAt:new Date(start).toISOString()}]};
  return {encoded,ref,catalog};
}
describe("cloud workout cache and migration",()=>{
  it("round trips exact compressed sensor values, events and original byte digest",async()=>{
    const {encoded,ref}=await fixture();
    expect(validCloudTrackPointer(ref)).toBe(true);
    expect(await decodeCloudTrack(encoded.payload,ref,workout)).toEqual(track);
    await expect(decodeCloudTrack(encoded.payload,{...ref,digest:"0".repeat(64)},workout)).rejects.toThrow(/integrity/);
    await expect(decodeCloudTrack(encoded.payload,ref,{...workout,startDate:new Date(start+60000).toISOString()})).rejects.toThrow(/match/);
  });
  it("redacts GPS-derived fields but keeps non-route readings and recorded intervals",()=>{
    const reduced=withoutRoute(track)!;
    expect(reduced.points).toEqual([{timeMs:start,segment:0,heartRate:140}]);
    expect(reduced.events).toEqual(track.events);
    expect(reduced.nativeRead?.routeRequested).toBe(false);
    expect(track.points).toHaveLength(2);
  });
  it("compacts only exact acknowledged objects and preserves annotations and unacknowledged originals",async()=>{
    const {ref}=await fixture(),original={...track,points:[...track.points]};
    const s=state({...workout,track:original});
    const next=attachCloudRecording(s,id,original,ref,original);
    expect(isCloudBacked(next.workouts[0])).toBe(true);
    const saved=compactCloudTracks(next);
    expect(saved.workouts[0]).toMatchObject({cloudTrack:ref,notes:"Keep"});
    expect(saved.workouts[0].track).toBeUndefined();
    expect(parseBackup(JSON.stringify(saved)).workouts[0].cloudTrack).toEqual(ref);
    const changed={...next,workouts:[{...next.workouts[0],track:{...original,points:[...original.points]}}]};
    expect(compactCloudTracks(changed).workouts[0].track).toBeDefined();
    expect(attachCloudRecording(changed,id,original,ref,original)).toBe(changed);
    const local={...track,points:[...track.points]};
    const redacted=attachCloudRecording(state({...workout,track:local}),id,local,ref,withoutRoute(local)!,false);
    expect(compactCloudTracks(redacted).workouts[0].track).toBe(local);
  });
  it("reconciles catalog deletion without deleting independent local originals",async()=>{
    const {catalog,ref}=await fixture(),original={...track,points:[...track.points]};
    const s=attachCloudRecording(state({...workout,track:original}),id,original,ref,original);
    const gone=reconcileCloudCatalog(s,{...catalog,entries:[]});
    expect(gone.workouts[0].track).toBeUndefined();expect(gone.workouts[0].cloudTrack).toBeUndefined();
    const independent=state({...workout,track:{...track},cloudTrack:ref});
    expect(reconcileCloudCatalog(independent,{...catalog,entries:[]}).workouts[0].track).toBeDefined();
  });
  it("prioritizes selected old workouts and evicts only hydrated copies",async()=>{
    const {ref,catalog}=await fixture(),original={...track};
    const old={...workout,date:"2026-01-01",track:undefined};
    const s=attachCloudRecording(state(old),id,undefined,ref,original);
    expect(cloudWorkingSet(s,"2026-12-06").size).toBe(0);
    expect(cloudWorkingSet(s,"2026-12-06",id).has(id)).toBe(true);
    expect(trimCloudWorkingSet(s,new Set()).workouts[0].track).toBeUndefined();
    expect(reconcileCloudCatalog(state(old),catalog).workouts[0].cloudTrack).toEqual(ref);
  });
});

describe("saving Apple Health consent",()=>{
  const session={userId:"test",sessionId:"session",epoch:1,assertCurrent:()=>{},authorization:async()=>"Bearer test"};
  const initial={generation:uuid(10),epoch:uuid(11),revision:uuid(12),consentId:uuid(13),enabled:false,includeGps:false};
  const saved={...initial,revision:uuid(14),consentId:uuid(15),enabled:true,includeGps:true};
  const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json"}});
  it("confirms changed settings without paging the entire workout catalog",async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(json({...initial,entries:[],nextCursor:"more"})).mockResolvedValueOnce(json(saved));
    vi.stubGlobal("fetch",fetcher);
    try{expect(await configureTrackCloud(true,true,session)).toEqual(saved);expect(fetcher).toHaveBeenCalledTimes(2);expect(fetcher.mock.calls[1][1].method).toBe("POST");}finally{vi.unstubAllGlobals();}
  });
  it("reads back a committed save after a network acknowledgement is lost",async()=>{
    const fetcher=vi.fn().mockRejectedValueOnce(new TypeError("Load failed")).mockResolvedValueOnce(json(saved));
    vi.stubGlobal("fetch",fetcher);
    try{expect(await configureTrackCloud(true,true,session,initial)).toEqual(saved);expect(fetcher).toHaveBeenCalledTimes(2);}finally{vi.unstubAllGlobals();}
  });
  it("retries a catalog-only revision conflict without overwriting changed consent",async()=>{
    const updated={...initial,revision:uuid(16)};
    const fetcher=vi.fn().mockResolvedValueOnce(json({error:"Conflict"},409)).mockResolvedValueOnce(json(updated)).mockResolvedValueOnce(json(saved));
    vi.stubGlobal("fetch",fetcher);
    try{expect(await configureTrackCloud(true,true,session,initial)).toEqual(saved);expect(JSON.parse(fetcher.mock.calls[2][1].body).revision).toBe(updated.revision);}finally{vi.unstubAllGlobals();}
    const different=vi.fn().mockResolvedValueOnce(json({error:"Conflict"},409)).mockResolvedValueOnce(json({...updated,consentId:uuid(17)}));
    vi.stubGlobal("fetch",different);
    try{await expect(configureTrackCloud(true,true,session,initial)).rejects.toThrow("Conflict");expect(different).toHaveBeenCalledTimes(2);}finally{vi.unstubAllGlobals();}
  });
});
