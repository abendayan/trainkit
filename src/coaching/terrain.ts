import type { Sport } from "../types";
import type { TrackPoint,WorkoutTrack } from "./tracks";
import { analyzeTrackQuality,gpsDistanceM,TRACK_QUALITY_POLICY } from "./trackQuality";
import type { TrackQualityReport } from "./trackQuality";
import { distanceSpans } from "./segmentation";
import type { DistanceSpan } from "./segmentation";

/** Descriptive engineering settings, not effort or injury thresholds.
 * Approximate slope over sustained distances rather than noisy individual GPS
 * or altitude readings. No grade-adjusted pace or metabolic prediction. */
export const TERRAIN_POLICY=Object.freeze({version:1,windowM:100,minTailM:50,flatGradePct:2,maxVerticalAccuracyM:25,maxAltitudeGapSec:30,maxVerticalSpeedMps:8,maxWindowGradePct:100});
export type TerrainDirection="uphill"|"level"|"downhill";
export type TerrainDistanceSource="recorded-distance"|"gps-horizontal";
export interface TerrainWindow {
  startMs:number;endMs:number;segment:number;distanceM:number;
  elevationStartM:number;elevationEndM:number;gradePct:number;
  direction:TerrainDirection;
}
interface Edge {
  startMs:number;endMs:number;segment:number;distanceM:number;
  elevationStartM:number;elevationEndM:number;
}
export interface TerrainReport {
  version:number;source?:TerrainDistanceSource;altitudeSamples:number;
  windows:TerrainWindow[];coveredDistanceM:number;coveredSeconds:number;
  withheldWindows:number;
}
const P=TERRAIN_POLICY;

