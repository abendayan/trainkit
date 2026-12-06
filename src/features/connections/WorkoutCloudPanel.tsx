import {useState} from "react";
import type {AppState,Workout} from "../../types";
import {captureRequestSession} from "../auth/session";
import {configureTrackCloud,deleteTrackCloud,healthTrackId,removeCloudCache} from "./trackCloud";
import {refreshWorkoutCloud,useWorkoutCloudProgress} from "./useCloudWorkoutTracks";
import {isCloudBacked,trackCoverage} from "../../coaching/tracks";

export default function WorkoutCloudPanel({state,workout,disabled=false,onDeleteLocal}:{state:AppState;workout?:Workout;disabled?:boolean;onDeleteLocal?:(id:string)=>void}){
  const progress=useWorkoutCloudProgress(),catalog=progress.catalog;
  const [agree,setAgree]=useState(false),[gps,setGps]=useState<boolean|undefined>(undefined);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  if(disabled||workout&&!healthTrackId(workout))return null;
  const eligible=workout?state.connections?.healthCloud?.workoutIds.includes(workout.id):true;
  const route=gps??catalog?.includeGps??false;
  const run=async(action:"enable"|"stop"|"delete")=>{
    const account=captureRequestSession();setBusy(true);setMessage("");
    try{
      if(action==="delete"){
        if(!window.confirm(workout?"Delete the detailed cloud recording for this activity? It will not be automatically uploaded again. The workout summary and separately retained local originals are kept.":"Delete all detailed recordings in your Trainkit cloud account and stop detailed uploads? Workout summaries and separately retained local originals are kept."))return;
        refreshWorkoutCloud();
        const result=await deleteTrackCloud(workout?healthTrackId(workout):undefined,account);
        account.assertCurrent();
        await removeCloudCache(workout?healthTrackId(workout):undefined).catch(()=>{});
        account.assertCurrent();
        if(workout)onDeleteLocal?.(workout.id);
        setMessage(result.cleanupPending?"Cloud recording access was removed; storage cleanup remains pending and will retry on the next mutation.":"Detailed cloud recording access removed.");
      }else{
        refreshWorkoutCloud();
        await configureTrackCloud(action==="enable",route,account);
        account.assertCurrent();setAgree(false);
        setMessage(action==="enable"?"Detailed cloud sharing enabled. Existing and new eligible recordings will upload automatically while Trainkit is open.":"Detailed cloud uploads stopped for your account. Previously synced recordings remain available.");
      }
    }catch(e){try{account.assertCurrent();setMessage(e instanceof Error?e.message:"Could not change workout sharing.");}catch{/* old account */}}
    finally{try{account.assertCurrent();setBusy(false);refreshWorkoutCloud();}catch{/* old account */}}
  };
  const coverage=workout?.track?trackCoverage(workout.track):undefined;
  const localOnly=workout?.track&&!isCloudBacked(workout);
  const entries=catalog?.entries??[];
  return <section className="panel form" aria-label={workout?"Cloud workout recording":"Cloud workout recordings"}>
    <h3>{workout?"Recording storage":"Detailed recordings across devices"}</h3>
    {workout?<p>{workout.cloudTrack?workout.cloudTrack.points.toLocaleString()+" samples and "+workout.cloudTrack.events+" events saved in your cloud account.":coverage?"Original recording available locally.":"No detailed recording is stored for this workout yet."}{workout.cloudTrack&&!workout.track&&!workout.nativeDetailsDisabled?" Loading occurs when the report is open.":""}{localOnly&&workout.cloudTrack?" A separate local original is retained.":""}</p>:
      <p>{catalog?entries.length.toLocaleString()+" detailed workouts stored · "+(entries.reduce((n,e)=>n+e.bytes,0)/1024/1024).toFixed(1)+" MiB compressed · "+entries.filter(e=>e.gps).length+" with GPS.":"Checking private recording storage…"} {progress.wanted>0?progress.loaded+" of "+progress.wanted+" recent/selected recordings loaded.":""}</p>}
    {!eligible?<p className="tiny muted">Cross-device details currently require a synced Apple Health workout identity. Standalone files remain local; attach the file to its matching synced activity first.</p>:<>
      {!workout&&<>
        <p>Store original timestamped sensor readings and lap/segment events in your private Trainkit account so the same recording can be analyzed on web and iPhone. The app uses the existing account authentication; the server can read these health records (not end-to-end encrypted).</p>
        <label className="checkbox-label"><input type="checkbox" checked={route} disabled={busy} onChange={e=>{setGps(e.target.checked);setAgree(false);}}/> Include precise GPS routes and route-derived elevation/location measurements</label>
        <label className="checkbox-label"><input type="checkbox" checked={agree} disabled={busy} onChange={e=>setAgree(e.target.checked)}/> I agree to upload detailed workout recordings{route?", including precise GPS routes":", excluding precise GPS routes"} to my private Trainkit account.</label>
        <div className="button-row">
          <button type="button" className="button primary" disabled={busy||!catalog||!agree||!!state.connections?.healthCloudPaused} onClick={()=>void run("enable")}>{catalog?.enabled?"Update detailed sharing":"Enable detailed cloud sync"}</button>
          {catalog?.enabled&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void run("stop")}>Stop detailed cloud uploads</button>}
          {entries.length>0&&<button type="button" className="text-button danger" disabled={busy} onClick={()=>void run("delete")}>Delete all cloud recordings</button>}
        </div>
        <p className="tiny muted">Turning off route uploads prevents future route sharing but does not erase routes already stored. Delete cloud recordings if you want to remove those copies. Original local files with unshared GPS remain local.</p>
      </>}
      {workout&&workout.cloudTrack&&<button type="button" className="text-button danger" disabled={busy} onClick={()=>void run("delete")}>Delete this cloud recording</button>}
      {workout&&!catalog?.enabled&&!workout.cloudTrack&&<p className="tiny muted">To synchronize detailed recordings across devices, enable detailed cloud sync under Your data → Apple Health. On iPhone, enable local detailed import first.</p>}
      <button type="button" className="button secondary" disabled={busy} onClick={refreshWorkoutCloud}>Refresh recording sync</button>
    </>}
    {(progress.busy||progress.message)&&<p role="status">{progress.busy?progress.message??"Syncing recordings…":progress.message}</p>}
    {progress.error&&<p role="status">{progress.error}</p>}{message&&<p role="status">{message}</p>}
    <p className="tiny muted">Synced recordings use separate backend storage and a bounded local cache. Local backups retain unsynced originals and references to acknowledged cloud recordings, not independent copies of the entire cloud time-series history. The original workout data is not modified in Apple Health.</p>
  </section>;
}
