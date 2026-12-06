import {useCallback,useEffect,useRef,useState} from "react";
import type {Dispatch,SetStateAction} from "react";
import type {AppState} from "../../types";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import {captureCoachingState,mergeCoachingState,applyCoachingState,sameCoachingValue} from "./coachingState";
import type {CoachingSnapshot,CoachingRemote,CoachingConflict,ConflictChoice} from "./coachingState";
import {coachingTransport,CoachingChanged} from "./coachingCloud";
import {recordSnapshot} from "./backup";

export interface CoachingSyncReview{
  id:string;remote:CoachingRemote;device:CoachingSnapshot;conflicts:CoachingConflict[];
}
type Mode="auto"|"connect"|"refresh"|"resolve"|"delete";
export function useCoachingSync(state:AppState,onChange:Dispatch<SetStateAction<AppState>>,disabled:boolean,blocked:boolean){
  const latest=useRef({state,onChange,disabled,blocked});latest.current={state,onChange,disabled,blocked};
  const running=useRef<AbortController|null>(null),fence=useRef(0),stopped=useRef(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[review,setReview]=useState<CoachingSyncReview>();
  const reviewRef=useRef<CoachingSyncReview|undefined>(undefined);
  const showReview=(next:CoachingSyncReview|undefined)=>{reviewRef.current=next;setReview(next);};
  const stop=useCallback(()=>{
    fence.current++;stopped.current=true;running.current?.abort();running.current=null;
    setBusy(false);showReview(undefined);
    latest.current.onChange(s=>s.coachingSync?.enabled?{...s,coachingSync:{...s.coachingSync,enabled:false}}:s);
    setMessage("Coaching sync paused on this device. Cloud and local records are retained.");
  },[]);
  const run=useCallback(async(mode:Mode,choices?:Record<string,ConflictChoice>,expected?:CoachingSyncReview)=>{
    if(latest.current.disabled||running.current||mode==="auto"&&(stopped.current||latest.current.blocked||!latest.current.state.coachingSync?.enabled||reviewRef.current))return;
    if(mode==="connect")stopped.current=false;
    const operation=new AbortController();running.current=operation;
    const epoch=getAccountScopeEpoch(),token=fence.current;
    const alive=()=>!operation.signal.aborted&&epoch===getAccountScopeEpoch()&&token===fence.current&&!latest.current.disabled;
    setBusy(true);setMessage("");
    try{
      const transport=coachingTransport(operation.signal);
      const guard=()=>{transport.assertCurrent();if(!alive())throw new Error("Coaching sync was stopped.");};
      const remote=await transport.read();guard();
      if(mode==="delete"){
        if(!remote.enabled){stop();setMessage("No active cloud coaching copy exists. Device records are unchanged.");return;}
        if(!window.confirm("Delete the account's cloud coaching copy and stop automatic coaching sync on all devices? Local records, Apple Health cloud data and encrypted backups are not deleted."))return;
        const removed=await transport.remove(remote);guard();
        if(removed.enabled||removed.snapshot!==null)throw new Error("Cloud deletion was not confirmed.");
        stop();setMessage("Cloud coaching copy deleted. Other devices will pause on their next sync. Local records remain.");return;
      }
      const captured=latest.current.state;
      if(mode==="auto"&&(!captured.coachingSync?.enabled||latest.current.blocked))return;
      if(mode==="auto"&&(!remote.enabled||remote.generation!==captured.coachingSync?.generation)){
        stop();setMessage("Cloud coaching sharing was deleted or restarted. This device is paused; reconnect explicitly to review the current copy.");return;
      }
      const base=remote.enabled&&captured.coachingSync?.generation===remote.generation?captured.coachingSync?.base:undefined;
      // After an account-wide deletion/restart, an explicit new connection
      // uses actual local records, not pending annotations from a dead epoch.
      const device=captureCoachingState(captured,!!base);
      let merged=device;
      if(remote.enabled){
        if(!remote.snapshot)throw new Error("Missing cloud snapshot.");
        const unreviewed=mergeCoachingState(captured,device,remote.snapshot,base);
        const approved=mode==="resolve"&&expected&&expected.remote.generation===remote.generation&&expected.remote.revision===remote.revision&&
          sameCoachingValue(device,expected.device)&&sameCoachingValue(unreviewed.conflicts,expected.conflicts)&&
          unreviewed.conflicts.every(c=>choices?.[c.key]==="device"||choices?.[c.key]==="cloud");
        if(unreviewed.conflicts.length&&!approved){
          showReview({id:crypto.randomUUID(),remote,device,conflicts:unreviewed.conflicts});setMessage("Review simultaneous changes before syncing. Neither version has been replaced.");return;
        }
        if(mode==="resolve"&&!approved){
          showReview(undefined);setMessage("Records changed while reviewing. Reopen sync to review the latest versions.");return;
        }
        const plan=approved?mergeCoachingState(captured,device,remote.snapshot,base,choices):unreviewed;
        if(plan.conflicts.length)throw new Error("Choose a version for every conflicting record.");
        merged=plan.snapshot;
      }else if(mode!=="connect"){
        stop();setMessage("Cloud coaching sharing is not enabled. Connect explicitly to start a new copy.");return;
      }
      if(mode==="resolve"){
        await recordSnapshot(captured,new Date(),true);guard();
      }
      // Validate the application before any cloud write. Use the current
      // remote identity or a temporary valid UUID for a first explicit enable.
      const preview:CoachingRemote={version:1,enabled:true,generation:remote.generation??crypto.randomUUID(),revision:remote.revision??crypto.randomUUID(),updatedAt:remote.updatedAt??new Date().toISOString(),snapshot:merged};
      applyCoachingState(captured,merged,preview);
      if(latest.current.state!==captured||mode==="auto"&&latest.current.blocked){setMessage("Local records changed during sync. The next check will use your latest edits.");return;}
      let committed=remote;
      if(!remote.enabled||!sameCoachingValue(remote.snapshot,merged)){
        committed=await transport.write(remote,merged,remote.enabled?"replace":"enable");guard();
      }
      if(!committed.enabled||!sameCoachingValue(committed.snapshot,merged))throw new Error("Cloud did not confirm the expected coaching revision.");
      if(latest.current.state!==captured||mode==="auto"&&latest.current.blocked){
        setMessage("Cloud revision saved or read; newer local edits were retained. Check again to review the latest records.");return;
      }
      const next=applyCoachingState(captured,merged,committed);
      guard();
      // Store baseline and applied state as one AppState write. A newer local
      // state wins; never apply a stale network response to it.
      latest.current.onChange(current=>current===captured&&alive()&&!(mode==="auto"&&latest.current.blocked)?(sameCoachingValue(current.coachingSync,next.coachingSync)&&sameCoachingValue(captureCoachingState(current),merged)&&sameCoachingValue(current.workouts.map(w=>({id:w.id,intent:w.intent,rpe:w.rpe,notes:w.notes,benchmark:w.benchmark,feedback:w.feedback})),next.workouts.map(w=>({id:w.id,intent:w.intent,rpe:w.rpe,notes:w.notes,benchmark:w.benchmark,feedback:w.feedback})))?current:next):current);
      showReview(undefined);stopped.current=false;setMessage("Coaching cloud revision checked. Local records are preserved.");
    }catch(e){
      if(alive())setMessage(e instanceof CoachingChanged?"Another device changed coaching records. Sync again to review the latest version.":e instanceof Error?e.message:"Coaching sync failed. Local data is unchanged.");
    }finally{if(running.current===operation){running.current=null;if(alive())setBusy(false);}}
  },[stop]);
  useEffect(()=>{
    if(disabled){fence.current++;running.current?.abort();running.current=null;setBusy(false);showReview(undefined);return;}
    if(!state.coachingSync?.enabled||blocked)return;
    const timer=window.setTimeout(()=>void run("auto"),1600);
    return()=>window.clearTimeout(timer);
  },[state,disabled,blocked,run]);
  useEffect(()=>{
    if(disabled)return;
    const refresh=()=>{if(document.visibilityState==="visible")void run("auto");};
    const timer=window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);window.addEventListener("online",refresh);window.addEventListener("trainkit-foreground",refresh);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);window.removeEventListener("trainkit-foreground",refresh);};
  },[disabled,run]);
  useEffect(()=>()=>{fence.current++;running.current?.abort();running.current=null;},[]);
  return {busy,message,review,stop,connect:()=>void run("connect"),sync:()=>void run(state.coachingSync?.enabled?"auto":"connect"),refresh:()=>{showReview(undefined);void run("refresh");},
    resolve:(choices:Record<string,ConflictChoice>,expected:CoachingSyncReview)=>void run("resolve",choices,expected),remove:()=>void run("delete")};
}
export type CoachingSyncController=ReturnType<typeof useCoachingSync>;