function altitudeEdges(track:WorkoutTrack,sport:Sport,quality:TrackQualityReport,spans:DistanceSpan[],mode:TerrainDistanceSource):Edge[]{
  const all=track.points.map((p,i)=>({p,i})).filter(({p})=>p.altitudeM!==undefined);
  const rejectedGps=new Set(quality.flags.filter(f=>f.metric==="gps"&&f.level!=="gap").map(f=>f.pointIndex));
  const edges:Edge[]=[];
  let spanIndex=0;
  const measuredDistance=(start:number,end:number,segment:number)=>{
    while(spanIndex<spans.length&&spans[spanIndex].endMs<=start)spanIndex++;
    let covered=0,distance=0;
    for(let i=spanIndex;i<spans.length&&spans[i].startMs<end;i++){
      const s=spans[i];
      if(s.segment!==segment)continue;
      const dt=Math.min(end,s.endMs)-Math.max(start,s.startMs);
      if(dt>0){covered+=dt;distance+=s.distanceM*dt/(s.endMs-s.startMs);}
    }
    // Do not approximate distance through unrecorded parts of an altitude edge.
    return covered>=end-start-1?distance:undefined;
  };
  const goodAltitude=(p:TrackPoint)=>p.verticalAccuracyM===undefined||p.verticalAccuracyM<=P.maxVerticalAccuracyM;
  for(let i=1;i<all.length;i++){
    const a=all[i-1],b=all[i],start=a.p.timeMs,end=b.p.timeMs,dt=(end-start)/1000;
    if(a.p.segment!==b.p.segment||dt<=0||dt>P.maxAltitudeGapSec||!goodAltitude(a.p)||!goodAltitude(b.p))continue;
    const da=b.p.altitudeM!-a.p.altitudeM!;
    if(Math.abs(da)/dt>P.maxVerticalSpeedMps)continue;
    let distance:number|undefined;
    if(mode==="recorded-distance")distance=measuredDistance(start,end,a.p.segment);
    else{
      if(rejectedGps.has(a.i)||rejectedGps.has(b.i)||
         (a.p.horizontalAccuracyM??0)>TRACK_QUALITY_POLICY.gpsAccuracyM||
         (b.p.horizontalAccuracyM??0)>TRACK_QUALITY_POLICY.gpsAccuracyM)continue;
      distance=gpsDistanceM(a.p,b.p);
    }
    if(distance===undefined||distance<.05||distance/dt>TRACK_QUALITY_POLICY.gpsSpeedMps[sport])continue;
    edges.push({startMs:start,endMs:end,segment:a.p.segment,distanceM:distance,elevationStartM:a.p.altitudeM!,elevationEndM:b.p.altitudeM!});
  }
  return edges;
}
function windowsFromEdges(edges:Edge[]):{windows:TerrainWindow[];withheldWindows:number}{
  const windows:TerrainWindow[]=[];
  let withheldWindows=0,acc:Edge|undefined,previous:Edge|undefined;
  const flush=()=>{
    if(!acc)return;
    if(acc.distanceM>=P.minTailM-1e-6){
      const gradePct=100*(acc.elevationEndM-acc.elevationStartM)/acc.distanceM;
      if(Math.abs(gradePct)<=P.maxWindowGradePct){
        windows.push({...acc,gradePct,direction:gradePct>=P.flatGradePct?"uphill":gradePct<=-P.flatGradePct?"downhill":"level"});
      }else withheldWindows++;
    }
    acc=undefined;
  };
  for(const edge of edges){
    if(previous&&(previous.endMs!==edge.startMs||previous.segment!==edge.segment))flush();
    previous=edge;
    let consumed=0;
    while(consumed<edge.distanceM-1e-8){
      const part=Math.min(edge.distanceM-consumed,P.windowM-(acc?.distanceM??0));
      const a=consumed/edge.distanceM,b=(consumed+part)/edge.distanceM;
      const startMs=edge.startMs+(edge.endMs-edge.startMs)*a,endMs=edge.startMs+(edge.endMs-edge.startMs)*b;
      const elevationStartM=edge.elevationStartM+(edge.elevationEndM-edge.elevationStartM)*a;
      const elevationEndM=edge.elevationStartM+(edge.elevationEndM-edge.elevationStartM)*b;
      if(!acc)acc={startMs,endMs,segment:edge.segment,distanceM:part,elevationStartM,elevationEndM};
      else{acc.distanceM+=part;acc.endMs=endMs;acc.elevationEndM=elevationEndM;}
      consumed+=part;
      if(acc.distanceM>=P.windowM-1e-6)flush();
    }
  }
  flush();
  return {windows,withheldWindows};
}
export function terrainAnalysis(track:WorkoutTrack,sport:Sport,quality=analyzeTrackQuality(track,sport)):TerrainReport{
  const spans=distanceSpans(track,sport,quality);
  const candidates=(["recorded-distance","gps-horizontal"] as const).map(source=>{
    const {windows,withheldWindows}=windowsFromEdges(altitudeEdges(track,sport,quality,spans,source));
    return {source,windows,withheldWindows,coveredDistanceM:windows.reduce((s,w)=>s+w.distanceM,0),coveredSeconds:windows.reduce((s,w)=>s+(w.endMs-w.startMs)/1000,0)};
  });
  // Keep a single distance basis for the entire report. Prefer device-recorded
  // distance when its usable time is comparable; otherwise use GPS alone.
  const selected=candidates[0].windows.length&&candidates[0].coveredSeconds>=.8*candidates[1].coveredSeconds?candidates[0]:candidates[1];
  const altitudeSamples=track.points.filter(p=>p.altitudeM!==undefined).length;
  if(!selected.windows.length)return {version:P.version,altitudeSamples,windows:[],coveredDistanceM:0,coveredSeconds:0,withheldWindows:Math.max(...candidates.map(c=>c.withheldWindows))};
  return {version:P.version,altitudeSamples,...selected};
}
export interface TerrainRun {
  direction:TerrainDirection;startMs:number;endMs:number;distanceM:number;
  meanGradePct:number;windowCount:number;
}
export function terrainRuns(windows:TerrainWindow[]):TerrainRun[]{
  const result:TerrainRun[]=[];
  for(let i=0;i<windows.length;i++){
    const w=windows[i],prev=result.at(-1);
    if(prev&&prev.direction===w.direction&&Math.abs(prev.endMs-w.startMs)<1&&
       // Compare actual previous window, not only wall-clock continuity.
       i>0){
      const index=result.length-1;
      if(windows[i-1].segment===w.segment){
        const total=prev.distanceM+w.distanceM;
        result[index]={...prev,endMs:w.endMs,distanceM:total,meanGradePct:(prev.meanGradePct*prev.distanceM+w.gradePct*w.distanceM)/total,windowCount:prev.windowCount+1};
        continue;
      }
    }
    result.push({direction:w.direction,startMs:w.startMs,endMs:w.endMs,distanceM:w.distanceM,meanGradePct:w.gradePct,windowCount:1});
  }
  return result;
}
export function summarizeTerrain(report:TerrainReport,range?:{startMs:number;endMs:number}){
  // A boundary-straddling window cannot be attributed entirely to a workout
  // block. Only complete contained windows are counted.
  const windows=range?report.windows.filter(w=>w.startMs>=range.startMs&&w.endMs<=range.endMs):report.windows;
  const byDirection=(["uphill","level","downhill"] as const).map(direction=>{
    const selected=windows.filter(w=>w.direction===direction);
    const distanceM=selected.reduce((s,w)=>s+w.distanceM,0),seconds=selected.reduce((s,w)=>s+(w.endMs-w.startMs)/1000,0);
    return {direction,distanceM,seconds,...(distanceM?{meanGradePct:selected.reduce((s,w)=>s+w.gradePct*w.distanceM,0)/distanceM}:{})};
  });
  const runs=terrainRuns(windows);
  const uphill=windows.filter(w=>w.direction==="uphill").sort((a,b)=>b.gradePct-a.gradePct);
  const downhill=windows.filter(w=>w.direction==="downhill").sort((a,b)=>a.gradePct-b.gradePct);
  return {windows:windows.length,coveredDistanceM:byDirection.reduce((s,d)=>s+d.distanceM,0),coveredSeconds:byDirection.reduce((s,d)=>s+d.seconds,0),
    byDirection,netElevationChangeM:windows.reduce((s,w)=>s+w.elevationEndM-w.elevationStartM,0),
    steepestUphill:uphill[0],steepestDownhill:downhill[0],
    longestUphill:runs.filter(r=>r.direction==="uphill").sort((a,b)=>b.distanceM-a.distanceM)[0],
    longestDownhill:runs.filter(r=>r.direction==="downhill").sort((a,b)=>b.distanceM-a.distanceM)[0]};
}
