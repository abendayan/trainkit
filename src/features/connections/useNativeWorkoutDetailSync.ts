import {useEffect,useRef} from "react";
import type {Dispatch,SetStateAction} from "react";
import type {AppState} from "../../types";
import {accountStorageKey,getAccountScopeEpoch} from "../../lib/accountScope";
import {captureRequestSession} from "../auth/session";
import {nativeCall,nativeHealthAvailable} from "./bridge";
import {currentHealthProgress,HEALTH_PROGRESS_EVENT} from "./healthRefresh";
import {currentHealthReadEpoch} from "./healthCloud";
import {snapshotGeneration} from "./backup";
import {applyAutomaticDetail,defaultDetailPreferences,detailCandidates,parseDetailPreferences} from "./detailSync";
import type {DetailPreferences} from "./detailSync";

export const DETAIL_SYNC_EVENT="trainkit-native-detail-progress";
const DETAIL_SYNC_REQUEST_EVENT="trainkit-native-detail-request";
const KEY="health-workout-details-v2";
export function readDetailPreferences():DetailPreferences{
  try{return parseDetailPreferences(JSON.parse(localStorage.getItem(accountStorageKey(KEY))??"null"));}
  catch{return defaultDetailPreferences();}
}
type DetailProgress={busy:boolean;workoutId?:string;date?:string;message?:string;failed:number;remaining:number};
const blank=():DetailProgress=>({busy:false,failed:0,remaining:0});
let entry:{epoch:number;progress:DetailProgress;generation:number;forceId?:string}|undefined;
function scope(){
  const epoch=getAccountScopeEpoch();
  if(!entry||entry.epoch!==epoch)entry={epoch,progress:blank(),generation:0};
  return entry;
}
const emit=()=>window.dispatchEvent(new Event(DETAIL_SYNC_EVENT));
export const currentDetailProgress=()=>scope().progress;
export function retryNativeDetails(workoutId?:string){
  const s=scope();s.generation++;s.forceId=workoutId;s.progress=blank();emit();
  window.dispatchEvent(new Event(DETAIL_SYNC_REQUEST_EVENT));
}
export function writeDetailPreferences(p:DetailPreferences){
  localStorage.setItem(accountStorageKey(KEY),JSON.stringify(parseDetailPreferences(p)));
  retryNativeDetails();
}
export function stopNativeDetails(){
  // A cloud stop/delete action fences the pending read before native work
  // continues. If browser storage is unavailable, default consent is off.
  try{writeDetailPreferences({...readDetailPreferences(),enabled:false});}catch{retryNativeDetails();}
}
let tail:Promise<void>=Promise.resolve();
function exclusive<T>(run:()=>Promise<T>):Promise<T>{
  const result=tail.then(run);tail=result.then(()=>undefined,()=>undefined);return result;
}
/** One foreground reader; the account, sharing epoch, preference revision,
 * restore generation, and workout identity are all rechecked after the await. */
