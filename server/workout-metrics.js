/** One measurement contract for imports, cloud storage, backups and analysis. */
export const workoutMetricDefinitions = {
  avgHeartRate: { label: 'Average heart rate', unit: 'bpm', min: 20, max: 250, sports: ['run','bike','swim'], aggregate: 'average' },
  minHeartRate: { label: 'Minimum heart rate', unit: 'bpm', min: 20, max: 250, sports: ['run','bike','swim'], aggregate: 'min' },
  maxHeartRate: { label: 'Maximum heart rate', unit: 'bpm', min: 20, max: 250, sports: ['run','bike','swim'], aggregate: 'max' },
  avgPowerWatts: { label: 'Average power', unit: 'W', min: Number.MIN_VALUE, max: 3000, sports: ['run','bike'], aggregate: 'average' },
  maxPowerWatts: { label: 'Maximum power', unit: 'W', min: Number.MIN_VALUE, max: 5000, sports: ['run','bike'], aggregate: 'max' },
  elevationM: { label: 'Climbing', unit: 'm', min: 0, max: 100000, sports: ['run','bike'], aggregate: 'sum' },
  elevationDescentM: { label: 'Descent', unit: 'm', min: 0, max: 100000, sports: ['run','bike'], aggregate: 'sum' },
  activeEnergyKcal: { label: 'Active energy (device estimate)', unit: 'kcal', min: 0, max: 100000, sports: ['run','bike','swim'], aggregate: 'sum' },
  basalEnergyKcal: { label: 'Resting energy during workout (device estimate)', unit: 'kcal', min: 0, max: 100000, sports: ['run','bike','swim'], aggregate: 'sum' },
  stepCount: { label: 'Steps', unit: 'steps', min: 1, max: 1000000, sports: ['run'], aggregate: 'sum' },
  avgCadence: { label: 'Average cadence', unit: '/min', min: Number.MIN_VALUE, max: 400, sports: ['run','bike'], aggregate: 'average' },
  avgSpeedKmh: { label: 'Average recorded speed', unit: 'km/h', min: Number.MIN_VALUE, max: 200, sports: ['run','bike','swim'], aggregate: 'average' },
  maxSpeedKmh: { label: 'Maximum recorded speed', unit: 'km/h', min: Number.MIN_VALUE, max: 200, sports: ['run','bike','swim'], aggregate: 'max' },
  runningStrideLengthM: { label: 'Stride length', unit: 'm', min: Number.MIN_VALUE, max: 10, sports: ['run'], aggregate: 'average' },
  runningGroundContactTimeMs: { label: 'Ground contact time', unit: 'ms', min: Number.MIN_VALUE, max: 2000, sports: ['run'], aggregate: 'average' },
  runningVerticalOscillationCm: { label: 'Vertical oscillation', unit: 'cm', min: Number.MIN_VALUE, max: 100, sports: ['run'], aggregate: 'average' },
  swimStrokeCount: { label: 'Swim strokes', unit: 'strokes', min: 1, max: 1000000, sports: ['swim'], aggregate: 'sum' },
  poolLengthM: { label: 'Pool length', unit: 'm', min: Number.MIN_VALUE, max: 1000, sports: ['swim'], aggregate: 'range' },
};
/** @typedef {keyof typeof workoutMetricDefinitions} WorkoutMetricKey */
export const workoutMetricKeys = /** @type {WorkoutMetricKey[]} */ (Object.keys(workoutMetricDefinitions));
/** @param {Record<string,any>} value @param {string} sport */
export function validWorkoutMetrics(value, sport) {
  return workoutMetricKeys.every(key => {
    const n = value[key], definition = workoutMetricDefinitions[key];
    return n === undefined || (definition.sports.includes(sport) && typeof n === 'number' && Number.isFinite(n) && n >= definition.min && n <= definition.max &&
      (key !== 'swimStrokeCount' || Number.isSafeInteger(n)));
  });
}
/** @param {Record<string,any>} value @returns {Partial<Record<WorkoutMetricKey,number>>} */
export function pickWorkoutMetrics(value) {
  return Object.fromEntries(workoutMetricKeys.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
}
