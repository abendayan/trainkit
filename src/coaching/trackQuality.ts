import type { Sport } from "../types";
import type { TrackPoint, WorkoutTrack } from "./tracks";
import { validWorkoutTrack } from "./tracks";

/** Engineering heuristics, not diagnostic or validated physiological thresholds.
 * A flagged reading remains in the raw track. Analysis must explicitly choose
 * how to handle invalid/suspect readings and disclose that choice. */
export const TRACK_QUALITY_POLICY = Object.freeze({
  version: 1, heartRateMin: 20, heartRateMax: 250, abruptHrBpm: 30,
  abruptHrSeconds: 5, isolatedHrBpm: 25, returnHrBpm: 8, spikeNeighborSeconds: 10,
  gpsSpeedMps: { run: 12, bike: 40, swim: 5 },
  gpsAccuracyM: 50, gpsMaxComparisonSeconds: 60,
  distanceResetM: 5, gapMinSeconds: 30, gapMedianMultiplier: 4,
});
export type QualityMetric = "heartRate" | "gps" | "distance" | "power" | "speed";
export type QualityCode = "outside-hr-bounds" | "hr-spike" | "hr-abrupt-change" |
  "hr-clock-conflict" | "gps-poor-accuracy" | "gps-speed" | "gps-clock-conflict" |
  "distance-reset" | "distance-overlap" | "sampling-gap";
export interface QualityFlag {
  metric: QualityMetric;
  code: QualityCode;
  level: "invalid" | "suspect" | "gap";
  pointIndex: number;
  timeMs: number;
  relatedIndex?: number;
  observed?: number;
  threshold?: number;
}
export interface SeriesQuality {
  samples: number;
  distinctTimes: number;
  firstMs?: number;
  lastMs?: number;
  medianSpacingSec?: number;
  largestGapSec?: number;
  gapThresholdSec?: number;
  invalidSamples: number;
  suspectSamples: number;
  gapCount: number;
}
export interface TrackQualityReport {
  policyVersion: number;
  flags: QualityFlag[];
  metrics: Record<QualityMetric, SeriesQuality>;
}
type Indexed = { point: TrackPoint; index: number };
const P = TRACK_QUALITY_POLICY;
const has = (point: TrackPoint, metric: QualityMetric): boolean => {
  switch (metric) {
    case "heartRate": return point.heartRate !== undefined;
    case "gps": return point.latitude !== undefined && point.longitude !== undefined;
    case "distance": return point.distanceM !== undefined || point.distanceDeltaM !== undefined;
    case "power": return point.watts !== undefined;
    case "speed": return point.speedMps !== undefined || point.gpsSpeedMps !== undefined;
  }
};
const median = (values: number[]) => {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a,b) => a-b);
  const i = Math.floor(sorted.length/2);
  return sorted.length % 2 ? sorted[i] : (sorted[i-1] + sorted[i]) / 2;
};
const sameSegment = (a: Indexed,b: Indexed) => a.point.segment === b.point.segment;
const seconds = (a: Indexed,b: Indexed) => (b.point.timeMs - a.point.timeMs) / 1000;
const validHr = (p: TrackPoint) => p.heartRate !== undefined && p.heartRate >= P.heartRateMin && p.heartRate <= P.heartRateMax;
const radians = (n: number) => n * Math.PI / 180;
export function gpsDistanceM(a: Pick<TrackPoint,"latitude"|"longitude">,b: Pick<TrackPoint,"latitude"|"longitude">): number | undefined {
  if (a.latitude === undefined || a.longitude === undefined || b.latitude === undefined || b.longitude === undefined) return;
  const dLat = radians(b.latitude-a.latitude), dLon = radians(b.longitude-a.longitude);
  const h = Math.sin(dLat/2)**2 + Math.cos(radians(a.latitude))*Math.cos(radians(b.latitude))*Math.sin(dLon/2)**2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}

/** Analyze each independently sampled stream, rather than treating sparse
 * HealthKit points for a different quantity as a missing HR/GPS reading. */