export function useNativeWorkoutDetailSync(state:AppState,setState:Dispatch<SetStateAction<AppState>>,disabled:boolean,today:string,priorityId?:string,blocked=false){
  const latest=useRef({state,setState,disabled,today,priorityId,blocked});
  latest.current={state,setState,disabled,today,priorityId,blocked};
  useEffect(()=>{
    if(disabled||!nativeHealthAvailable())return;
    const account=captureRequestSession(),s=scope();
    let active=true,running=false,generation=-1;
    const attempted=new Set<string>();
    let failed=0,storageFull=false;
    const current=()=>{
      try{account.assertCurrent();return active&&scope()===s&&!latest.current.disabled;}
      catch{return false;}
    };
    const publish=(patch:Partial<DetailProgress>)=>{
      if(!current())return;
      s.progress={...s.progress,...patch};emit();
    };
    const allowed=()=>current()&&!latest.current.blocked&&document.visibilityState!=="hidden"&&
      !latest.current.state.connections?.healthCloudPaused&&currentHealthProgress().nativeStatus?.enabled===true&&readDetailPreferences().enabled;
    const tick=async()=>{
      if(!current()||running)return;
      if(generation!==s.generation){generation=s.generation;attempted.clear();failed=0;storageFull=false;}
      if(!allowed())return;
      const prefs=readDetailPreferences(),now=latest.current;
      const candidates=detailCandidates(now.state,prefs,now.today,now.priorityId,s.forceId).filter(w=>!attempted.has(w.id));
      if(!candidates.length){
        if(s.progress.busy||s.progress.remaining!==0)publish({busy:false,remaining:0,failed});
        return;
      }
      const w=candidates[0],revision=s.generation,sharing=currentHealthReadEpoch(),restore=snapshotGeneration(),expected=w.track;
      if(storageFull)return;
      const unchanged=()=>allowed()&&s.generation===revision&&currentHealthReadEpoch()===sharing&&snapshotGeneration()===restore&&
        readDetailPreferences().includeRoute===prefs.includeRoute&&
        (!latest.current.priorityId||latest.current.priorityId===w.id);
      running=true;attempted.add(w.id);
      publish({busy:true,workoutId:w.id,date:w.date,remaining:candidates.length,failed,message:undefined});
      try{
        const result=await exclusive(async()=>{
          if(!unchanged())throw new Error("Detail read cancelled.");
          return nativeCall<unknown>("readWorkoutTrack",{userId:account.userId,sessionId:account.sessionId,workoutId:w.id,includeRoute:prefs.includeRoute,requestAccess:false});
        });
        if(!unchanged()){attempted.delete(w.id);return;}
        const fresh=latest.current.state;
        const next=applyAutomaticDetail(fresh,w.id,expected,result,prefs.includeRoute);
        if(next.outcome==="saved"||next.outcome==="events-only"){
          latest.current.setState(prev=>{
            if(!unchanged())return prev;
            return prev===fresh?next.state:applyAutomaticDetail(prev,w.id,expected,result,prefs.includeRoute).state;
          });
          publish({message:next.outcome==="events-only"?"Recorded events received; raw sensor data is unavailable or exceeded the local storage budget.":"Detailed recording received.",failed});
        }else if(next.outcome==="budget"){
          storageFull=true;publish({message:"Local raw-track storage is full. Export a backup and remove a track, then retry. Existing recordings were kept.",failed:++failed});
        }else if(next.outcome==="retained"||next.outcome==="invalid"){
          publish({message:"Could not safely enrich this recording. Existing data was kept; review Apple Health access or import its original file.",failed:++failed});
        }
      }catch{
        if(unchanged())publish({message:"Some workout details could not be read. They may be unshared, unavailable or too large. Retry after reviewing Health access.",failed:++failed});
        else attempted.delete(w.id);
      }finally{
        running=false;
        if(current()&&s.generation===revision){
          if(s.forceId===w.id)s.forceId=undefined;
          publish({busy:false,remaining:Math.max(0,candidates.length-1),failed});
        }
      }
    };
    const foreground=()=>{if(document.visibilityState!=="hidden"){attempted.clear();failed=0;storageFull=false;void tick();}};
    const trigger=()=>{void tick();};
    // Do not repeatedly retry denied/empty data every poll; a foreground
    // transition or an explicit retry restarts the bounded recent queue.
    const timer=window.setInterval(trigger,2500);
    window.addEventListener(DETAIL_SYNC_REQUEST_EVENT,trigger);
    window.addEventListener(HEALTH_PROGRESS_EVENT,trigger);
    window.addEventListener("trainkit-foreground",foreground);
    document.addEventListener("visibilitychange",foreground);
    trigger();
    return()=>{active=false;clearInterval(timer);window.removeEventListener(DETAIL_SYNC_REQUEST_EVENT,trigger);window.removeEventListener(HEALTH_PROGRESS_EVENT,trigger);window.removeEventListener("trainkit-foreground",foreground);document.removeEventListener("visibilitychange",foreground);if(scope()===s){s.progress=blank();emit();}};
  },[disabled]);
}
