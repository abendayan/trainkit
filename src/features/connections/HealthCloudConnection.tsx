import { useEffect, useState, useRef } from "react";
import type { AppState } from "../../types";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import { captureRequestSession } from "../auth/session";
import { nativeCall, nativeHealthAvailable } from "./bridge";
import { deleteHealthCloud, invalidateHealthCloudReads } from "./healthCloud";
import { currentHealthProgress, HEALTH_PROGRESS_EVENT, healthImportInProgress, parseNativeHealthStatus, requestHealthCloudRefresh } from "./healthRefresh";
import type { NativeHealthStatus } from "./healthRefresh";
import { configureTrackCloud, deleteTrackCloud, removeCloudCache, readTrackSettings } from "./trackCloud";
import { refreshWorkoutCloud, useWorkoutCloudProgress, publishWorkoutCloudSettings } from "./useCloudWorkoutTracks";
import { readDetailPreferences, writeDetailPreferences, stopNativeDetails, retryNativeDetails, currentDetailProgress, DETAIL_SYNC_EVENT } from "./useNativeWorkoutDetailSync";
import { nativeDetailCoverage } from "./detailSync";
import { currentUnifiedSettings, localDetailSettings, detailSuppressedIds, unifiedStatus, hasSavedHealthConsent } from "./unifiedHealth";
import type { UnifiedHealthSettings,HealthSyncMode } from "./unifiedHealth";
import "./unified-health.css";

