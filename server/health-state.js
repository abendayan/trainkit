import { createHash, randomUUID } from "node:crypto";

export const HEALTH_LIMITS = Object.freeze({ maxRecordsPerBatch: 500, maxDeletedIdsPerBatch: 500, maxBodyBytes: 512 * 1024 });
export const MAX_STATE_BYTES = 24 * 1024 * 1024;
const MAX_RECORDS = 50000, MAX_TOMBSTONES = 100000, MAX_DEVICES = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** @typedef {{id:string,type:'workout'|'sleep'|'restingHeartRate'|'hrv',sourceName:string,sourceBundle:string,start:string,end:string,day:string,sport?:'run'|'bike'|'swim',durationMin?:number,distanceKm?:number,value?:number,avgHeartRate?:number,avgPowerWatts?:number,elevationM?:number,swimStrokeCount?:number,poolLengthM?:number}} HealthRecord */
/** @typedef {{revision:number,consentId:string,enabled:boolean,consent:{version:number,grantedAt:string},sequence:number,batchId:string|null,batchHash:string|null}} Device */
/** @typedef {{format:1,generation:string,revision:string,devices:Record<string,Device>,records:Record<string,HealthRecord>,tombstones:Record<string,true>,lastSyncedAt:string|null}} HealthState */
export class HealthError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) { super(message); this.status = status; }
}
/** @param {unknown} value @returns {value is Record<string,any>} */
export const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value @returns {value is string} */
export const uuid = (value) => typeof value === 'string' && UUID.test(value);
/** @param {string} userId */
export const healthScope = (userId) => createHash('sha256').update(userId).digest('hex');
/** @returns {HealthState} */
export const newHealthState = () => ({ format: 1, generation: randomUUID(), revision: randomUUID(), devices: {}, records: {}, tombstones: {}, lastSyncedAt: null });
/** @param {unknown} value */
function timestamp(value) {
  if (typeof value !== 'string' || value.length > 35) return false;
  const parts = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!parts || Number(parts[2]) > 23 || Number(parts[3]) > 59 || Number(parts[4]) > 59 || !Number.isFinite(Date.parse(value))) return false;
  const calendarDate = new Date(`${parts[1]}T00:00:00Z`);
  return Number.isFinite(calendarDate.getTime()) && calendarDate.toISOString().slice(0,10) === parts[1];
}
/** @param {unknown} value @param {number} limit */
const text = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value);
/** @param {unknown} value @param {number} low @param {number} high */
const finite = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const workoutMetricKeys = /** @type {const} */ (['avgHeartRate','avgPowerWatts','elevationM','swimStrokeCount','poolLengthM']);
/** @param {unknown} input @returns {HealthRecord} */
export function validateHealthRecord(input) {
  if (!object(input)) throw new HealthError(400, 'Invalid health record.');
  const allowed = ['id','type','sourceName','sourceBundle','start','end','day','sport','durationMin','distanceKm','value', ...workoutMetricKeys];
  if (Object.keys(input).some((key) => !allowed.includes(key)) || !uuid(input.id) || !text(input.sourceName,150) || !text(input.sourceBundle,140) ||
      !timestamp(input.start) || !timestamp(input.end) || typeof input.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(input.day))
    throw new HealthError(400, 'Invalid health record fields.');
  const start = Date.parse(input.start), end = Date.parse(input.end), day = Date.parse(`${input.day}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== input.day || start < Date.UTC(1970,0,1) || end < start || end > Date.now() + 86400000 || end - start > 7 * 86400000 || Math.abs(day - (input.type === 'sleep' ? end : start)) > 2 * 86400000)
    throw new HealthError(400, 'Invalid health record date range.');
  if (input.type === 'workout') {
    if (!['run','bike','swim'].includes(input.sport) || !finite(input.durationMin, 0.001, 10080) || input.durationMin > (end-start)/60000 + 1 || (input.distanceKm !== undefined && (!finite(input.distanceKm,Number.MIN_VALUE,10000))) || input.value !== undefined)
      throw new HealthError(400, 'Invalid workout.');
    if ((input.avgHeartRate !== undefined && !finite(input.avgHeartRate,20,250)) ||
        (input.avgPowerWatts !== undefined && (input.sport === 'swim' || !finite(input.avgPowerWatts,Number.MIN_VALUE,3000))) ||
        (input.elevationM !== undefined && (input.sport === 'swim' || !finite(input.elevationM,0,100000))) ||
        (input.swimStrokeCount !== undefined && (input.sport !== 'swim' || !Number.isSafeInteger(input.swimStrokeCount) || !finite(input.swimStrokeCount,1,1000000))) ||
        (input.poolLengthM !== undefined && (input.sport !== 'swim' || !finite(input.poolLengthM,Number.MIN_VALUE,1000))))
      throw new HealthError(400, 'Invalid workout measurements.');
  } else if (input.type === 'sleep') {
    if (end <= start || end-start > 86400000 || input.sport !== undefined || input.durationMin !== undefined || input.distanceKm !== undefined || input.value !== undefined)
      throw new HealthError(400, 'Invalid asleep interval.');
  } else if (input.type === 'restingHeartRate' || input.type === 'hrv') {
    if (!finite(input.value, input.type === 'hrv' ? 0.001 : 20, input.type === 'hrv' ? 500 : 250) || input.sport !== undefined || input.durationMin !== undefined || input.distanceKm !== undefined)
      throw new HealthError(400, 'Invalid recovery measurement.');
  } else throw new HealthError(400, 'Unsupported health record type.');
  if (input.type !== 'workout' && workoutMetricKeys.some(key => input[key] !== undefined))
    throw new HealthError(400, 'Workout measurements require a workout.');
  // Fixed key order makes a retried JSON payload independent of incoming object order.
  return { id: input.id, type: input.type, sourceName: input.sourceName, sourceBundle: input.sourceBundle, start: input.start, end: input.end, day: input.day,
    ...(input.type === 'workout' ? { sport: input.sport, durationMin: input.durationMin, ...(input.distanceKm !== undefined ? { distanceKm: input.distanceKm } : {}),
      ...Object.fromEntries(workoutMetricKeys.filter(key => input[key] !== undefined).map(key => [key,input[key]])) } : {}),
    ...(input.value !== undefined ? { value: input.value } : {}) };
}
/** @param {HealthState} state @param {string|undefined} deviceId */
export function healthStatus(state, deviceId) {
  const device = deviceId ? state.devices[deviceId] : undefined;
  return { generation: state.generation, consentRevision: device?.revision ?? 0, enabled: device?.enabled ?? false, consentId: device?.consentId ?? null, nextSequence: (device?.sequence ?? 0) + 1, limits: HEALTH_LIMITS };
}
/** Date attribution and source labels may vary by device timezone or source rename.
 * Keep the first presentation while comparing immutable HealthKit sample contents.
 * @param {HealthRecord} record
 */
function sampleContent(record) {
  const { day: _day, sourceName: _sourceName, distanceKm: _distance, avgHeartRate: _heartRate, avgPowerWatts: _power, elevationM: _elevation, swimStrokeCount: _strokes, poolLengthM: _pool, ...content } = record;
  return JSON.stringify(content);
}
/** Validate before any storage mutation. @param {unknown} body @returns {Record<string,any>} */
export function validateHealthMutation(body) {
  if (!object(body) || !uuid(body.deviceId) || !uuid(body.generation) || !uuid(body.consentId) || !['consent','disable','sync'].includes(body.action))
    throw new HealthError(400, 'Invalid health synchronization request.');
  const common = ['action','deviceId','generation','consentId'];
  const allowed = [...common, ...(body.action === 'sync' ? ['batchId','sequence','records','deletedIds'] : body.action === 'consent' ? ['consentRevision','consent'] : [])];
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new HealthError(400, 'Unexpected health synchronization fields.');
  if (body.action === 'consent') {
    if (!Number.isSafeInteger(body.consentRevision) || body.consentRevision < 0 || !object(body.consent) || Object.keys(body.consent).sort().join(',') !== 'grantedAt,version' || body.consent.version !== 1 || !timestamp(body.consent.grantedAt) || Math.abs(Date.now()-Date.parse(body.consent.grantedAt)) > 86400000)
      throw new HealthError(400, 'Explicit current health cloud consent is required.');
    return { ...body, consent: { version: body.consent.version, grantedAt: body.consent.grantedAt } };
  }
  if (body.action === 'sync') {
    if (!uuid(body.batchId) || !Number.isSafeInteger(body.sequence) || body.sequence < 1 || !Array.isArray(body.records) || !Array.isArray(body.deletedIds))
      throw new HealthError(400, 'Invalid health batch.');
    if (body.records.length > HEALTH_LIMITS.maxRecordsPerBatch || body.deletedIds.length > HEALTH_LIMITS.maxDeletedIdsPerBatch) throw new HealthError(413, 'Health batch exceeds supported limits.');
    const normalized = { ...body, records: body.records.map(validateHealthRecord), deletedIds: [...new Set(body.deletedIds)].sort() };
    if (normalized.deletedIds.some((id) => !uuid(id)) || new Set(normalized.records.map((/** @type {HealthRecord} */ record) => record.id)).size !== normalized.records.length)
      throw new HealthError(400, 'Invalid or duplicate HealthKit sample identifier.');
    return normalized;
  }
  return body;
}
/** Mutates only a freshly read snapshot. @param {HealthState} state @param {Record<string,any>} body */
export function applyHealthMutation(state, body) {
  if (state.generation !== body.generation) throw new HealthError(409, 'Cloud health was reset. Explicitly enable cloud sync again.');
  const old = state.devices[body.deviceId];
  if (body.action === 'consent') {
    if (old?.enabled && old.consentId === body.consentId && old.revision === body.consentRevision + 1 && JSON.stringify(old.consent) === JSON.stringify(body.consent))
      return { changed: false, response: healthStatus(state, body.deviceId) };
    if ((old?.revision ?? 0) !== body.consentRevision || old?.consentId === body.consentId)
      throw new HealthError(409, 'Consent changed. Refresh status before explicitly enabling sync again.');
    if (!old && Object.keys(state.devices).length >= MAX_DEVICES) throw new HealthError(413, 'Health sync supports up to 20 devices.');
    state.devices[body.deviceId] = { revision: body.consentRevision + 1, consentId: body.consentId, enabled: true, consent: body.consent, sequence: 0, batchId: null, batchHash: null };
    return { changed: true, snapshotChanged: true, response: healthStatus(state, body.deviceId) };
  }
  if (!old || old.consentId !== body.consentId || !old.enabled) {
    if (body.action === 'disable' && old && old.consentId === body.consentId) return { changed: false, response: healthStatus(state, body.deviceId) };
    throw new HealthError(409, 'Health sync consent is no longer active.');
  }
  if (body.action === 'disable') {
    old.enabled = false; old.revision++;
    return { changed: true, snapshotChanged: true, response: healthStatus(state, body.deviceId) };
  }
  const canonicalRecords = [...body.records].sort((a,b) => a.id.localeCompare(b.id));
  const batchHash = createHash('sha256').update(JSON.stringify({ records: canonicalRecords, deletedIds: body.deletedIds })).digest('hex');
  if (body.sequence === old.sequence && body.batchId === old.batchId && batchHash === old.batchHash)
    return { changed: false, response: { accepted: true, batchId: body.batchId, sequence: body.sequence, recordCount: Object.keys(state.records).length } };
  if (body.sequence === old.sequence && body.batchId === old.batchId)
    throw new HealthError(422, 'The saved health batch has different contents. Retry its original contents.');
  if (body.sequence !== old.sequence + 1 || body.batchId === old.batchId) throw new HealthError(409, 'Batch sequence conflict. Retry the saved batch or refresh consent.');
  let snapshotChanged = false;
  for (const record of body.records) {
    if (state.tombstones[record.id]) continue; // HealthKit UUIDs are immutable; deletions always win, including delayed devices.
    const existing = state.records[record.id];
    if (existing && (sampleContent(existing) !== sampleContent(record) ||
        (existing.distanceKm !== undefined && record.distanceKm !== undefined && existing.distanceKm !== record.distanceKm)))
      throw new HealthError(422, 'A HealthKit sample identifier already has different immutable contents.');
    if (!existing) { state.records[record.id] = record; snapshotChanged = true; }
    else {
      // Earlier clients could not read distance statistics for every source.
      // Fill an unavailable distance once; known sample distances stay immutable.
      if (existing.distanceKm === undefined && record.distanceKm !== undefined) {
        existing.distanceKm = record.distanceKm; snapshotChanged = true;
      }
      // Associated workout statistics can become available after the original
      // sample. A historical reimport enriches them without changing identity,
      // base sample content or erasing measurements unavailable on this device.
      for (const key of workoutMetricKeys) {
        if (record[key] !== undefined && record[key] !== existing[key]) {
          existing[key] = record[key]; snapshotChanged = true;
        }
      }
    }
  }
  for (const id of body.deletedIds) {
    if (state.records[id] || !state.tombstones[id]) snapshotChanged = true;
    delete state.records[id]; state.tombstones[id] = true;
  }
  const count = Object.keys(state.records).length;
  if (count > MAX_RECORDS || Object.keys(state.tombstones).length > MAX_TOMBSTONES) throw new HealthError(413, 'Cloud health capacity reached. Delete cloud health before starting a new history window.');
  old.sequence = body.sequence; old.batchId = body.batchId; old.batchHash = batchHash;
  if (snapshotChanged) state.lastSyncedAt = new Date().toISOString();
  return { changed: true, snapshotChanged, response: { accepted: true, batchId: body.batchId, sequence: body.sequence, recordCount: count } };
}
