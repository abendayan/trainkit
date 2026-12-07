import { ArrowRight, ShieldCheck } from "lucide-react";
import LegacyRecovery from "./LegacyRecovery";
import {BrandMark} from "../../components/Primitives";
import "./legacy-device-recovery.css";

/** The old origin exposes only explicit recovery of unowned, pre-account data. */
export default function LegacyDeviceRecovery() {
  return <main className="legacy-device-page">
    <a className="legacy-device-brand" href="https://trainkit.dev/" aria-label="Trainkit home"><BrandMark/>trainkit</a>
    <header>
      <span className="legacy-device-eyebrow">PREVIOUS DEVICE DATA</span>
      <h1>Bring your earlier training log with you.</h1>
      <p>Trainkit has moved to trainkit.dev. Browser records saved before accounts stay on the original address, in the browser and device where you created them.</p>
    </header>
    <section className="panel legacy-device-instructions" aria-labelledby="legacy-device-steps">
      <ShieldCheck size={24} />
      <h2 id="legacy-device-steps">Recover a backup you own</h2>
      <ol>
        <li>Use the same browser and device where you used the earlier Trainkit.</li>
        <li>Confirm below that you used this device, then download the backup and review it privately.</li>
        <li>Sign in at trainkit.dev and use Your data → Restore backup only after checking that the records belong to you. Restoring replaces that account’s current records on this device.</li>
      </ol>
      <p>This recovery page does not open an account or show account training records. Your earlier device data stays here until you choose what to do with your downloaded backup.</p>
    </section>
    <LegacyRecovery />
    <a className="button primary" href="https://trainkit.dev/">Open Trainkit and sign in <ArrowRight size={16} /></a>
  </main>;
}
