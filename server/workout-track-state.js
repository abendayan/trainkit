import { createHash, randomUUID } from "node:crypto";
import { gunzipSync, inflateSync, inflateRawSync, gzipSync } from "node:zlib";
import { validWorkoutTrack, trackCoverage } from "./track-schema.js";
/** @typedef {import("../src/coaching/tracks.js").WorkoutTrack} WorkoutTrack */
import { HealthError, object, uuid } from "./health-state.js";
/** @typedef {import("./health-state.js").HealthRecord} HealthRecord */
/** @typedef {import("./health-state.js").HealthState} HealthState */

export const TRACK_LIMITS = Object.freeze({ bodyBytes:3_700_000, compressedBytes:2_750_000, plainBytes:16*1024*1024, entries:50_000, pageSize:500 });
/** @typedef {{id:string,digest:string,bytes:number,plainBytes:number,points:number,events:number,gps:boolean,format:WorkoutTrack["format"],updatedAt:string,version:string}} CloudTrackEntry */
/** @typedef {{version:1,epoch:string,revision:string,consentId:string,enabled:boolean,includeGps:boolean,entries:Record<string,CloudTrackEntry>,blocked:Record<string,true>}} TrackCatalog */
/** @returns {TrackCatalog} */
export const newTrackCatalog=()=>({version:1,epoch:randomUUID(),revision:randomUUID(),consentId:randomUUID(),enabled:false,includeGps:false,entries:{},blocked:{}});
export const digestPattern=/^[a-f0-9]{64}$/;
/** @param {unknown} v @returns {v is string} */
export const validDigest=(v)=>typeof v==="string"&&digestPattern.test(v);
/** @param {unknown} v @returns {v is CloudTrackEntry} */
export function validCloudEntry(v){
  return object(v)&&uuid(v.id)&&uuid(v.version)&&validDigest(v.digest)&&
    Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=TRACK_LIMITS.compressedBytes&&
    Number.isSafeInteger(v.plainBytes)&&v.plainBytes>0&&v.plainBytes<=TRACK_LIMITS.plainBytes&&
    Number.isSafeInteger(v.points)&&v.points>=0&&v.points<=60000&&Number.isSafeInteger(v.events)&&v.events>=0&&v.events<=4000&&
    typeof v.gps==="boolean"&&["healthkit","tcx","fit"].includes(v.format)&&typeof v.updatedAt==="string"&&Number.isFinite(Date.parse(v.updatedAt));
}
/** @param {HealthState} state @returns {TrackCatalog|undefined} */
export function catalogFor(state){
  const c=state.trackCatalog;
  if(c===undefined)return;
  if(!object(c)||c.version!==1||!uuid(c.epoch)||!uuid(c.revision)||!uuid(c.consentId)||typeof c.enabled!=="boolean"||typeof c.includeGps!=="boolean"||!object(c.entries)||!object(c.blocked)||
     Object.keys(c.entries).length>TRACK_LIMITS.entries||Object.keys(c.blocked).length>100000||
     !Object.entries(c.entries).every(([id,v])=>uuid(id)&&validCloudEntry(v)&&v.id===id)||
     !Object.entries(c.blocked).every(([id,v])=>uuid(id)&&v===true))throw new Error("Invalid workout track catalog");
  return c;
}
/** @param {string} scope @param {string} generation @param {string} [epoch] */
export const trackPrefix=(scope,generation,epoch)=>"health/accounts/"+scope+"/tracks/"+generation+"/"+(epoch?epoch+"/":"");
/** @param {string} scope @param {string} generation @param {string} epoch @param {Pick<CloudTrackEntry,"id"|"version">} entry */
export const trackPath=(scope,generation,epoch,entry)=>trackPrefix(scope,generation,epoch)+entry.id+"/"+entry.version+".gz.b64";
/** @param {HealthState} state @param {string} id @returns {HealthRecord} */
export const eligibleRecord=(state,id)=>{
  const record=state.records[id];
  if(!record||record.type!=="workout"||state.tombstones[id])throw new HealthError(404,"This Health workout is not in your synced account.");
  return record;
};
const topKeys=["version","format","startMs","points","laps","seriesSources","workoutEndMs","events","nativeRead"];
/** @param {unknown} payload @param {HealthRecord} record @param {boolean} includeGps @param {"gzip"|"native-deflate"} [encoding] */
export function decodeTrack(payload,record,includeGps,encoding="gzip"){
  if(typeof payload!=="string"||payload.length>Math.ceil(TRACK_LIMITS.compressedBytes/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(payload))throw new HealthError(400,"Invalid compressed workout recording.");
  const bytes=Buffer.from(payload,"base64");
  if(bytes.length>TRACK_LIMITS.compressedBytes||bytes.toString("base64")!==payload)throw new HealthError(413,"Workout recording exceeds the transfer limit.");
  /** @type {Buffer} */ let plain;
  /** @type {unknown} */ let track;
  try{
    const options={maxOutputLength:TRACK_LIMITS.plainBytes};
    if(encoding==="gzip")plain=gunzipSync(bytes,options);
    else{
      // Foundation's zlib representation can be raw DEFLATE. Accept the
      // wrapped variant too; both are bounded and normalized to gzip.
      try{plain=inflateRawSync(bytes,options);}catch{plain=inflateSync(bytes,options);}
    }
    track=JSON.parse(plain.toString("utf8"));
  }catch{throw new HealthError(400,"Invalid or oversized workout recording.");}
  if(!validWorkoutTrack(track)||Object.keys(track).some(k=>!topKeys.includes(k))||
     track.laps.some(l=>Object.keys(l).some(k=>!["startMs","durationSec","distanceM"].includes(k)))||
     (track.nativeRead&&Object.keys(track.nativeRead).some(k=>!["version","routeRequested","warnings"].includes(k))))throw new HealthError(400,"Invalid workout recording schema.");
  const start=Date.parse(record.start),end=Date.parse(record.end);
  if(Math.abs(track.startMs-start)>1500||
     (track.workoutEndMs!==undefined&&Math.abs(track.workoutEndMs-end)>2000)||
     track.points.some(p=>p.timeMs<start-1500||(p.sampleEndMs??p.timeMs)>end+2000)||
     track.laps.some(l=>l.startMs<start-1500||l.startMs>end+2000)||
     track.events?.some(e=>e.startMs<start-1500||e.endMs>end+2000))
    throw new HealthError(422,"The recording clock does not match the synced workout.");
  const coverage=trackCoverage(track);
  if(!includeGps&&track.points.some(p=>p.latitude!==undefined||p.longitude!==undefined||p.altitudeM!==undefined||p.horizontalAccuracyM!==undefined||p.verticalAccuracyM!==undefined||p.gpsSpeedMps!==undefined))throw new HealthError(403,"Precise route and route-derived data sharing has not been enabled.");
  const stored=encoding==="gzip"?bytes:gzipSync(plain,{level:6});
  if(stored.length>TRACK_LIMITS.compressedBytes)throw new HealthError(413,"Workout recording exceeds the stored size limit.");
  return {track,digest:createHash("sha256").update(plain).digest("hex"),bytes:stored.length,plainBytes:plain.length,coverage,storedPayload:stored.toString("base64")};
}
/** @param {unknown} v @returns {string} */
function stable(v){
  if(Array.isArray(v))return "["+v.map(stable).join(",")+"]";
  if(object(v))return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+stable(v[k])).join(",")+"}";
  return JSON.stringify(v)??"null";
}
/** An automatic update may add missing measurements, not rewrite existing
 * values, lap/event identities or discard a previously uploaded route.
 * Segment bookkeeping can change when genuine pause events are added. */
