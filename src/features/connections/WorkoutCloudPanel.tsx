import {useState} from "react";
import type {AppState,Workout} from "../../types";
import {captureRequestSession} from "../auth/session";
import {deleteTrackCloud,healthTrackId,removeCloudCache} from "./trackCloud";
import {refreshWorkoutCloud,useWorkoutCloudProgress} from "./useCloudWorkoutTracks";
import {retryNativeDetails} from "./useNativeWorkoutDetailSync";
import {isCloudBacked,trackCoverage} from "../../coaching/tracks";
import {nativeHealthAvailable} from "./bridge";
import {requestHealthCloudRefresh} from "./healthRefresh";

/** Report-level status and targeted retry. All permissions and global
 * synchronization settings live in the single Apple Health connection. */
export default function WorkoutCloudPanel({state,workout,disabled=false,onManage,onDeleteLocal}:{state:AppState;workout:Workout;disabled?:boolean;onManage?:()=>void;onDeleteLocal?:(id:string)=>void}){
  const progress=useWorkoutCloudProgress();
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  if(disabled||!healthTrackId(workout))return null;
  const cloud=workout.cloudTrack,coverage=workout.track?trackCoverage(workout.track):undefined;
  const eligible=!!state.connections?.healthCloud?.workoutIds.includes(workout.id);
  const remove=async()=>{
    if(!window.confirm("Delete this detailed cloud recording? Automatic cloud re-upload is blocked. Workout summaries and separately retained local originals remain."))return;
    const account=captureRequestSession();setBusy(true);setMessage("");
    try{
      refreshWorkoutCloud();const result=await deleteTrackCloud(healthTrackId(workout),account);account.assertCurrent();
      await removeCloudCache(healthTrackId(workout)).catch(()=>{});account.assertCurrent();onDeleteLocal?.(workout.id);
      setMessage(result.cleanupPending?"Cloud access removed; object cleanup is pending.":"Detailed cloud recording deleted.");
    }catch(e){try{account.assertCurrent();setMessage(e instanceof Error?e.message:"Could not delete the recording.");}catch{/* old account */}}
    finally{try{account.assertCurrent();setBusy(false);refreshWorkoutCloud();}catch{/* old account */}}
  };
  return <section className="panel form" aria-label="Apple Health recording status">
    <h3>Apple Health · workout recording</h3>
    <p>{workout.nativeDetailsDisabled?"Automatic detail import is disabled for this workout.":coverage?coverage.points.toLocaleString()+" sample entries · "+coverage.events+" recorded events · "+coverage.heartRate.toLocaleString()+" HR · "+coverage.gps.toLocaleString()+" GPS":cloud?"Detailed recording saved to your account; loading original samples for this report.":"Only the workout summary is currently available."}</p>
    {cloud&&<p className="tiny muted">{cloud.points.toLocaleString()} sample entries and {cloud.events} events in cloud storage.{workout.track&&!isCloudBacked(workout)?" A separate local original is retained.":""}</p>}
    {!eligible&&<p className="tiny muted">This recording is not linked to a synced Apple Health workout identity.</p>}
    {eligible&&!workout.nativeDetailsDisabled&&<button className="button secondary" type="button" disabled={busy} onClick={()=>{if(nativeHealthAvailable())retryNativeDetails(workout.id);refreshWorkoutCloud();void requestHealthCloudRefresh().catch(()=>{});setMessage("Workout sync requested.");}}>Retry workout sync</button>}
    {onManage&&<button type="button" className="text-button" onClick={onManage}>Manage Apple Health sync</button>}
    {cloud&&<button className="text-button danger" type="button" disabled={busy} onClick={()=>void remove()}>Delete this cloud recording</button>}
    {workout.track?.nativeRead?.warnings?.length?<details><summary>Recording notes</summary><ul>{workout.track.nativeRead.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>:null}
    {progress.busy&&<p role="status">{progress.message??"Syncing recordings…"}</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
