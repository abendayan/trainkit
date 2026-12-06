import {useEffect,useRef,useState} from "react";
import type {Dispatch,SetStateAction} from "react";
import type {AppState} from "../../types";
import {captureRequestSession} from "../auth/session";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import {currentHealthReadEpoch} from "./healthCloud";
import {currentHealthProgress,HEALTH_PROGRESS_EVENT} from "./healthRefresh";
import {snapshotGeneration} from "./backup";
import {nativeHealthAvailable} from "./bridge";
import {isCloudBacked,sameCloudTrack,trackCoverage} from "../../coaching/tracks";
import {trackSignature} from "../../coaching/segmentation";
import {attachCloudRecording,cacheCloudTrack,cachedCloudTrack,cloudWorkingSet,downloadCloudTrack,healthTrackId,pointer,readTrackCatalog,reconcileCloudCatalog,removeCloudCache,trimCloudWorkingSet,uploadCloudTrack,TrackCloudError} from "./trackCloud";
import type {TrackCatalog,TrackStatus} from "./trackCloud";

export const TRACK_CLOUD_EVENT="trainkit-workout-cloud-status";
const TRACK_CLOUD_REQUEST_EVENT="trainkit-workout-cloud-request";
export type TrackCloudProgress={catalog?:TrackCatalog;settings?:TrackStatus;busy:boolean;loaded:number;wanted:number;message?:string;error?:string;catalogChecking?:boolean;catalogCheckedAt?:string;catalogCheck?:{generation:number;error?:string}};
const blank=():TrackCloudProgress=>({busy:false,loaded:0,wanted:0});
let registered:{epoch:number;generation:number;value:TrackCloudProgress}|undefined;
function registry(){
  const epoch=getAccountScopeEpoch();
  if(!registered||registered.epoch!==epoch)registered={epoch,generation:0,value:blank()};
  return registered;
}
const emit=()=>window.dispatchEvent(new Event(TRACK_CLOUD_EVENT));
export function refreshWorkoutCloud(){
  const r=registry();r.generation++;r.value={...r.value,error:undefined,message:undefined};emit();
  window.dispatchEvent(new Event(TRACK_CLOUD_REQUEST_EVENT));
}
/** A manual sync waits for a fresh catalog response, not just a queued
 * request. A catalog check does not imply that all recordings are uploaded. */
export function requestWorkoutCloudCatalogRefresh():Promise<TrackCatalog>{
  const account=captureRequestSession(),r=registry();
  refreshWorkoutCloud();
  const generation=r.generation;
  return new Promise((resolve,reject)=>{
    let timer:ReturnType<typeof setTimeout>;
    const finish=(error?:Error,catalog?:TrackCatalog)=>{
      clearTimeout(timer);window.removeEventListener(TRACK_CLOUD_EVENT,observe);
      if(error)reject(error);else resolve(catalog!);
    };
    const observe=()=>{
      try{account.assertCurrent();if(registry()!==r||r.generation!==generation)throw new Error("Recording check was superseded. Refresh again.");}
      catch(e){finish(e instanceof Error?e:new Error("Recording check cancelled."));return;}
      const check=r.value.catalogCheck;
      if(check?.generation!==generation)return;
      if(check.error)finish(new Error(check.error));
      else if(r.value.catalog)finish(undefined,r.value.catalog);
    };
    timer=setTimeout(()=>finish(new Error("Recording check is still waiting for the sync queue. Check the progress and retry if needed.")),60000);
    window.addEventListener(TRACK_CLOUD_EVENT,observe);observe();
  });
}
/** Confirmed settings are visible immediately; fence any older catalog read. */
export function publishWorkoutCloudSettings(settings:TrackStatus){
  const r=registry(),old=r.value.catalog;
  const same=old?.generation===settings.generation&&old?.epoch===settings.epoch;
  r.generation++;
  r.value={...r.value,settings,catalog:same&&old?{...old,...settings}:undefined,error:undefined,message:undefined};
  emit();
}
export function currentWorkoutCloud(){return registry().value;}
export function useWorkoutCloudProgress(){
  const [value,setValue]=useState(currentWorkoutCloud);
  useEffect(()=>{const epoch=getAccountScopeEpoch(),update=()=>{if(epoch===getAccountScopeEpoch())setValue(currentWorkoutCloud());};update();window.addEventListener(TRACK_CLOUD_EVENT,update);return()=>window.removeEventListener(TRACK_CLOUD_EVENT,update);},[]);
  return value;
}
let tail:Promise<unknown>=Promise.resolve();
function exclusive<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>{});return next;}

