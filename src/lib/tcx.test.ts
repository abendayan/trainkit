import { describe, it, expect } from "vitest";
import { parseTcx } from "./tcx";
import { applyTrackImport, trackCoverage, validWorkoutTrack } from "../coaching/tracks";
import { initialState, parseBackup } from "./storage";

const file = '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:x="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Activities><Activity Sport="Running"><Id>2026-12-06T06:00:00Z</Id><Lap StartTime="2026-12-06T06:00:00Z"><TotalTimeSeconds>60</TotalTimeSeconds><DistanceMeters>150</DistanceMeters><Calories>12</Calories><AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>155</Value></MaximumHeartRateBpm><Track><Trackpoint><Time>2026-12-06T06:00:01Z</Time><Position><LatitudeDegrees>32</LatitudeDegrees><LongitudeDegrees>34</LongitudeDegrees></Position><AltitudeMeters>18</AltitudeMeters><DistanceMeters>3</DistanceMeters><HeartRateBpm><Value>135</Value></HeartRateBpm><Extensions><x:TPX><x:Watts>200</x:Watts><x:Speed>2.5</x:Speed><x:RunCadence>85</x:RunCadence></x:TPX></Extensions></Trackpoint></Track><Track><Trackpoint><Time>2026-12-06T06:01:15Z</Time><DistanceMeters>150</DistanceMeters><HeartRateBpm><Value>155</Value></HeartRateBpm></Trackpoint></Track></Lap><Creator><Name>Watch</Name></Creator></Activity></Activities></TrainingCenterDatabase>';
describe("TCX recorded activity ingestion", () => {
  it("preserves raw tracks, gaps, lap totals and extension data", async () => {
    const w = await parseTcx(file);
    expect(w).toMatchObject({sport:"run",durationMin:1,distanceKm:.15,avgHeartRate:140,maxHeartRate:155,source:"file",sourceName:"TCX · Watch"});
    expect(w.track?.points).toHaveLength(2);
    expect(w.track?.points[0]).toMatchObject({segment:0,heartRate:135,latitude:32,longitude:34,altitudeM:18,distanceM:3,watts:200,speedMps:2.5,runCadence:85});
    expect(w.track?.points[1]).toMatchObject({segment:1,heartRate:155,distanceM:150});
    expect(w.track?.points[1].speedMps).toBeUndefined();
    expect(trackCoverage(w.track!)).toMatchObject({points:2,heartRate:2,gps:1,power:1,cadence:1});
    expect((await parseTcx(file)).id).toBe(w.id);
  });
  it("attaches only to a reviewed match and preserves original identity and notes", async () => {
    const w = await parseTcx(file);
    const state = initialState();
    state.workouts = [{...w, id:"healthkit-test", source:"apple-health", sourceName:"Watch", notes:"Rain", rpe:4, avgHeartRate:undefined, track:undefined}];
    const merged = applyTrackImport(state, w, "healthkit-test");
    expect(merged.workouts).toHaveLength(1);
    expect(merged.workouts[0]).toMatchObject({id:"healthkit-test",source:"apple-health",notes:"Rain",rpe:4,avgHeartRate:140,track:w.track});
    expect(parseBackup(JSON.stringify(merged)).workouts[0].track).toEqual(w.track);
    expect(() => applyTrackImport(state, w, "missing")).toThrow();
    const inserted = applyTrackImport(initialState(), w);
    expect(() => applyTrackImport(inserted, w)).toThrow(/already/);
    expect(validWorkoutTrack({...w.track, points:[{timeMs: w.track!.startMs, segment:0, latitude:32}]})).toBe(false);
  });
  it("rejects malformed or ambiguous activity data rather than inventing it", async () => {
    await expect(parseTcx(file.replace('Sport="Running"', 'Sport="Other"'))).rejects.toThrow();
    await expect(parseTcx(file.replace("06:01:15Z", "05:59:59Z"))).rejects.toThrow();
    await expect(parseTcx(file.replace("<TotalTimeSeconds>60</TotalTimeSeconds>", ""))).rejects.toThrow();
    await expect(parseTcx("<!DOCTYPE TrainingCenterDatabase>" + file)).rejects.toThrow();
  });
});
