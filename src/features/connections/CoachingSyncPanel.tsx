import {useState} from "react";
import type {AppState} from "../../types";
import type {CoachingSyncController,CoachingSyncReview} from "./useCoachingSync";
import type {ConflictChoice} from "./coachingState";
function Review({review,controller}:{review:CoachingSyncReview;controller:CoachingSyncController}){
  const [choices,setChoices]=useState<Record<string,ConflictChoice>>({});
  return <section className="form" aria-label="Coaching sync conflicts"><h3>Review conflicting records</h3>
    <p>Both versions are preserved until you choose. Independent changes will be combined. The planning calendar and journal are one group to preserve undo history; strength/fueling/context and matches/details are also grouped.</p>
    {review.conflicts.map(c=><article className="panel" key={c.key}><h4>{c.label}</h4><p>{c.reason}</p>
      {(["device","cloud"] as const).map(side=><details key={side}><summary>{side==="device"?"This device":"Cloud copy"}</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:240,overflow:"auto"}}>{c[side]===undefined?"Record removed":JSON.stringify(c[side],null,2)}</pre></details>)}
      <label>Choose version<select value={choices[c.key]??""} onChange={e=>setChoices(old=>({...old,[c.key]:e.target.value as ConflictChoice}))}><option value="">Choose…</option><option value="device">Keep this device</option><option value="cloud">Keep cloud copy</option></select></label>
    </article>)}
    <p className="tiny muted">A local recovery point will be created before resolving. Accepting a cloud deletion or changed workout identity can remove or detach a local recording. Confirmed choices may replace the other cloud version; copy any cloud details you want to keep before proceeding. Changed revisions or local evidence require a fresh review.</p>
    <div className="button-row"><button className="button primary" type="button" disabled={controller.busy||!review.conflicts.every(c=>choices[c.key]==="device"||choices[c.key]==="cloud")} onClick={()=>{if(window.confirm("Apply the selected versions and sync the combined records?"))controller.resolve(choices,review);}}>Apply selected versions</button><button className="button secondary" type="button" disabled={controller.busy} onClick={controller.refresh}>Refresh versions</button><button className="text-button" type="button" onClick={controller.stop}>Pause sync</button></div>
  </section>;
}
export default function CoachingSyncPanel({state,controller,disabled=false}:{state:AppState;controller:CoachingSyncController;disabled?:boolean}){
  const [consent,setConsent]=useState(false),local=state.coachingSync;
  return <section className="panel form" aria-label="Coaching cloud synchronization"><p className="eyebrow">YOUR ACCOUNT · COACHING STATE</p><h2>Coaching sync</h2>
    <p>Keep plans, calendar decisions, coaching journal, check-ins, strength, fueling, workout summaries from manual/file imports, and workout feedback/matches consistent across signed-in devices.</p>
    <p>Apple Health measurements and detailed recordings stay under their separate settings. Health workout feedback can wait for its matching recording on another device; coaching notes may still contain sensitive health or location context you entered or saved in a report.</p>
    <p className="tiny muted">Private account storage over TLS, server-readable and not end-to-end encrypted. This is distinct from passphrase-encrypted device transfer. Up to 3 MiB of coaching state; sync runs while the app is open and when it returns to the foreground.</p>
    <p><strong>{local?.enabled?"Enabled on this device":local?"Paused on this device":"Not connected on this device"}</strong>{local?.updatedAt?" · Cloud revision "+new Date(local.updatedAt).toLocaleString():""}</p>
    {!!local?.pendingHealthIds.length&&<p className="tiny muted">{local.pendingHealthIds.length} feedback records are waiting for their matching Apple Health workout. Enable/import Health separately to see them.</p>}
    {!local?.enabled&&!controller.review&&<label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled||controller.busy} onChange={e=>setConsent(e.target.checked)}/> I agree to share the coaching data described above with my Trainkit account.</label>}
    <div className="button-row">{local?.enabled?<><button className="button primary" type="button" disabled={disabled||controller.busy||!!controller.review} onClick={controller.sync}>Sync now</button><button className="button secondary" type="button" disabled={disabled} onClick={controller.stop}>Pause on this device</button></>:!controller.review&&<button className="button primary" type="button" disabled={disabled||controller.busy||!consent} onClick={controller.connect}>Connect coaching sync</button>}</div>
    {controller.busy&&<p role="status">Checking coaching revisions…</p>}{controller.message&&<p role="status" className="info-strip">{controller.message}</p>}
    {controller.review&&!disabled&&<Review key={controller.review.id} review={controller.review} controller={controller}/>}
    <details><summary>Delete cloud coaching data</summary><p>Stops account coaching sharing and removes the active cloud copy. Other devices will pause when they next connect. Local training data and existing backups remain. Reconnection requires explicit consent; stale writes cannot recreate the deleted copy.</p><button className="button secondary danger" type="button" disabled={disabled||controller.busy} onClick={controller.remove}>Delete cloud coaching copy</button></details>
    <p className="tiny muted">No automatic calendar changes or scheduled closed-app coaching are enabled by synchronization.</p>
  </section>;
}