/** One foreground, account-fenced queue. Catalog reads are independent of
 * aggregate pagination. Local unsynced tracks are only migrated on exact
 * acknowledgement; failures retain them for retry/export. */
export function useCloudWorkoutTracks(state:AppState,setState:Dispatch<SetStateAction<AppState>>,disabled:boolean,today:string,priorityId?:string,blocked=false){
  const latest=useRef({state,setState,disabled,today,priorityId,blocked});
  latest.current={state,setState,disabled,today,priorityId,blocked};
  useEffect(()=>{
    if(disabled)return;
    const account=captureRequestSession(),r=registry();
    let active=true,running=false,lastRead=0,seenGeneration=-1,readEpoch=-1;
    let catalog:TrackCatalog|undefined;
    const attempted=new Set<string>();
    const current=()=>{try{account.assertCurrent();return active&&registry()===r&&!latest.current.disabled;}catch{return false;}};
    const allowed=()=>current()&&!latest.current.blocked&&document.visibilityState!=="hidden"&&!latest.current.state.connections?.healthCloudPaused;
    const publish=(patch:Partial<TrackCloudProgress>)=>{if(current()){r.value={...r.value,...patch,...(patch.catalog?{settings:patch.catalog}:{})};emit();}};
    const tick=async()=>{
      if(!allowed()||running)return;
      const sharing=currentHealthReadEpoch(),restore=snapshotGeneration(),revision=r.generation;
      const fence=()=>allowed()&&currentHealthReadEpoch()===sharing&&snapshotGeneration()===restore&&r.generation===revision;
      if(seenGeneration!==revision||readEpoch!==sharing){
        seenGeneration=revision;readEpoch=sharing;lastRead=0;attempted.clear();catalog=undefined;
      }
      running=true;
      let checkingCatalog=false;
      try{
        if(!catalog&&lastRead&&Date.now()-lastRead<15000)return;
        if(!catalog||Date.now()-lastRead>=30000){
          checkingCatalog=true;publish({catalogChecking:true});
          const value=await exclusive(async()=>{if(!fence())throw new Error("Workout sync cancelled.");return readTrackCatalog(account);});
          if(!fence())return;
          const old=catalog;catalog=value;lastRead=Date.now();
          if(old?.revision!==catalog.revision||old?.generation!==catalog.generation)attempted.clear();
          // Remove cached acknowledged copies for retired versions. Never
          // delete a local original that has not been uploaded exactly.
          const live=latest.current.state;
          const next=reconcileCloudCatalog(live,catalog);
          const changed=live.workouts.filter((w,i)=>w.cloudTrack&&!sameCloudTrack(w.cloudTrack,next.workouts[i]?.cloudTrack));
          for(const w of changed){const id=healthTrackId(w);if(id&&fence())await removeCloudCache(id).catch(()=>{});}
          if(!fence())return;
          const captured=catalog;
          if(next!==live)latest.current.setState(prev=>fence()?reconcileCloudCatalog(prev,captured):prev);
          publish({catalog,error:undefined,catalogCheckedAt:new Date().toISOString(),catalogCheck:{generation:revision},catalogChecking:false});
          checkingCatalog=false;
          // Wait for React to publish new metadata before selecting work.
          if(next!==live)return;
        }
        if(!catalog||!fence())return;
        const value=catalog,live=latest.current.state,priority=latest.current.priorityId;
        const entries=new Map(value.entries.map(e=>[e.id,e]));
        const owned=new Set(live.connections?.healthCloud?.workoutIds??[]),ignored=new Set(live.insights?.excludedWorkoutIds??[]);
        const wanted=cloudWorkingSet(live,latest.current.today,priority);
        const trimmed=trimCloudWorkingSet(live,wanted);
        if(trimmed!==live){latest.current.setState(prev=>fence()?trimCloudWorkingSet(prev,wanted):prev);return;}
        const eligible=live.workouts.filter(w=>owned.has(w.id)&&!ignored.has(w.id)&&!w.nativeDetailsDisabled&&healthTrackId(w))
          .sort((a,b)=>Number(b.id===priority)-Number(a.id===priority)||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
        const loaded=eligible.filter(w=>wanted.has(w.id)&&!!w.track).length;
        publish({wanted:wanted.size,loaded});
        // First hydrate the selected report, then migrate pending originals,
        // then prefetch a bounded recent history.
        const downloads=eligible.filter(w=>!w.track&&w.cloudTrack&&wanted.has(w.id)&&entries.has(healthTrackId(w)!));
        const uploads=value.enabled&&(!nativeHealthAvailable()||currentHealthProgress().nativeStatus?.enabled===true)
          ?eligible.filter(w=>w.track&&!isCloudBacked(w)):[];
        const uploadKey=(w:typeof eligible[number])=>"up:"+w.id+":"+trackSignature(w.track!)+":"+entries.get(healthTrackId(w)!)?.version+":"+value.consentId;
        const downloadKey=(w:typeof eligible[number])=>"down:"+w.id+":"+w.cloudTrack!.version;
        const first=downloads.find(w=>w.id===priority&&!attempted.has(downloadKey(w)));
        const up=uploads.find(w=>!attempted.has(uploadKey(w)));
        const down=first??(!up?downloads.find(w=>!attempted.has(downloadKey(w))):undefined);
        if(!up&&!down)return;
        if(down){
          const key=downloadKey(down),id=healthTrackId(down)!,entry=entries.get(id)!,ref=pointer(value,entry);
          attempted.add(key);publish({busy:true,message:"Loading recorded workout details…"});
          let track=await cachedCloudTrack(down,ref).catch(()=>undefined);
          if(!fence()){attempted.delete(key);return;}
          if(!track){
            const result=await exclusive(async()=>{if(!fence())throw new Error("Workout sync cancelled.");return downloadCloudTrack(down,value,entry,account);});
            if(!fence()){attempted.delete(key);return;}
            track=result.track;
            await cacheCloudTrack(id,ref,result.payload).catch(()=>{});
          }
          if(!fence()){attempted.delete(key);return;}
          const selected=track;
          latest.current.setState(prev=>{
            if(!fence())return prev;
            const w=prev.workouts.find(x=>x.id===down.id);
            if(!w||!sameCloudTrack(w.cloudTrack,ref))return prev;
            return attachCloudRecording(prev,down.id,undefined,ref,selected);
          });
          publish({message:"Recorded workout details loaded.",error:undefined});
        }else if(up){
          const key=uploadKey(up),id=healthTrackId(up)!,original=up.track!,entry=entries.get(id);
          attempted.add(key);publish({busy:true,message:"Saving a workout recording to your private account…"});
          const result=await exclusive(async()=>{if(!fence())throw new Error("Workout sync cancelled.");return uploadCloudTrack(up,value,entry,account);});
          if(!fence()){attempted.delete(key);return;}
          const ref=pointer(result.status,result.entry);
          await cacheCloudTrack(id,ref,result.encoded.payload).catch(()=>{});
          if(!fence()){attempted.delete(key);return;}
          const mergedEntries=value.entries.filter(e=>e.id!==id);mergedEntries.push(result.entry);
          catalog={...result.status,entries:mergedEntries};
          if(!result.exact)attempted.add("up:"+up.id+":"+trackSignature(original)+":"+result.entry.version+":"+result.status.consentId);
          latest.current.setState(prev=>fence()?attachCloudRecording(prev,up.id,original,ref,result.exact?original:result.track,result.exact):prev);
          publish({catalog,message:result.exact?"Recording saved and verified.":"Non-route details synced; the full original remains local.",error:undefined});
        }
      }catch(e){
        if(fence()){
          if(e instanceof TrackCloudError&&e.status===409)lastRead=0;
          const error=e instanceof Error?e.message.slice(0,300):"Workout detail sync could not finish. Local recordings were kept.";
          publish({error,...(checkingCatalog?{catalogCheck:{generation:revision,error}}:{})});
          if(!catalog)lastRead=Date.now();
        }
      }finally{running=false;if(current())publish({busy:false,catalogChecking:false});}
    };
    const trigger=()=>{void tick();};
    const resume=()=>{if(document.visibilityState!=="hidden"){lastRead=0;attempted.clear();trigger();}};
    const health=()=>{if(currentHealthReadEpoch()!==readEpoch)lastRead=0;trigger();};
    const interval=window.setInterval(trigger,2500);
    window.addEventListener(TRACK_CLOUD_REQUEST_EVENT,trigger);
    window.addEventListener("online",resume);window.addEventListener("trainkit-foreground",resume);window.addEventListener(HEALTH_PROGRESS_EVENT,health);
    document.addEventListener("visibilitychange",resume);
    trigger();
    return()=>{active=false;clearInterval(interval);window.removeEventListener(TRACK_CLOUD_REQUEST_EVENT,trigger);window.removeEventListener("online",resume);window.removeEventListener("trainkit-foreground",resume);window.removeEventListener(HEALTH_PROGRESS_EVENT,health);document.removeEventListener("visibilitychange",resume);if(registry()===r){r.value=blank();emit();}};
  },[disabled]);
}
