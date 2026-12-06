import {useEffect,useState} from "react";
import type {AppState,Workout} from "../../types";
import {nativeCall,nativeHealthAvailable} from "./bridge";
import {captureRequestSession} from "../auth/session";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import {canReadNativeTrack,trackCoverage,TRACK_BUDGET_BYTES} from "../../coaching/tracks";
import {detailEligible,nativeDetailCoverage,needsNativeDetails} from "./detailSync";
import type {DetailPreferences} from "./detailSync";
import {currentDetailProgress,DETAIL_SYNC_EVENT,readDetailPreferences,retryNativeDetails,writeDetailPreferences} from "./useNativeWorkoutDetailSync";
import {currentHealthProgress,HEALTH_PROGRESS_EVENT} from "./healthRefresh";

export default function NativeWorkoutDetailsPanel({state,workout,disabled=false}:{state:AppState;workout?:Workout;disabled?:boolean}){
  const native=nativeHealthAvailable();
  const [settings,setSettings]=useState(readDetailPreferences);
  const [route,setRoute]=useState(settings.includeRoute),[days,setDays]=useState<DetailPreferences["historyDays"]>(settings.historyDays);
  const [progress,setProgress]=useState(currentDetailProgress);
  const [health,setHealth]=useState(currentHealthProgress);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  useEffect(()=>{
    const epoch=getAccountScopeEpoch();
    const update=()=>{if(epoch===getAccountScopeEpoch()){setSettings(readDetailPreferences());setProgress(currentDetailProgress());}};
    const sync=()=>{if(epoch===getAccountScopeEpoch())setHealth(currentHealthProgress());};
    window.addEventListener(DETAIL_SYNC_EVENT,update);window.addEventListener(HEALTH_PROGRESS_EVENT,sync);
    update();sync();
    return()=>{window.removeEventListener(DETAIL_SYNC_EVENT,update);window.removeEventListener(HEALTH_PROGRESS_EVENT,sync);};
  },[]);
  if(!native||disabled||workout&&(!canReadNativeTrack(workout)||workout.track&&workout.track.format!=="healthkit"))return null;
  const available=health.nativeStatus?.enabled===true&&!state.connections?.healthCloudPaused;
  const eligible=!workout||detailEligible(state,workout);
  const configure=async()=>{
    const session=captureRequestSession();
    setBusy(true);setMessage("");
    try{
      const response=await nativeCall<{requested?:boolean}>("authorizeWorkoutDetails",{userId:session.userId,sessionId:session.sessionId,includeRoute:route});
      session.assertCurrent();
      if(response?.requested!==true)throw new Error("The Health permission request did not finish.");
      writeDetailPreferences({enabled:true,includeRoute:route,historyDays:days});
      if(workout)retryNativeDetails(workout.id);
      setMessage("Detailed workout import enabled on this iPhone. Only recorded and shared Health data can be imported.");
    }catch(e){try{session.assertCurrent();setMessage(e instanceof Error?e.message:"Could not enable detailed import.");}catch{/* old account */}}
    finally{try{session.assertCurrent();setBusy(false);}catch{/* old account */}}
  };
  const coverage=workout?.track?trackCoverage(workout.track):undefined,all=nativeDetailCoverage(state);
  const pending=!!workout&&needsNativeDetails(workout,settings);
  return <section className="panel form" aria-label="Detailed Apple Health workout sync">
    <h3>{workout?"Apple Health workout detail":"Detailed workout sync"}</h3>
    {workout?<p>{coverage?coverage.points.toLocaleString()+" sample entries · "+coverage.events+" recorded events · "+coverage.heartRate.toLocaleString()+" HR · "+coverage.gps.toLocaleString()+" GPS": "No local detailed samples are currently loaded. Import the original sensor series and recorded lap/segment boundaries, or load a synced recording, to unlock detailed analysis."}</p>
      :<p>{all.raw} of {all.total} synced workouts have raw samples on this device · {all.events} have recorded events · {all.hr} have raw HR · {all.gps} have GPS{all.omitted?" · "+all.omitted+" individually disabled":""}.</p>}
    {workout?.nativeDetailsDisabled?<p className="tiny muted">Automatic detail import is disabled for this activity because its track was removed. Use Read original Apple Health samples in the editor to explicitly restore it.</p>:!eligible?<p className="tiny muted">Automatic import applies to synced, included HealthKit workouts. The original recording can be imported explicitly from the editor.</p>:<>
      {!available&&<p className="tiny muted">Connect or resume Apple Health sync first. Saved detail is kept.</p>}
      {!settings.enabled||!workout?<>
        <p>After you enable this once, Trainkit reads details for new and recent synced workouts automatically while the app is open. Opening a report prioritizes that workout. Cloud upload requires the separate detailed-recording sharing setting below.</p>
        <label className="checkbox-label"><input type="checkbox" checked={route} disabled={busy} onChange={e=>setRoute(e.target.checked)}/> Include precise GPS routes (optional)</label>
        <label>Recent history<select value={days} disabled={busy} onChange={e=>setDays(Number(e.target.value) as DetailPreferences["historyDays"])}><option value={7}>7 days</option><option value={28}>28 days</option><option value={84}>84 days</option></select></label>
        <div className="button-row"><button type="button" className="button primary" disabled={busy||!available} onClick={()=>void configure()}>{busy?"Requesting access…":settings.enabled?"Update detailed sync access":"Enable automatic detailed sync"}</button>
        {settings.enabled&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{try{writeDetailPreferences({...settings,enabled:false});setMessage("Automatic detailed reads stopped. Existing recordings are kept.");}catch{setMessage("Could not update the local setting.");}}}>Stop detailed sync</button>}</div>
      </>:null}
      {settings.enabled&&available&&<><p role="status">{progress.busy&&(!workout||progress.workoutId===workout.id)?"Reading original workout details"+(progress.date?" · "+progress.date:"")+"…":pending?"Waiting for detailed import.":progress.message??"Automatic detailed import is enabled."}{!workout&&progress.remaining>0?" · "+progress.remaining+" remaining in this pass":""}{!workout&&progress.failed>0?" · "+progress.failed+" need review":""}</p>
        <button className="button secondary" type="button" disabled={progress.busy||busy} onClick={()=>{retryNativeDetails(workout?.id);setMessage("Detailed read requested.");}}>{workout?"Retry this workout's details":"Retry detailed imports"}</button></>}
    </>}
    {workout?.track?.nativeRead?.warnings?.length? <details><summary>Import notes</summary><ul>{workout.track.nativeRead.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>:null}
    {message&&<p role="status">{message}</p>}
    <p className="tiny muted">Detailed readings are initially saved locally. Enable separate detailed cloud sync to store acknowledged recordings across devices. Unsynced originals have a combined local limit of {TRACK_BUDGET_BYTES/1024/1024} MB; no existing recording is automatically deleted. Missing measurements are not inferred from averages.</p>
  </section>;
}
