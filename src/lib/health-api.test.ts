import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHealthHandler } from '../../api/health.js';
import { HEALTH_LIMITS, healthScope } from '../../server/health-state.js';
import { AppAuthError } from '../../api/auth-session.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const record = (n = 1) => ({ id: id(n), type: 'workout', sourceName: 'Apple Watch', sourceBundle: 'com.apple.health', start: '2026-12-01T09:00:00Z', end: '2026-12-01T10:00:00Z', day: '2026-12-01', sport: 'run', durationMin: 60, distanceKm: 10 });
function fixture() {
  let version = 0;
  const entries = new Map<string,{text:string;etag:string}>();
  const store = {
    get: vi.fn(async (path: string, _options: unknown) => {
      const entry = entries.get(path); if (!entry) return null;
      const { text, etag } = entry;
      return { statusCode: 200, blob: { size: Buffer.byteLength(text), etag }, stream: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); } }) };
    }),
    put: vi.fn(async (path: string, text: string, options: {ifMatch?:string;allowOverwrite:boolean}) => {
      await Promise.resolve();
      const prior = entries.get(path);
      if ((options.ifMatch && prior?.etag !== options.ifMatch) || (!options.allowOverwrite && prior)) {
        const error = new Error(prior && !options.ifMatch ? 'already exists' : 'precondition'); error.name = 'BlobPreconditionFailedError'; throw error;
      }
      entries.set(path,{ text, etag: `etag-${++version}` }); return {};
    }),
  };
  const handler = createHealthHandler(store as unknown as Parameters<typeof createHealthHandler>[0],async (req) => {
    const token = req.headers.authorization;
    if (!['Bearer a','Bearer b'].includes(String(token))) throw new AppAuthError(token === 'Bearer unverified' ? 403 : 401,'Invalid app session');
    return { userId: token === 'Bearer a' ? 'a' : 'b', email: 'athlete@example.test' };
  });
  async function request(method = 'GET', body?: unknown, options: {token?:string;url?:string;headers?:Record<string,string>;chunks?:Buffer[]} = {}) {
    const headers = new Map<string,unknown>(); let status = 0, text = '';
    const req = { method, body, url: options.url ?? '/api/health', headers: { authorization: `Bearer ${options.token ?? 'a'}`, ...options.headers }, async *[Symbol.asyncIterator]() { yield* options.chunks ?? []; } };
    const res = { setHeader(key:string,value:unknown) { headers.set(key.toLowerCase(),value); }, writeHead(code:number,values:Record<string,unknown> = {}) { status = code; for (const [k,v] of Object.entries(values)) headers.set(k.toLowerCase(),v); }, end(value?:string) { text = value ?? ''; } };
    await handler(req as unknown as IncomingMessage,res as unknown as ServerResponse);
    return { status, headers, data: text ? JSON.parse(text) : null };
  }
  async function consent(device = 101, token = 'a') {
    const status = await request('GET',undefined,{ token, url: `/api/health?view=status&deviceId=${id(device)}` });
    expect(status.status).toBe(200);
    const body = { action: 'consent', deviceId: id(device), generation: status.data.generation, consentRevision: status.data.consentRevision, consentId: id(device+100), consent: { version: 1, grantedAt: new Date().toISOString() } };
    const result = await request('POST',body,{token}); expect(result.status).toBe(200);
    return { body, sync: (records: Record<string, unknown>[] = [record()], deletedIds: string[] = [], sequence = 1) => ({ action: 'sync', deviceId: body.deviceId, generation: body.generation, consentId: body.consentId, batchId: id(device+200+sequence), sequence, records, deletedIds }) };
  }
  return { request, consent, entries, store };
}
beforeEach(() => { vi.stubEnv('BLOB_READ_WRITE_TOKEN','fake-private-token'); });
afterEach(() => vi.unstubAllEnvs());

