import { randomUUID } from 'node:crypto';
import { put, get, list, del, BlobPreconditionFailedError } from '@vercel/blob';
import { queueTrackCleanup, drainTrackCleanup, trackCleanupPending } from '../server/track-cleanup.js';
import { AppAuthError, permittedOrigin, verifyAppSession } from './auth-session.js';
import { HEALTH_LIMITS, MAX_STATE_BYTES, HealthError, object, uuid, healthScope, newHealthState, healthStatus, validateHealthMutation, applyHealthMutation } from '../server/health-state.js';

/** @param {ReadableStream<Uint8Array>} stream @param {number} limit */
async function readStream(stream, limit) {
  const reader = stream.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      const item = await reader.read(); if (item.done) break;
      size += item.value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); throw new HealthError(413, 'Health data exceeds supported limits.'); }
      chunks.push(Buffer.from(item.value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}
/** @param {import('node:http').IncomingMessage & {body?:unknown}} req */
async function readBody(req) {
  if (Number(req.headers['content-length'] ?? 0) > HEALTH_LIMITS.maxBodyBytes) throw new HealthError(413, 'Health batch exceeds 512 KiB.');
  let text;
  if (req.body !== undefined) text = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  else {
    let size = 0; const chunks = [];
    for await (const chunk of req) {
      size += Buffer.byteLength(chunk);
      if (size > HEALTH_LIMITS.maxBodyBytes) throw new HealthError(413, 'Health batch exceeds 512 KiB.');
      chunks.push(Buffer.from(chunk));
    }
    text = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.byteLength(text) > HEALTH_LIMITS.maxBodyBytes) throw new HealthError(413, 'Health batch exceeds 512 KiB.');
  try { return JSON.parse(text); } catch { throw new HealthError(400, 'Provide a valid JSON health batch.'); }
}
/** Atomic private snapshots: every mutation, including revocation/deletion, compares the
 * ETag from an uncached origin read. A losing writer reloads consent before retrying.
 * @param {{put:typeof put,get:typeof get,list?:typeof list,del?:typeof del}} store
 * @param {typeof verifyAppSession} authenticate
 */
export function createHealthHandler(store, authenticate = verifyAppSession) {
  /** @param {string} path @returns {Promise<{state:import('../server/health-state.js').HealthState,etag:string|null}>} */
  async function load(path) {
    // A compressed GET may expose a weak representation ETag, which cannot be
    // used for If-Match. Read identity bytes so CAS uses the origin's strong tag.
    const result = await store.get(path, { access: 'private', useCache: false, headers: { 'Accept-Encoding': 'identity' } });
    if (!result) return { state: newHealthState(), etag: null };
    if (result.statusCode !== 200) throw new Error('Health origin read failed');
    if (result.blob.size > MAX_STATE_BYTES) { await result.stream.cancel().catch(() => {}); throw new Error('Health snapshot size'); }
    const state = JSON.parse(await readStream(result.stream, MAX_STATE_BYTES));
    if (!object(state) || state.format !== 1 || !uuid(state.generation) || !uuid(state.revision) || !object(state.records) || !object(state.devices) || !object(state.tombstones) || typeof result.blob.etag !== 'string') throw new Error('Invalid health snapshot');
    return { state: /** @type {import('../server/health-state.js').HealthState} */ (state), etag: result.blob.etag };
  }
  /** @param {string} path @param {import('../server/health-state.js').HealthState} state @param {string|null} etag */
  async function save(path, state, etag) {
    const text = JSON.stringify(state);
    if (Buffer.byteLength(text) > MAX_STATE_BYTES) throw new HealthError(413, 'Cloud health capacity reached. Delete cloud health before starting a new history window.');
    await store.put(path, text, { access: 'private', addRandomSuffix: false, contentType: 'application/json', ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
  }
  /** @param {unknown} error */
  const conflict = (error) => error instanceof BlobPreconditionFailedError || (error instanceof Error && (error.name === 'BlobPreconditionFailedError' || error.message.includes('already exists')));
  /** @param {import('node:http').IncomingMessage & {body?:unknown}} req @param {import('node:http').ServerResponse} res */
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Vary', 'Origin');
    /** @param {number} status @param {unknown} value */
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    const origin = req.headers.origin;
    if (origin && !permittedOrigin(origin)) return json(403, { error: 'Origin is not permitted.' });
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS'); res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type'); res.writeHead(204); res.end(); return; }
    if (!['GET','POST','DELETE'].includes(req.method ?? '')) { res.setHeader('Allow','GET, POST, DELETE, OPTIONS'); return json(405, { error: 'Method not allowed.' }); }
    try {
      const account = await authenticate(req);
      if (!account || typeof account.userId !== 'string' || !account.userId) throw new AppAuthError(401,'Sign in to your Trainkit account.');
      if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) throw new HealthError(503,'Private health storage is not configured on this deployment.');
      const scope = healthScope(account.userId), path = `health/accounts/${scope}/state-v1.json`;
      const url = new URL(req.url ?? '/api/health', 'https://trainkit.dev');
      if ([...url.searchParams.keys()].some((key) => !['view','deviceId','cursor','limit'].includes(key) || url.searchParams.getAll(key).length !== 1)) throw new HealthError(400,'Invalid health query.');
      const view = url.searchParams.get('view'), deviceId = url.searchParams.get('deviceId');
      if ((view !== null && view !== 'status') || (deviceId !== null && !uuid(deviceId))) throw new HealthError(400,'Invalid health status query.');
      if (view === 'status' && !deviceId) throw new HealthError(400,'Health status requires a device identifier.');
      const body = req.method === 'POST' ? validateHealthMutation(await readBody(req)) : null;
      // Bounded optimistic retries preserve correctness across concurrent devices/functions.
      for (let attempt = 0; attempt < 8; attempt++) {
        const loaded = await load(path); let { state } = loaded;
        if (req.method === 'GET') {
          // Persist the first generation so status/consent handshakes can compare it.
          if (!loaded.etag) { try { await save(path,state,null); } catch (error) { if (conflict(error)) continue; throw error; } }
          if (view === 'status') return json(200,healthStatus(state,deviceId ?? undefined));
          const rawLimit = url.searchParams.get('limit') ?? '500';
          if (!/^[1-9]\d{0,3}$/.test(rawLimit) || Number(rawLimit) > 1000) throw new HealthError(400,'Health page limit must be 1–1000.');
          let offset = 0; const cursor = url.searchParams.get('cursor');
          if (cursor) {
            if (cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new HealthError(400,'Invalid health cursor.');
            let data; try { data = JSON.parse(Buffer.from(cursor,'base64url').toString('utf8')); } catch { throw new HealthError(400,'Invalid health cursor.'); }
            if (!object(data) || data.scope !== scope || !uuid(data.revision) || !Number.isSafeInteger(data.offset) || data.offset < 0) throw new HealthError(400,'Invalid health cursor.');
            if (data.revision !== state.revision) throw new HealthError(409,'Health changed while downloading. Restart the snapshot download.');
            offset = data.offset;
          }
          const ids = Object.keys(state.records).sort(), limit = Number(rawLimit);
          if (offset > ids.length) throw new HealthError(400,'Invalid health cursor offset.');
          // Bound actual UTF-8 bytes too: source names may contain multibyte text.
          const records = []; let next = offset, pageBytes = 4096;
          while (next < ids.length && records.length < limit) {
            const record = state.records[ids[next]], bytes = Buffer.byteLength(JSON.stringify(record)) + 1;
            if (pageBytes + bytes > HEALTH_LIMITS.maxBodyBytes) break;
            records.push(record); pageBytes += bytes; next++;
          }
          const nextCursor = next < ids.length ? Buffer.from(JSON.stringify({ scope, revision: state.revision, offset: next })).toString('base64url') : null;
          return json(200,{ generation: state.generation, revision: state.revision, records, recordCount: ids.length, lastSyncedAt: state.lastSyncedAt, nextCursor });
        }
        let response;
        if(trackCleanupPending(state))await drainTrackCleanup(store,scope,state);
        if (req.method === 'DELETE') {
          const previous = state;
          state = newHealthState(); // Keep an empty revocation checkpoint; never delete it.
          if(previous.trackCatalog||previous.trackCleanup?.length){
            state.trackCleanup=previous.trackCleanup;
            queueTrackCleanup(state,[previous.generation+"/"]);
          }
          response = { deleted: true, generation: state.generation };
        } else {
          const result = applyHealthMutation(state,/** @type {Record<string,any>} */ (body));
          if (!result.changed) return json(200,result.response);
          if(body?.action==="sync"&&state.trackCatalog){
            const removed=[];
            for(const id of body.deletedIds){
              if(state.trackCatalog.entries[id]){
                removed.push(state.generation+"/"+state.trackCatalog.epoch+"/"+id+"/");
                delete state.trackCatalog.entries[id];
              }
            }
            if(removed.length){state.trackCatalog.revision=randomUUID();queueTrackCleanup(state,removed);}
          }
          if (result.snapshotChanged) state.revision = randomUUID();
          response = result.response;
        }
        try { await save(path,state,loaded.etag); if(trackCleanupPending(state))await drainTrackCleanup(store,scope,state); return json(200,response); }
        catch (error) {
          if (conflict(error)) {
            console.warn('health_storage_conflict', { attempt: attempt + 1, etagKind: loaded.etag ? loaded.etag.startsWith('W/') ? 'weak' : 'strong' : 'absent' });
            continue;
          }
          throw error;
        }
      }
      throw new HealthError(503,'Health sync is busy. Retry the same saved batch.');
    } catch (error) {
      // Operational diagnostics only: never log a token, account, sample, UUID,
      // request body, storage path or an upstream error message/stack.
      console.warn('health_request_rejected', {
        status: error instanceof AppAuthError || error instanceof HealthError ? error.status : 502,
        category: error instanceof Error ? error.name : 'UnknownError',
        ...(error instanceof HealthError ? { reason: error.message } : {}),
      });
      if (error instanceof AppAuthError || error instanceof HealthError) return json(error.status,{ error: error.message });
      return json(502,{ error: 'Private health sync is temporarily unavailable. Retry the same saved batch.' });
    }
  };
}
export default createHealthHandler({ put, get, list, del });