export function analyzeTrackQuality(track: WorkoutTrack, sport: Sport): TrackQualityReport {
  if (!validWorkoutTrack(track)) throw new Error("Cannot analyze a malformed workout track.");
  const flags: QualityFlag[] = [];
  const metrics = {} as Record<QualityMetric, SeriesQuality>;
  const indexed = track.points.map((point,index)=>({point,index}));
  for (const metric of ["heartRate","gps","distance","power","speed"] as const) {
    const samples = indexed.filter(({point})=>has(point,metric));
    const invalid = new Set<number>(), suspect = new Set<number>(), isolatedSpikes = new Set<number>();
    let gaps = 0, largestGap: number | undefined;
    const flag = (s: Indexed, code: QualityCode, level: QualityFlag["level"], observed?: number, threshold?: number, previous?: Indexed) => {
      flags.push({metric,code,level,pointIndex:s.index,timeMs:s.point.timeMs,
        ...(observed === undefined ? {} : {observed}), ...(threshold === undefined ? {} : {threshold}),
        ...(previous ? {relatedIndex:previous.index} : {})});
      if (level === "invalid") invalid.add(s.index);
      else if (level === "suspect") suspect.add(s.index);
      else gaps++;
    };
    const spacing: number[] = [];
    for (let i=1;i<samples.length;i++) {
      const a=samples[i-1], b=samples[i];
      if (sameSegment(a,b) && seconds(a,b)>0) spacing.push(seconds(a,b));
    }
    const medianSpacing = median(spacing);
    const gapThreshold = Math.max(P.gapMinSeconds,(medianSpacing ?? 0)*P.gapMedianMultiplier);
    for (let i=0;i<samples.length;i++) {
      const s=samples[i], prev=samples[i-1], next=samples[i+1], p=s.point;
      if (prev && sameSegment(prev,s)) {
        const gap = Math.max(0,(p.timeMs-(prev.point.sampleEndMs ?? prev.point.timeMs))/1000);
        largestGap = Math.max(largestGap ?? 0,gap);
        if (gap>gapThreshold) flag(s,"sampling-gap","gap",gap,gapThreshold,prev);
      }
      if (metric==="heartRate") {
        if (!validHr(p)) {
          flag(s,"outside-hr-bounds","invalid",p.heartRate,p.heartRate!<P.heartRateMin?P.heartRateMin:P.heartRateMax);
          continue;
        }
        const isolated = prev && next && sameSegment(prev,s) && sameSegment(s,next) &&
          validHr(prev.point) && validHr(next.point) &&
          seconds(prev,s)>0 && seconds(s,next)>0 &&
          seconds(prev,s)<=P.spikeNeighborSeconds && seconds(s,next)<=P.spikeNeighborSeconds &&
          Math.abs(prev.point.heartRate!-next.point.heartRate!)<=P.returnHrBpm &&
          Math.min(Math.abs(p.heartRate!-prev.point.heartRate!),Math.abs(p.heartRate!-next.point.heartRate!))>=P.isolatedHrBpm;
        if (isolated) {
          isolatedSpikes.add(s.index);
          flag(s,"hr-spike","suspect",Math.abs(p.heartRate!-(prev.point.heartRate!+next.point.heartRate!)/2),P.isolatedHrBpm,prev);
        } else if (prev && sameSegment(prev,s) && validHr(prev.point) && !isolatedSpikes.has(prev.index)) {
          const dt=seconds(prev,s), change=Math.abs(p.heartRate!-prev.point.heartRate!);
          if (dt===0 && change>10) flag(s,"hr-clock-conflict","suspect",change,10,prev);
          else if (dt>0 && dt<=P.abruptHrSeconds && change>=P.abruptHrBpm) flag(s,"hr-abrupt-change","suspect",change,P.abruptHrBpm,prev);
        }
      } else if (metric==="gps") {
        if (p.horizontalAccuracyM !== undefined && p.horizontalAccuracyM>P.gpsAccuracyM) flag(s,"gps-poor-accuracy","suspect",p.horizontalAccuracyM,P.gpsAccuracyM);
        if (prev && sameSegment(prev,s)) {
          const distance=gpsDistanceM(prev.point,p)!;
          const dt=seconds(prev,s);
          // Conservative lower bound if accuracy was reported. No fabricated
          // accuracy for FIT/TCX; those use recorded coordinates alone.
          const error=(prev.point.horizontalAccuracyM ?? 0)+(p.horizontalAccuracyM ?? 0);
          const displacement=Math.max(0,distance-error);
          if (dt===0 && displacement>20) flag(s,"gps-clock-conflict","suspect",displacement,20,prev);
          else if (dt>0 && dt<=P.gpsMaxComparisonSeconds && displacement/dt>P.gpsSpeedMps[sport]) flag(s,"gps-speed","suspect",displacement/dt,P.gpsSpeedMps[sport],prev);
        }
      } else if (metric==="distance" && prev && sameSegment(prev,s)) {
        if (p.distanceM!==undefined && prev.point.distanceM!==undefined && prev.point.distanceM-p.distanceM>P.distanceResetM)
          flag(s,"distance-reset","suspect",prev.point.distanceM-p.distanceM,P.distanceResetM,prev);
        if (p.distanceDeltaM!==undefined && prev.point.distanceDeltaM!==undefined && prev.point.sampleEndMs!==undefined &&
            prev.point.sampleEndMs-p.timeMs>100)
          flag(s,"distance-overlap","suspect",(prev.point.sampleEndMs-p.timeMs)/1000,.1,prev);
      }
    }
    metrics[metric]={
      samples:samples.length,distinctTimes:new Set(samples.map(s=>s.point.timeMs)).size,
      ...(samples.length ? {firstMs:samples[0].point.timeMs,lastMs:samples.at(-1)!.point.sampleEndMs ?? samples.at(-1)!.point.timeMs} : {}),
      ...(medianSpacing === undefined ? {} : {medianSpacingSec:medianSpacing}),
      ...(largestGap === undefined ? {} : {largestGapSec:largestGap}),
      ...(samples.length>1 ? {gapThresholdSec:gapThreshold} : {}),
      invalidSamples:invalid.size,suspectSamples:suspect.size,gapCount:gaps,
    };
  }
  flags.sort((a,b)=>a.timeMs-b.timeMs||a.metric.localeCompare(b.metric)||a.code.localeCompare(b.code)||a.pointIndex-b.pointIndex);
  return {policyVersion:P.version,flags,metrics};
}