describe('authenticated private HealthKit sync', () => {
  it('rejects forged, missing, expired and unverified sessions before touching Blob on every action', async () => {
    const { request, store } = fixture();
    for (const method of ['GET','POST','DELETE']) for (const token of ['', 'forged','expired','unverified']) {
      const result = await request(method,{}, {token,headers: {'x-user-id':'a','x-verified-email':'athlete@example.com','x-trainkit-native':'true'}});
      expect(result.status).toBe(token === 'unverified' ? 403 : 401);
    }
    expect(store.get).not.toHaveBeenCalled(); expect(store.put).not.toHaveBeenCalled();
  });
  it('isolates reads/writes/deletes by verified account and uses private uncached storage', async () => {
    const { request, consent, entries, store } = fixture();
    const a = await consent(); await request('POST',a.sync());
    const b = await consent(102,'b'); await request('POST',b.sync([record(2)]),{token:'b'});
    expect((await request()).data.records.map((r:any) => r.id)).toEqual([id(1)]);
    expect((await request('GET',undefined,{token:'b',headers:{'x-user-id':'a'}})).data.records.map((r:any) => r.id)).toEqual([id(2)]);
    await request('DELETE'); expect((await request()).data.records).toEqual([]);
    expect((await request('GET',undefined,{token:'b'})).data.recordCount).toBe(1);
    expect([...entries.keys()].sort()).toEqual([`health/accounts/${healthScope('a')}/state-v1.json`,`health/accounts/${healthScope('b')}/state-v1.json`].sort());
    expect(store.get.mock.calls.every(([,options]) => JSON.stringify(options) === JSON.stringify({ access:'private',useCache:false,headers:{'Accept-Encoding':'identity'} }))).toBe(true);
    expect(store.put.mock.calls.every(([, ,options]) => (options as any).access === 'private' && (options as any).addRandomSuffix === false)).toBe(true);
  });
  it('uses identity reads so compression cannot replace the strong write ETag after the first batch', async () => {
    const { request, consent, store } = fixture();
    const read = store.get.getMockImplementation()!;
    store.get.mockImplementation(async (path, options) => {
      const result = await read(path, options);
      if (!result) return result;
      const bytes = JSON.parse([...store.put.mock.calls].reverse().find(([key]) => key === path)?.[1] ?? '{}');
      const identity = (options as {headers?:Record<string,string>}).headers?.['Accept-Encoding'] === 'identity';
      if (Object.keys(bytes.records ?? {}).length && !identity) {
        return { ...result, blob: { ...result.blob, etag: `W/${result.blob.etag}` } };
      }
      return result;
    });
    const { sync } = await consent();
    expect((await request('POST',sync())).status).toBe(200);
    expect((await request('POST',sync([record(2)],[],2))).status).toBe(200);
    expect((await request()).data.recordCount).toBe(2);
    expect(store.put.mock.calls.filter(([, ,options]) => options.ifMatch).every(([, ,options]) => !options.ifMatch!.startsWith('W/'))).toBe(true);
  });
  it('logs rejection metadata without an upstream error message, token, account or sample', async () => {
    const { request, store } = fixture();
    const warning = vi.spyOn(console,'warn').mockImplementation(() => {});
    try {
      store.get.mockRejectedValueOnce(new Error('private upstream body: token=secret sample=private'));
      expect((await request()).status).toBe(502);
      expect(warning).toHaveBeenCalledWith('health_request_rejected',{status:502,category:'Error'});
      const logs = JSON.stringify(warning.mock.calls);
      for (const forbidden of ['secret','private','athlete@example','Bearer','userId','sourceName']) expect(logs).not.toContain(forbidden);
    } finally { warning.mockRestore(); }
  });
  it('makes retrying a batch idempotent across object key order and rejects conflicting content or old sequence', async () => {
    const { request, consent, store } = fixture(); const { sync } = await consent(); const batch = sync();
    const first = await request('POST',batch); expect(first.data).toMatchObject({accepted:true,sequence:1,recordCount:1});
    const writes = store.put.mock.calls.length;
    const reversedRecord = Object.fromEntries(Object.entries(record()).reverse());
    expect((await request('POST',{...batch,records:[reversedRecord]})).data).toEqual(first.data);
    expect(store.put).toHaveBeenCalledTimes(writes);
    expect((await request('POST',{...batch,records:[{...record(),distanceKm:11}]})).status).toBe(422);
    expect((await request('POST',sync([record(2)],[],2))).status).toBe(200);
    expect((await request('POST',batch)).status).toBe(409);
  });
  it('keeps the first date and source label when another device supplies the same immutable sample', async () => {
    const { request, consent } = fixture(); const a = await consent(101), b = await consent(102);
    expect((await request('POST',a.sync())).status).toBe(200);
    const moved = {...record(),day:'2026-12-02',sourceName:'Renamed Apple Watch'};
    const batch = b.sync([moved]);
    expect((await request('POST',batch)).data).toMatchObject({accepted:true,recordCount:1});
    expect((await request('POST',batch)).data).toMatchObject({accepted:true,recordCount:1});
    expect((await request()).data.records).toEqual([record()]);
    for (const changed of [{...moved,distanceKm:11},{...moved,sourceBundle:'other.source'}]) {
      expect((await request('POST',b.sync([changed],[],2))).status).toBe(422);
      const status = await request('GET',undefined,{url:`/api/health?view=status&deviceId=${b.body.deviceId}`});
      expect(status.data).toMatchObject({enabled:true,nextSequence:2});
    }
    expect((await request('POST',b.sync([moved],[],2))).status).toBe(200);
  });
  it('enriches historical workout statistics while retaining unavailable measurements and exact retry contents', async () => {
    const { request, consent } = fixture(); const a = await consent();
    await request('POST',a.sync());
    const before = (await request()).data;
    const enriched = { ...record(), avgHeartRate: 145, minHeartRate: 100, maxHeartRate: 175, avgPowerWatts: 235, maxPowerWatts: 400, elevationM: 0, elevationDescentM: 20, activeEnergyKcal: 300, basalEnergyKcal: 35, stepCount: 5100, avgCadence: 170, avgSpeedKmh: 10, maxSpeedKmh: 14, runningStrideLengthM: 1.1, runningGroundContactTimeMs: 245, runningVerticalOscillationCm: 8.5 };
    const batch = a.sync([enriched],[],2);
    expect((await request('POST',batch)).status).toBe(200);
    const after = (await request()).data;
    expect(after.records).toEqual([enriched]);
    expect(after.revision).not.toBe(before.revision);
    expect((await request('POST',{ ...batch, records: [{ ...enriched, avgPowerWatts: 236 }] })).status).toBe(422);
    const refreshed = { ...record(), avgHeartRate: 150 };
    expect((await request('POST',a.sync([refreshed],[],3))).status).toBe(200);
    expect((await request()).data.records).toEqual([{ ...enriched, avgHeartRate: 150 }]);
    expect((await request('POST',a.sync([{ ...record(), durationMin: 59 }],[],4))).status).toBe(422);
    const swimming = { ...record(2), sport: 'swim', swimStrokeCount: 900, poolLengthM: 25, avgHeartRate: 130 };
    expect((await request('POST',a.sync([swimming],[],4))).status).toBe(200);
    expect((await request()).data.records).toContainEqual(swimming);
  });
  it('fills unavailable historical distance once and retains it without accepting conflicting known distances', async () => {
    const { request, consent } = fixture(); const a = await consent();
    const withoutDistance = { ...record(), distanceKm: undefined };
    expect((await request('POST',a.sync([withoutDistance]))).status).toBe(200);
    const before = (await request()).data;
    const backfill = a.sync([record()],[],2);
    expect((await request('POST',backfill)).status).toBe(200);
    const enriched = (await request()).data;
    expect(enriched.records).toEqual([record()]);
    expect(enriched.revision).not.toBe(before.revision);
    expect((await request('POST',backfill)).status).toBe(200);
    expect((await request('POST',a.sync([withoutDistance],[],3))).status).toBe(200);
    expect((await request()).data).toMatchObject({records:[record()],revision:enriched.revision,lastSyncedAt:enriched.lastSyncedAt});
    expect((await request('POST',a.sync([{...record(),distanceKm:11}],[],4))).status).toBe(422);
    expect((await request()).data.records).toEqual([record()]);
  });
  it('saves empty and duplicate sequence checkpoints without invalidating a paginated record snapshot', async () => {
    const { request, consent, store } = fixture(); const a = await consent();
    await request('POST',a.sync([record(1),record(2),record(3)]));
    const first = (await request('GET',undefined,{url:'/api/health?limit=2'})).data;
    const writes = store.put.mock.calls.length;
    for (const [records, sequence] of [[[],2],[[record(1)],3]] as const) {
      expect((await request('POST',a.sync([...records],[],sequence))).status).toBe(200);
      const next = await request('GET',undefined,{url:`/api/health?limit=2&cursor=${first.nextCursor}`});
      expect(next.status).toBe(200);
      expect(next.data).toMatchObject({revision:first.revision,lastSyncedAt:first.lastSyncedAt,records:[record(3)]});
    }
    expect(store.put).toHaveBeenCalledTimes(writes+2);
    const status = await request('GET',undefined,{url:`/api/health?view=status&deviceId=${a.body.deviceId}`});
    expect(status.data.nextSequence).toBe(4);
    expect((await request('POST',a.sync([],[id(2)],4))).status).toBe(200);
    expect((await request('GET',undefined,{url:`/api/health?cursor=${first.nextCursor}`})).status).toBe(409);
  });
  it('rejects invalid, unbounded and sport-inappropriate workout measurements before saving', async () => {
    const { request, consent, store } = fixture(); const a = await consent(); const writes = store.put.mock.calls.length;
    const invalid = [
      {avgHeartRate:19}, {avgHeartRate:251}, {avgHeartRate:'150'}, {avgHeartRate:null},
      {avgPowerWatts:0}, {avgPowerWatts:3001}, {avgPowerWatts:Infinity},
      {elevationM:-1}, {elevationM:100001}, {elevationM:NaN},
      {swimStrokeCount:900}, {poolLengthM:25},
      {maxHeartRate:'170'}, {minHeartRate:0}, {maxPowerWatts:5001},
      {stepCount:1000001}, {avgCadence:401}, {activeEnergyKcal:-1}, {basalEnergyKcal:null},
      {runningStrideLengthM:11}, {runningGroundContactTimeMs:2001}, {runningVerticalOscillationCm:101},
      {avgSpeedKmh:201}, {maxSpeedKmh:NaN}, {elevationDescentM:-1}, {sport:'bike',stepCount:5000},
      {sport:'swim',avgPowerWatts:200}, {sport:'swim',elevationM:0},
      {sport:'swim',swimStrokeCount:1.5}, {sport:'swim',swimStrokeCount:1000001},
      {sport:'swim',poolLengthM:0}, {sport:'swim',poolLengthM:1001},
    ];
    for (const metrics of invalid) expect((await request('POST',{...a.sync(),records:[{...record(),...metrics}]})).status).toBe(400);
    const recovery = { id:id(2),type:'hrv',sourceName:'Watch',sourceBundle:'com.apple.health',start:record().start,end:record().end,day:record().day,value:50 };
    for (const type of ['hrv','restingHeartRate','sleep']) for (const key of ['avgHeartRate','maxHeartRate','avgPowerWatts','elevationM','swimStrokeCount','poolLengthM','stepCount','avgCadence','activeEnergyKcal','runningStrideLengthM']) {
      expect((await request('POST',{...a.sync(),records:[{...recovery,type,...(type === 'sleep' ? {value:undefined} : {}),[key]:50}]})).status).toBe(400);
    }
    expect(store.put).toHaveBeenCalledTimes(writes);
  });
  it('returns a retryable 503 after bounded CAS contention without revoking consent or accepting the batch', async () => {
    const { request, consent, store } = fixture(); const a = await consent();
    const normalPut = store.put.getMockImplementation()!;
    store.put.mockClear();
    store.put.mockImplementation(async () => { const error = new Error('contention'); error.name = 'BlobPreconditionFailedError'; throw error; });
    const batch = a.sync();
    expect((await request('POST',batch)).status).toBe(503);
    expect(store.put).toHaveBeenCalledTimes(8);
    store.put.mockImplementation(normalPut);
    const status = await request('GET',undefined,{url:`/api/health?view=status&deviceId=${a.body.deviceId}`});
    expect(status.data).toMatchObject({enabled:true,nextSequence:1});
    expect((await request()).data.recordCount).toBe(0);
    expect((await request('POST',batch)).data).toMatchObject({accepted:true,sequence:1,recordCount:1});
  });
  it('merges concurrent devices with CAS and makes tombstones win over delayed uploads', async () => {
    const { request, consent, store } = fixture(); const a = await consent(101), b = await consent(102);
    const results = await Promise.all([request('POST',a.sync([record(1)])),request('POST',b.sync([record(2)]))]);
    expect(results.map((r) => r.status)).toEqual([200,200]); expect((await request()).data.recordCount).toBe(2);
    expect(store.put.mock.calls.some(([, ,options]) => options.ifMatch)).toBe(true);
    expect((await request('POST',a.sync([],[id(1)],2))).status).toBe(200);
    expect((await request('POST',b.sync([record(1)],[],2))).status).toBe(200);
    expect((await request()).data.records.map((r:any) => r.id)).toEqual([id(2)]);
    // Deletion before a first arrival also prevents resurrection.
    await request('POST',a.sync([],[id(3)],3)); await request('POST',b.sync([record(3)],[],3));
    expect((await request()).data.recordCount).toBe(1);
  });
  it('serializes cloud deletion with in-flight uploads and rejects queued consent, uploads and disables from the retired epoch', async () => {
    const { request, consent } = fixture(); const a = await consent();
    await Promise.all([request('POST',a.sync()),request('DELETE')]);
    const snapshot = await request(); expect(snapshot.data.records).toEqual([]); expect(snapshot.data.generation).not.toBe(a.body.generation);
    for (const body of [a.sync(),a.body,{action:'disable',deviceId:a.body.deviceId,generation:a.body.generation,consentId:a.body.consentId}]) expect((await request('POST',body)).status).toBe(409);
    const enabledAgain = await consent(); expect((await request('POST',enabledAgain.sync())).status).toBe(200);
  });
  it('durably disables device consent, rejects old queued consent and permits explicit new consent with sequence reset', async () => {
    const { request, consent } = fixture(); const a = await consent(); await request('POST',a.sync());
    const disabled = await request('POST',{ action:'disable',deviceId:a.body.deviceId,generation:a.body.generation,consentId:a.body.consentId });
    expect(disabled.data).toMatchObject({ enabled:false,consentRevision:2 });
    expect((await request('POST',a.sync([record(2)],[],2))).status).toBe(409); expect((await request('POST',a.body)).status).toBe(409);
    const next = {...a.body,consentRevision:2,consentId:id(999)};
    expect((await request('POST',next)).data).toMatchObject({enabled:true,nextSequence:1,consentRevision:3});
    expect((await request('POST',{...a.sync([record(2)]),consentId:next.consentId})).status).toBe(200);
    expect((await request('POST',{action:'disable',deviceId:a.body.deviceId,generation:a.body.generation,consentId:a.body.consentId})).status).toBe(409);
  });
  it('provides bounded account-scoped pages, rejects stale checkpoints and refreshes only complete snapshots', async () => {
    const { request, consent } = fixture(); const a = await consent(); await request('POST',a.sync([record(1),record(2),record(3)]));
    const first = await request('GET',undefined,{url:'/api/health?limit=2'}); expect(first.data.records).toHaveLength(2); expect(first.data.nextCursor).toBeTruthy();
    const next = await request('GET',undefined,{url:`/api/health?limit=2&cursor=${first.data.nextCursor}`}); expect(next.data.records.map((r:any) => r.id)).toEqual([id(3)]); expect(next.data.nextCursor).toBeNull(); expect(next.data.revision).toBe(first.data.revision);
    expect((await request('GET',undefined,{token:'b',url:`/api/health?cursor=${first.data.nextCursor}`})).status).toBe(400);
    await request('POST',a.sync([record(4)],[],2)); expect((await request('GET',undefined,{url:`/api/health?cursor=${first.data.nextCursor}`})).status).toBe(409);
    for (const suffix of ['?limit=0','?limit=1001','?limit=1&limit=2','?userId=b','?cursor=%%%']) expect((await request('GET',undefined,{url:`/api/health${suffix}`})).status).toBe(400);
  });
  it('enforces strict origins/no caching and has no wildcard CORS', async () => {
    const { request, store } = fixture();
    const preflight = await request('OPTIONS',undefined,{headers:{origin:'https://trainkit.dev'}}); expect(preflight.status).toBe(204); expect(preflight.headers.get('access-control-allow-origin')).toBe('https://trainkit.dev');
    expect(store.get).not.toHaveBeenCalled();
    for (const origin of ['https://trainkit.dev.evil.test','https://evil.test','http://127.0.0.1:43128','null']) expect((await request('GET',undefined,{headers:{origin}})).status).toBe(403);
    const native = await request('GET',undefined,{headers:{origin:'http://127.0.0.1:43127'}}); expect(native.status).toBe(200); expect(native.headers.get('cache-control')).toBe('no-store');
  });
  it('rejects malformed dates, numeric values, malicious shapes, identifiers, unsupported types and oversized batches before mutation', async () => {
    const { request, consent, store } = fixture(); const a = await consent(); const writes = store.put.mock.calls.length;
    const invalid = [null,{}, {...record(),id:'../x'}, {...record(),day:'2026-02-30'}, {...record(),start:'not-a-date'}, {...record(),end:'2026-11-30T10:00:00Z'}, {...record(),value:60}, {...record(),durationMin:NaN}, {...record(),durationMin:Infinity}, {...record(),sourceBundle:'x\nsecret'}, {...record(),sourceName:'x'.repeat(201)}, {...record(),type:'bloodGlucose'}, {...record(),userId:'b'}, {...record(),type:'hrv',value:1000}];
    for (const candidate of invalid) expect((await request('POST',{...a.sync(),records:[candidate]})).status).toBe(400);
    expect((await request('POST',{...a.sync(),records:[record(),record()]})).status).toBe(400);
    expect((await request('POST',{...a.sync(),deletedIds:['../../b']})).status).toBe(400);
    expect((await request('POST',{...a.sync(),records:Array.from({length:501},(_,i) => record(i))})).status).toBe(413);
    expect((await request('POST',{...a.sync(),deletedIds:Array.from({length:501},(_,i) => id(i))})).status).toBe(413);
    expect((await request('POST','x'.repeat(HEALTH_LIMITS.maxBodyBytes+1))).status).toBe(413);
    expect((await request('POST',undefined,{chunks:[Buffer.alloc(HEALTH_LIMITS.maxBodyBytes),Buffer.alloc(1)]})).status).toBe(413);
    expect(store.put).toHaveBeenCalledTimes(writes);
  });
  it('rejects stale or absent explicit cloud consent and never accepts identity in the body', async () => {
    const { request, store } = fixture();
    expect((await request('POST',{})).status).toBe(400); expect(store.get).not.toHaveBeenCalled();
    const status = (await request('GET',undefined,{url:`/api/health?view=status&deviceId=${id(101)}`})).data;
    for (const consent of [{ version:1,grantedAt:'2020-01-01T00:00:00Z' },{version:2,grantedAt:new Date().toISOString() }]) expect((await request('POST',{action:'consent',deviceId:id(101),consentId:id(201),generation:status.generation,consentRevision:0,consent})).status).toBe(400);
    expect((await request('POST',{action:'sync',deviceId:id(101),consentId:id(201),generation:status.generation,batchId:id(301),sequence:1,records:[],deletedIds:[]})).status).toBe(409);
  });
});
