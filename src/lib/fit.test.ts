import { describe, expect, it } from "vitest";
import { fitCrc, parseFit } from "./fit";
import { applyTrackImport } from "../coaching/tracks";
import { initialState, parseBackup } from "./storage";

const timestamp = Math.floor((Date.parse("2026-12-06T06:00:00Z") - 631065600000) / 1000);
const u16 = (n: number, le = true) => le ? [n & 255, (n >>> 8) & 255] : [(n >>> 8) & 255, n & 255];
const u32 = (n: number, le = true) => {
  const b = [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  return le ? b : b.reverse();
};
type F = [number, number, number];
const def = (local: number, global: number, fields: F[], le = true, developer = false) =>
  [0x40 | local | (developer ? 0x20 : 0), 0, le ? 0 : 1, ...u16(global, le), fields.length, ...fields.flat(), ...(developer ? [1, 0, 3, 0] : [])];
const file = (data: number[], headerSize = 14) => {
  const header = [headerSize, 0x20, ...u16(2100), ...u32(data.length), 46, 70, 73, 84];
  if (headerSize === 14) header.push(...u16(fitCrc(Uint8Array.from(header))));
  const result = [...header, ...data];
  return Uint8Array.from([...result, ...u16(fitCrc(Uint8Array.from(result)))]);
};
function fixture(sport = 1, extraSession = false, includeOffset = false) {
  const recFields: F[] = [[253,4,134],[0,4,133],[1,4,133],[3,1,2],[4,1,2],[5,4,134],[7,2,132],[73,4,134],[78,4,134]];
  const sessionFields: F[] = [[253,4,134],[2,4,134],[5,1,0],[7,4,134],[8,4,134],[9,4,134],[16,1,2],[17,1,2],[20,2,132],[22,2,132]];
  const point = (hr: number, distance: number, speed: number) => [
    ...u32(Math.round(32 * 2147483648 / 180)), ...u32(Math.round(-34 * 2147483648 / 180)),
    hr, 85, ...u32(distance), ...u16(210), ...u32(speed), ...u32(2600), 99, 99, 99,
  ];
  const summary = [2, ...u32(timestamp+75, false), ...u32(timestamp,false), sport, ...u32(75000,false), ...u32(60000,false), ...u32(15000,false), 140,155,...u16(210,false),...u16(20,false)];
  return [
    ...def(3,0,[[0,1,0]]),3,4,
    ...def(0,20,recFields,true,true),0,...u32(timestamp+1),...point(135,300,2500),
    ...def(1,21,[[253,4,134],[0,1,0],[1,1,0]]),1,...u32(timestamp+2),0,1,
    1,...u32(timestamp+16),0,0,
    0x80 | ((timestamp+17)&31),...point(155,15000,4294967295),
    ...def(2,18,sessionFields,false),...summary,...(extraSession ? summary : []),
    ...def(4,19,[[2,4,134],[8,4,134],[9,4,134]]),4,...u32(timestamp),...u32(60000),...u32(15000),
    ...(includeOffset ? [...def(5,34,[[253,4,134],[1,2,132],[5,4,134]]),5,...u32(timestamp+75),...u16(1),...u32(timestamp+75+7200)] : []),
  ];
}
describe("FIT activity ingestion", () => {
  it("checks standard CRC-16 against its known test vector", () => {
    expect(fitCrc(new TextEncoder().encode("123456789"))).toBe(0xbb3d);
  });
  it("preserves raw samples, signed coordinates, enhanced values, timer segments and big-endian summaries", async () => {
    const w = await parseFit(file(fixture()));
    expect(w).toMatchObject({sport:"run",durationMin:1,distanceKm:.15,avgHeartRate:140,maxHeartRate:155,avgPowerWatts:210,elevationM:20,source:"file"});
    expect(w.track!.points[0]).toMatchObject({segment:0,heartRate:135,watts:210,cadence:85,distanceM:3,speedMps:2.5,altitudeM:20});
    expect(w.track!.points[0].latitude).toBeCloseTo(32,5);
    expect(w.track!.points[0].longitude).toBeCloseTo(-34,5);
    expect(w.track!.points[1]).toMatchObject({segment:1,heartRate:155,distanceM:150,timeMs:(timestamp+17)*1000+631065600000});
    expect(w.track!.points[1].speedMps).toBeUndefined();
    expect(w.track!.laps[0]).toMatchObject({durationSec:60,distanceM:150});
    expect(w.avgCadence).toBeUndefined();
    expect((await parseFit(file(fixture(),12))).id).toBe(w.id);
    expect((await parseFit(file(fixture(1,false,true)))).track!.startMs).toBe(w.track!.startMs);
    const state = applyTrackImport(initialState(),w);
    expect(parseBackup(JSON.stringify(state)).workouts[0].track).toEqual(w.track);
  });
  it("rejects bad checksums, truncated files, non-activity types and multiple sessions", async () => {
    const corrupt = file(fixture()); corrupt[20] ^= 1;
    await expect(parseFit(corrupt)).rejects.toThrow(/checksum/);
    await expect(parseFit(file(fixture()).subarray(0,-1))).rejects.toThrow(/length/);
    await expect(parseFit(file(fixture(4)))).rejects.toThrow(/supported/);
    await expect(parseFit(file(fixture(1,true)))).rejects.toThrow(/Multisport/);
    await expect(parseFit(file([...def(0,0,[[0,1,0]]),0,6]))).rejects.toThrow(/not a recorded activity/);
  });
});