/** @param {WorkoutTrack} old @param {WorkoutTrack} next @returns {boolean} */
export function isAdditiveTrack(old,next){
  if(old.format!==next.format||old.startMs!==next.startMs||
      (old.workoutEndMs!==undefined&&old.workoutEndMs!==next.workoutEndMs))return false;
  const counts=/** @type {Map<string,number>} */ (new Map());
  /** @param {WorkoutTrack} track @param {boolean} consume */
  const measure=(track,consume)=>{
    /** @param {string} key */
    const one=(key)=>{
      const n=counts.get(key)??0;
      if(consume){if(n===0)return false;counts.set(key,n-1);}
      else counts.set(key,n+1);
      return true;
    };
    for(const p of track.points)for(const [k,v] of Object.entries(p)){
      if(["timeMs","sampleEndMs","segment"].includes(k))continue;
      if(!one("p:"+p.timeMs+":"+(p.sampleEndMs??p.timeMs)+":"+k+":"+v))return false;
    }
    for(const l of track.laps)if(!one("l:"+stable(l)))return false;
    for(const e of track.events??[])if(!one("e:"+stable(e)))return false;
    return true;
  };
  if(!measure(next,false)||!measure(old,true))return false;
  for(const [k,v] of Object.entries(old.seriesSources??{}))if(next.seriesSources?.[k]!==v)return false;
  return true;
}
