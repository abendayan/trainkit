/** Evidence supports the monitoring method, not a validated Trainkit fitness score. */
export default function AnalysisMethods() {
  return <details className="analysis-methods">
    <summary>Methods, evidence & limits</summary>
    <p>Totals include the values in your saved activities. Missing measurements are left blank. For combined averages, longer workouts contribute more: each workout’s average is multiplied by its duration, then the results are divided by the total duration of workouts with that measurement. This is an estimate because a device may record only part of a workout. Ranges show the lowest and highest recorded values, not confidence intervals.</p>
    <p>For a useful comparison, keep the recording source, sensor, test method, route, pace and conditions as similar as possible. A source name does not identify the exact sensor or its calibration. Whole-workout heart rate and power averages cannot tell you time in zones, threshold power, running economy or a change in fitness. Running power estimates also vary by device.</p>
    <p>Running step rate is estimated as recorded steps divided by active workout minutes. It does not show how cadence changed during the run. Stride length, ground contact time and vertical oscillation vary with speed and conditions; there is no single target here that applies to everyone.</p>
    <p>Energy values are estimates from your recording device, rather than a personal fueling target. In Recovery, training load uses activity minutes × your effort rating (RPE, 0–10). Activities without an effort rating are left out, and the count is shown. The same load value in different sports can affect you differently.</p>
    <ul>
      <li><a href="https://pubmed.ncbi.nlm.nih.gov/28463642/" target="_blank" rel="noreferrer">Bourdon et al., 2017 — training-load monitoring consensus</a>: interpret internal and external load together and account for individual context.</li>
      <li><a href="https://pubmed.ncbi.nlm.nih.gov/11708692/" target="_blank" rel="noreferrer">Foster et al., 2001 — session-RPE validation</a>: supports duration × whole-session effort as a practical load measure.</li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5491979/" target="_blank" rel="noreferrer">Shcherbina et al., 2017 — wearable validation study</a>: heart-rate and energy accuracy differed; results from those devices do not validate your current device.</li>
      <li><a href="https://pubmed.ncbi.nlm.nih.gov/32212955/" target="_blank" rel="noreferrer">Cerezuela-Espejo et al., 2021 — running-power device validation</a>: repeatability and concurrent validity differed across five technologies.</li>
      <li><a href="https://pubmed.ncbi.nlm.nih.gov/38349337/" target="_blank" rel="noreferrer">Tanji et al., 2024 — ground contact and running economy</a>: an association in highly trained runners does not establish a universal technique prescription.</li>
    </ul>
    <p className="tiny muted">Evidence reviewed 6 December 2026. These publications inform interpretation; they do not clinically validate this app. Recovery baselines and comparison matching rules are display conventions, not validated readiness or injury thresholds.</p>
  </details>;
}