export default function HealthCloudConnection({state,disabled}:{state:AppState;onChange:(s:AppState)=>void;disabled:boolean}){
  const native=nativeHealthAvailable(),cloud=useWorkoutCloudProgress();
  const [progress,setProgress]=useState(currentHealthProgress),[local,setLocal]=useState(readDetailPreferences);
  const [details,setDetails]=useState(currentDetailProgress);
  const [status,setStatus]=useState<NativeHealthStatus|null>(progress.nativeStatus);
  const [draft,setDraft]=useState<UnifiedHealthSettings>();
  const [agreed,setAgreed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const latest=useRef(state);latest.current=state;
  const catalog=cloud.catalog;
  const cloudSettings=cloud.settings??catalog;
  const settings=draft??currentUnifiedSettings(native,status,local,cloudSettings);
  const savedConsent=hasSavedHealthConsent(settings,native,status,local,cloudSettings);
  const syncedIds=new Set(state.connections?.healthCloud?.workoutIds??[]);
  const workouts=state.workouts.filter(w=>syncedIds.has(w.id));
  const entries=catalog?.entries??[],coverage=nativeDetailCoverage(state);
  useEffect(()=>{
    const epoch=getAccountScopeEpoch();
    const update=()=>{if(epoch!==getAccountScopeEpoch())return;const p=currentHealthProgress();setProgress(p);if(p.nativeStatus)setStatus(p.nativeStatus);};
    const detail=()=>{if(epoch!==getAccountScopeEpoch())return;setLocal(readDetailPreferences());setDetails(currentDetailProgress());};
    update();detail();window.addEventListener(HEALTH_PROGRESS_EVENT,update);window.addEventListener(DETAIL_SYNC_EVENT,detail);
    return()=>{window.removeEventListener(HEALTH_PROGRESS_EVENT,update);window.removeEventListener(DETAIL_SYNC_EVENT,detail);};
  },[]);
  const change=(patch:Partial<UnifiedHealthSettings>)=>{setDraft({...settings,...patch});setAgreed(false);setMessage("");};
  const run=async(action:"save"|"sync"|"access"|"stop"|"delete-details"|"delete-all")=>{
    if(busy||disabled||action==="save"&&!agreed&&!savedConsent)return;
    const account=captureRequestSession();
    const identity={userId:account.userId,sessionId:account.sessionId};
    const assert=()=>account.assertCurrent();
    const nativeStatus=async(method:"enableHealthSync"|"disableHealthSync"|"syncHealthNow"|"updateHealthWorkoutAccess"|"deleteCloudHealth")=>{
      assert();const next=parseNativeHealthStatus(await nativeCall(method,identity));assert();setStatus(next);return next;
    };
    setBusy(true);setMessage("");
    try{
      if(action==="save"){
        let current=status;
        if(native&&(!current||!current.available))throw new Error("Apple Health is not ready on this iPhone.");
        // Check connectivity before touching existing local or native consent.
        const before=await readTrackSettings(account);
        assert();
        if(native){
          if(!current?.enabled)current=await nativeStatus("enableHealthSync");
          else if(current.workoutMetricsEnabled===false)current=await nativeStatus("updateHealthWorkoutAccess");
        }
        assert();
        const confirmed=await configureTrackCloud(settings.mode==="cloud",settings.mode==="cloud"&&settings.gps,account,before);
        assert();publishWorkoutCloudSettings(confirmed);
        if(native){
          if(settings.mode==="cloud"&&current?.detailSyncEnabled!==undefined){
            // Native configure verifies consent and access before replacing
            // the journal. Do not disable it before a fallible request.
            const value=await nativeCall<unknown>("configureHealthDetails",{...identity,enabled:true,epoch:confirmed.epoch,
              consentId:confirmed.consentId,includeRoute:settings.gps,historyDays:settings.historyDays,suppressedIds:detailSuppressedIds(latest.current)});
            assert();current=parseNativeHealthStatus(value);setStatus(current);
            if(!current.detailSyncEnabled||current.detailSyncConsentId!==confirmed.consentId)throw new Error("Cloud consent saved, but this iPhone did not confirm detailed delivery. Save again to finish.");
          }else{
            if(settings.mode!=="cloud"&&current?.detailSyncEnabled){
              const stopped=await nativeCall<unknown>("configureHealthDetails",{...identity,enabled:false,includeRoute:false,historyDays:settings.historyDays,suppressedIds:[]});
              assert();current=parseNativeHealthStatus(stopped);setStatus(current);
            }
            if(settings.mode!=="summaries"){
              const value=await nativeCall<{requested?:boolean}>("authorizeWorkoutDetails",{...identity,includeRoute:settings.gps});
              assert();if(value?.requested!==true)throw new Error("The Health permission request did not finish.");
            }
          }
          // Only persist after the relevant permissions are acknowledged.
          assert();const preferences=localDetailSettings(settings);
          writeDetailPreferences(preferences);setLocal(preferences);
        }
        assert();setDraft(undefined);setAgreed(false);retryNativeDetails();refreshWorkoutCloud();
        setMessage("Apple Health settings saved. Existing records are retained; new and recent measurements will sync as available.");
        // A history import may exceed a bridge timeout. Configuration has
        // succeeded; don't make the consent screen wait for all history.
        void requestHealthCloudRefresh().catch(()=>{});
      }else if(action==="sync"||action==="access"){
        if(native&&status?.enabled){
          if(action==="access"){
            await nativeStatus("updateHealthWorkoutAccess");
            if(local.enabled||status.detailSyncEnabled){
              const v=await nativeCall<{requested?:boolean}>("authorizeWorkoutDetails",{...identity,includeRoute:local.includeRoute||!!status.detailSyncRoute});
              assert();if(v?.requested!==true)throw new Error("The Health permission request did not finish.");
            }
          }else await nativeStatus("syncHealthNow");
        }
        assert();retryNativeDetails();refreshWorkoutCloud();
        void requestHealthCloudRefresh().catch(()=>{});
        setMessage(action==="access"?"Health access review requested. Trainkit will recheck available readings.":"Sync requested for summaries and detailed recordings. Progress updates below.");
      }else if(action==="stop"){
        if(!window.confirm("Stop automatic Apple Health uploads on this iPhone? Existing cloud records and other connected devices are kept."))return;
        stopNativeDetails();invalidateHealthCloudReads();refreshWorkoutCloud();
        const next=await nativeStatus("disableHealthSync");assert();
        setDraft(undefined);setAgreed(false);
        setMessage(next.lastError??"Uploads stopped on this iPhone. Previously synced data is kept.");
      }else if(action==="delete-details"){
        if(!window.confirm("Delete all detailed workout recordings in your cloud account and stop their cloud uploads? Summaries and independently retained local originals remain."))return;
        refreshWorkoutCloud();const result=await deleteTrackCloud(undefined,account);assert();publishWorkoutCloudSettings(result);
        await removeCloudCache().catch(()=>{});assert();
        if(native&&status?.detailSyncEnabled){
          await nativeCall("configureHealthDetails",{...identity,enabled:false,includeRoute:false,historyDays:settings.historyDays,suppressedIds:[]});assert();
        }
        stopNativeDetails();setDraft(undefined);setAgreed(false);
        setMessage(result.cleanupPending?"Cloud detail access removed; object cleanup is pending.":"Cloud detailed recordings deleted. Workout summaries remain.");
        refreshWorkoutCloud();
      }else{
        if(!window.confirm("Delete all Apple Health summaries and detailed recordings from your Trainkit account? Uploads stop on all devices until reconnected. Your original Apple Health data, plans and manual logs are kept."))return;
        stopNativeDetails();invalidateHealthCloudReads();refreshWorkoutCloud();
        if(native)await nativeStatus("deleteCloudHealth");else await deleteHealthCloud();
        assert();await removeCloudCache().catch(()=>{});assert();invalidateHealthCloudReads();refreshWorkoutCloud();
        setDraft(undefined);setAgreed(false);void requestHealthCloudRefresh().catch(()=>{});
        setMessage("Synced Apple Health data deleted. Reconnect on iPhone to resume.");
      }
    }catch(e){try{assert();setMessage((e instanceof Error?e.message:"Apple Health settings could not finish.")+" Saved permissions may have changed; review the status and retry.");refreshWorkoutCloud();}catch{/* old account */}}
    finally{try{assert();setBusy(false);}catch{/* old account */}}
  };
  const importing=healthImportInProgress(status);
  const active=native?status?.enabled===true:!!catalog?.enabled||workouts.length>0;
  const canSave=!disabled&&!busy&&(agreed||savedConsent)&&(native?!!status?.available:true);
  const overall=progress.downloading||cloud.busy||details.busy||status?.detailSyncBusy||status?.status==="syncing"?"Syncing Apple Health…":unifiedStatus(native,status,cloudSettings,local);
  const readingCoverage=[["Heart rate",workouts.filter(w=>w.avgHeartRate!==undefined).length],["Power",workouts.filter(w=>w.avgPowerWatts!==undefined).length],["Cadence",workouts.filter(w=>w.avgCadence!==undefined).length],["Running form",workouts.filter(w=>w.runningStrideLengthM!==undefined||w.runningGroundContactTimeMs!==undefined||w.runningVerticalOscillationCm!==undefined).length]] as const;
  return <section className="panel form unified-health" aria-label="Apple Health synchronization">
    <header><p className="eyebrow">ONE CONNECTION</p><h2>Apple Health</h2><p>Workout summaries, recovery measurements and optional original workout recordings, in one account.</p></header>
    <div className="health-overall" role="status"><strong>{overall}</strong>
      {state.connections?.healthCloudPaused&&<p>Downloads are paused on this device. Choose Sync now to resume.</p>}
      {importing&&<p>Importing Health history. New recordings appear after their summaries are acknowledged.</p>}
      {status?.lastSyncedAt&&<small>Last summary upload: {new Date(status.lastSyncedAt).toLocaleString()}</small>}
      {status?.detailLastSyncedAt&&<small>Last native detailed upload: {new Date(status.detailLastSyncedAt).toLocaleString()}</small>}
      {progress.lastDownloadedAt&&<small>Last download: {new Date(progress.lastDownloadedAt).toLocaleString()}</small>}
    </div>
    <div className="health-counts">
      <div><small>Synced workouts</small><strong>{workouts.length.toLocaleString()}</strong></div>
      <div><small>Detailed cloud recordings</small><strong>{catalog?entries.length.toLocaleString():"—"}</strong></div>
      <div><small>With recorded events</small><strong>{catalog?entries.filter(e=>e.events>0).length.toLocaleString():"—"}</strong></div>
      <div><small>With GPS routes</small><strong>{catalog?entries.filter(e=>e.gps).length.toLocaleString():"—"}</strong></div>
    </div>
    {cloud.wanted>0&&<p className="tiny muted">{cloud.loaded} of {cloud.wanted} selected/recent recordings loaded for analysis.</p>}
    {native&&<p className="tiny muted">{coverage.raw} workout recordings loaded locally · {coverage.hr} with raw HR · {coverage.omitted} individually disabled.</p>}
    {(status?.lastError||status?.detailLastError||progress.error||cloud.error||details.failed>0)&&<details open><summary>Sync items to review</summary>
      {status?.lastError&&<p>{status.lastError}</p>}{status?.detailLastError&&<p>{status.detailLastError}</p>}{progress.error&&<p>{progress.error}</p>}{cloud.error&&<p>{cloud.error}</p>}{details.failed>0&&<p>{details.failed} local detail reads need review. {details.message}</p>}
    </details>}
    {active&&<div className="button-row"><button className="button primary" type="button" disabled={disabled||busy} onClick={()=>void run("sync")}>Sync now</button>
      {native&&status?.enabled&&<button className="button secondary" type="button" disabled={disabled||busy} onClick={()=>void run("access")}>Review Health access</button>}</div>}
    {!native&&<p className="tiny muted">Connect or change Apple Health read access on your iPhone. This web account can view synced data and manage detailed cloud sharing.</p>}
    <section className="health-settings">
      <h3>{native&&!status?.enabled?"Connect Apple Health":"Sync settings"}</h3>
      <p>Choose the detail level. Summaries include workouts, sleep, resting heart rate and HRV. Available workout averages are included.</p>
      <label>Workout recordings<select value={settings.mode} disabled={disabled||busy} onChange={e=>change({mode:e.target.value as HealthSyncMode})}>
        <option value="summaries">Summaries only</option>{native&&<option value="local">Detailed recordings on this iPhone only</option>}<option value="cloud">Detailed recordings across devices (recommended)</option>
      </select></label>
      {settings.mode!=="summaries"&&<><p>Detailed recordings include original timestamped HR, power, speed, distance, running form and recorded lap/segment events when available.</p>
        <label className="checkbox-label"><input type="checkbox" checked={settings.gps} disabled={disabled||busy} onChange={e=>change({gps:e.target.checked})}/> Include precise GPS routes and route-derived elevation</label></>}
      {native&&settings.mode!=="summaries"&&<details><summary>Recent history and advanced settings</summary><label>Detailed history<select value={settings.historyDays} disabled={disabled||busy} onChange={e=>change({historyDays:Number(e.target.value) as 7|28|84})}><option value={7}>7 days</option><option value={28}>28 days</option><option value={84}>84 days</option></select></label><p className="tiny muted">New workouts sync automatically. Older recordings outside this window can still be imported from individual reports/editors.</p></details>}
      <label className="checkbox-label"><input type="checkbox" checked={agreed||savedConsent} disabled={disabled||busy||savedConsent} onChange={e=>setAgreed(e.target.checked)}/> {savedConsent?"Consent saved for these settings.":native?"I agree to sync the selected Apple Health data, including automatic uploads to my private Trainkit account as described above.":"I agree to the selected account-wide detailed recording sharing settings."}{settings.mode==="cloud"&&settings.gps?" This includes precise GPS routes.":""}</label>
      <p className="tiny muted">{savedConsent?"Your saved consent stays checked when you return. Change the scope or stop uploads to update consent.":"Confirm the selected scope and save. Unsaved changes do not grant permission."}</p>
      <p className="tiny muted">Cloud data is private and account-authenticated, but readable by the service (not end-to-end encrypted). Detailed cloud scope applies to the account; HealthKit read permissions apply to this iPhone. Existing consent is unchanged until you save. Turning off GPS prevents new route uploads; it does not delete already synced routes.</p>
      <button type="button" className="button primary" disabled={!canSave} onClick={()=>void run("save")}>{busy?"Updating…":native&&!status?.enabled?"Connect Apple Health & sync":"Save Apple Health settings"}</button>
    </section>
    <details><summary>Measurement coverage and data management</summary>
      {readingCoverage.map(([name,count])=><p key={name}>{name}: {count}/{workouts.length} workout summaries with a recorded value.</p>)}
      <p className="tiny muted">Counts are not permission grants. Apple does not reveal which individual read permissions are denied. Some workouts have no raw samples or source-recorded segments.</p>
      {native&&status?.enabled&&<button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>void run("stop")}>Stop uploads on this iPhone</button>}
      {entries.length>0&&<button type="button" className="text-button danger" disabled={disabled||busy} onClick={()=>void run("delete-details")}>Delete all cloud detailed recordings</button>}
      <button type="button" className="text-button danger" disabled={disabled||busy} onClick={()=>void run("delete-all")}>Delete all cloud Health records</button>
      <p className="tiny muted">Ordinary backups reference synchronized recordings and retain unsynced local originals. They are not a complete offline copy of cloud history.</p>
    </details>
    <details><summary>Background delivery and missing readings</summary><p>On the updated native app, when detailed cloud sync is enabled on this iPhone, Trainkit uses the existing HealthKit observer lifecycle to upload missing original recordings without an open report. iOS controls wake time; a locked phone, force-quit app, unavailable data or expired sign-in can delay delivery. Opening Trainkit resumes foreground sync. Local-only recordings and enrichment of existing cloud versions are foreground work. No missing values are invented.</p><p>Review Health permissions in Apple Health → profile → Apps → Trainkit. Trainkit never changes your original Apple Health records.</p></details>
    {busy&&<p role="status">Updating Apple Health settings…</p>}{message&&<p role="status">{message}</p>}
  </section>;
}
