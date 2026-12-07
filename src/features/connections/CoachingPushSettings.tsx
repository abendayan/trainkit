import {useState} from "react";
import type {CoachingPushController} from "./useCoachingPush";
export default function CoachingPushSettings({controller,disabled=false}:{controller:CoachingPushController;disabled?:boolean}){
  const [consent,setConsent]=useState(false),v=controller.view,d=controller.device;
  if(!controller.native)return <section className="panel"><h3>iPhone notifications</h3><p>Enable lock-screen coaching alerts from the native iPhone app. Your private inbox is also available on the web.</p></section>;
  const active=!!v?.registrationId&&v.registrationId===d?.registrationId&&v.leaseActive&&!!d?.authorized;
  return <section className="panel" aria-label="Coaching notification settings"><h3>iPhone notifications</h3>
    <p>Receive a generic alert when a scheduled review is ready. No workout, recovery or personal details are sent to Apple or included on the lock screen. Opening the alert takes you to the authenticated training space.</p>
    <p className="tiny muted">Notifications are optional and best effort. This device must stay signed in; registration is renewed on app open and expires after 14 days without renewal. Disable anytime. The private inbox is authoritative.</p>
    {controller.message&&<p role="status" className="info-strip">{controller.message}</p>}{controller.busy&&<p role="status">Checking notification registration…</p>}
    {!d||!v?<p>Notification status not yet available.</p>:!d.available?<p>This build has no production push entitlement. A push-enabled TestFlight build is required.</p>:!v.configured?<p>Apple push credentials have not been configured on the server.</p>:!v.deliveryEnabled?<p>Enable scheduled coaching first.</p>:active?<p><strong>Enabled on this iPhone</strong>{v.lastAttempt?" · Last alert attempt: "+(v.lastAttempt.status==="accepted"?"accepted by APNs":v.lastAttempt.status==="claimed"?"claimed":"not confirmed"):""}</p>:<>
      {!d.authorized&&!d.canRequest&&<p>iOS notification permission is off. Enable Trainkit in iOS Settings before registering.</p>}
      <label className="checkbox-label"><input type="checkbox" checked={consent} disabled={disabled||controller.busy} onChange={e=>setConsent(e.target.checked)}/> I agree to receive generic coaching alerts on this iPhone and share its Apple notification token with Trainkit.</label>
      <button className="button primary" type="button" disabled={disabled||controller.busy||!consent||!d.authorized&&!d.canRequest} onClick={()=>{controller.enable();setConsent(false);}}>Enable notifications</button>
    </>}
    <div className="button-row">{(v?.registrationId||d?.registrationId)&&<button type="button" className="button secondary" disabled={disabled||controller.busy} onClick={controller.disable}>Disable on this device</button>}<button type="button" className="text-button" disabled={disabled||controller.busy} onClick={controller.refresh}>Refresh notification status</button></div>
  </section>;
}
