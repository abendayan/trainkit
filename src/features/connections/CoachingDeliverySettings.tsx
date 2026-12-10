import {useState} from "react";
import {validDeliverySettings} from "../../../server/coaching-delivery.js";
import type {DeliverySettings} from "./coachingDelivery";
import type {DeliveryController} from "./useCoachingDelivery";
import CoachingPushSettings from "./CoachingPushSettings";
const names={morning:"Morning briefing",evening:"Tomorrow's preview",weekly:"Friday review"} as const;
function Editor({controller,initial}:{controller:DeliveryController;initial:DeliverySettings|null}){
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
  const [settings,setSettings]=useState<DeliverySettings>(initial??{timezone,morning:"05:00",evening:"18:00",weekly:"16:00",postWorkout:true,includeHealth:false});
  const [consent,setConsent]=useState(false);
  // Only a server-confirmed schedule grants saved consent; an unsaved edit
  // must still be explicitly confirmed, including any change to Health scope.
  const savedConsent=initial!==null&&initial.timezone===settings.timezone&&initial.morning===settings.morning&&initial.evening===settings.evening&&initial.weekly===settings.weekly&&initial.postWorkout===settings.postWorkout&&initial.includeHealth===settings.includeHealth;
  const patch=(change:Partial<DeliverySettings>)=>{setSettings(s=>({...s,...change}));setConsent(false);};
  return <form className="form" onSubmit={e=>{e.preventDefault();if(!controller.busy&&!savedConsent&&consent&&validDeliverySettings(settings))controller.save(settings);}}>
    <fieldset disabled={controller.busy} style={{border:0,padding:0,margin:0,minWidth:0,display:"grid",gap:"inherit"}}>
    <label>Time zone (IANA name)<input value={settings.timezone} required maxLength={80} onChange={e=>patch({timezone:e.target.value})} placeholder="Asia/Jerusalem"/></label>
    <p className="tiny muted">Times are local to this chosen zone, including daylight saving. Server checks are periodic; exact-minute delivery is not guaranteed.</p>
    {(["morning","evening","weekly"] as const).map(key=><div key={key}>
      <label className="checkbox-label"><input type="checkbox" checked={settings[key]!==null} onChange={e=>patch({[key]:e.target.checked?key==="morning"?"05:00":key==="evening"?"18:00":"16:00":null})}/>{names[key]}</label>
      {settings[key]!==null&&<label>{names[key]} time<input type="time" required value={settings[key]??""} onChange={e=>patch({[key]:e.target.value})}/></label>}
    </div>)}
    <label className="checkbox-label"><input type="checkbox" checked={settings.postWorkout} onChange={e=>patch({postWorkout:e.target.checked})}/> Review newly synchronized workouts</label>
    <label className="checkbox-label"><input type="checkbox" checked={settings.includeHealth} onChange={e=>patch({includeHealth:e.target.checked})}/> Also use existing account-cloud Apple Health summaries and recovery measurements for these reviews</label>
    <p className="tiny muted">This does not enable Health sharing or read raw tracks. Changing this permission clears previously generated inbox summaries. Local journal snapshots are separate.</p>
    <label className="checkbox-label"><input type="checkbox" checked={savedConsent||consent} disabled={savedConsent} onChange={e=>setConsent(e.target.checked)}/> I consent to scheduled server-side coaching using these synced records and private account inbox storage.</label>
    {savedConsent?<p role="status" className="tiny muted">Consent saved. Scheduled coaching is enabled. Change the schedule to edit it, or disable scheduled coaching below to revoke consent.</p>:<p className="tiny muted">Confirm and save these settings to enable or update scheduled coaching.</p>}
    <button type="submit" className="button primary" disabled={controller.busy||savedConsent||!consent||!validDeliverySettings(settings)}>{controller.busy?"Checking settings…":savedConsent?"Schedule saved":initial?"Save schedule":"Enable scheduled coaching"}</button>
    </fieldset>
  </form>;
}
export default function CoachingDeliverySettings({controller,disabled=false}:{controller:DeliveryController;disabled?:boolean}){
  const v=controller.view;
  return <><section className="panel" aria-label="Scheduled coaching settings"><p className="eyebrow">COACHING DELIVERY</p><h2>Scheduled coaching</h2>
    <p>Prepare morning, evening, post-workout and Friday reviews in your private account inbox, even when Trainkit is closed. It uses the same review engine as Today and never changes your calendar automatically.</p>
    <p className="tiny muted">Server-readable synced data only, with separate consent for Health summaries. The inbox keeps at most 30 recent entries within a storage limit. Native notification delivery requires separate device consent and an APNs-enabled build.</p>
    {controller.error&&<p role="alert" className="info-strip">{controller.error}</p>}{controller.busy&&<p role="status">Checking delivery settings…</p>}
    {!v?<p>Delivery status not loaded.</p>:!v.cloudEnabled?<p>Enable coaching sync first.</p>:!v.schedulerConfigured?<p>Server scheduler has not been configured. Scheduled reviews cannot run yet.</p>:!disabled&&<Editor key={v.generation+":"+v.revision} controller={controller} initial={v.settings}/>}
    {v?.settings&&<div className="button-row"><button type="button" className="button secondary danger" disabled={disabled||controller.busy} onClick={()=>{if(window.confirm("Stop scheduled coaching and delete all server-generated inbox reviews for this account? Synced coaching records and local journal snapshots will remain."))controller.remove();}}>Disable &amp; delete inbox</button></div>}
    <button type="button" className="text-button" disabled={disabled||controller.busy} onClick={controller.refresh}>Refresh delivery status</button>
  </section><CoachingPushSettings controller={controller.push} disabled={disabled}/></>;
}
export function CoachingInbox({controller,onSettings,onReport,hasWorkout}:{controller:DeliveryController;onSettings:()=>void;onReport:(id:string)=>void;hasWorkout:(id:string)=>boolean}){
  const v=controller.view;
  if(!v?.cloudEnabled&&!v?.settings)return null;
  return <section className="panel" aria-label="Scheduled coaching inbox"><p className="eyebrow">PRIVATE COACHING INBOX</p><h2>Scheduled reviews</h2>
    {!v.settings?<p>Set up scheduled coaching to receive server-prepared reviews.</p>:<p className="tiny muted">Prepared from the synced revision at the displayed time, not a live report. Open the current analysis before making decisions.</p>}
    {controller.error&&<p role="alert">{controller.error}</p>}
    {v.settings&&!v.entries.length&&<p>No scheduled reviews yet. The server must receive the due schedule or a new synchronized workout.</p>}
    {v.entries.map(entry=><details key={entry.id} className="advanced-section"><summary>{entry.title} · {entry.date}</summary>
      <p className="tiny muted">Generated {new Date(entry.createdAt).toLocaleString()} · coaching data as of {new Date(entry.sourceUpdatedAt).toLocaleString()}</p>
      <ul>{entry.lines.map((line,i)=><li key={i}>{line}</li>)}</ul>
      {entry.workoutId&&hasWorkout(entry.workoutId)&&<button className="button secondary" type="button" onClick={()=>onReport(entry.workoutId!)}>Open current workout analysis</button>}
      {entry.workoutId&&!hasWorkout(entry.workoutId)&&<p className="tiny muted">The full workout is not available on this device yet.</p>}
    </details>)}
    <div className="button-row"><button type="button" className="button secondary" onClick={onSettings}>Delivery settings</button><button type="button" className="text-button" disabled={controller.busy} onClick={controller.refresh}>Refresh inbox</button></div>
  </section>;
}
