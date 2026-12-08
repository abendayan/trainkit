import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {initialState} from "../../lib/storage";
import {emptyInsights} from "./model";
import {buildRunningPerformance} from "../../coaching/runningPerformance";
import {emptyRunningCalibration} from "../../coaching/runningCalibration";
import RunningPerformancePanel,{RaceResultForm,RunningTargetCard} from "./RunningPerformancePanel";
const today="2026-12-08",noop=()=>{};
describe("compact running profile",()=>{
 it("shows four distances without inventing predictions for an empty account",()=>{
   const calibration=emptyRunningCalibration(),state=initialState(),performance=buildRunningPerformance(state,[],today);
   const html=renderToStaticMarkup(<RunningPerformancePanel performance={performance} calibration={calibration} onAdd={noop} onEdit={noop} onRemove={noop} onSettings={noop}/>);
   for(const title of ["5K","10K","Half marathon","Marathon","Training targets","How it works","HR &amp; mileage"])expect(html).toContain(title);
   expect(html).toContain("Confirm a recent race");
 });
 it("shows suggested targets and labels equivalence separately",()=>{
   const calibration={version:1 as const,races:[{id:"r",date:today,distanceKm:5 as const,timeSec:1500,confirmed:true as const}]};
   const state={...initialState(),insights:{...emptyInsights(),runningCalibration:calibration}},performance=buildRunningPerformance(state,[],today);
   const html=renderToStaticMarkup(<RunningPerformancePanel performance={performance} calibration={calibration} onAdd={noop} onEdit={noop} onRemove={noop} onSettings={noop}/>);
   expect(html).toContain("25:00");expect(html).toContain("Recent result");expect(html).toContain("Equivalence only");expect(html).not.toContain("Mileage-adjusted estimate");
   const card=renderToStaticMarkup(<RunningTargetCard target={performance.targets.threshold}/>);
   expect(card).toContain("SUGGESTED WORK BLOCK");expect(card).toContain("/km");
   const form=renderToStaticMarkup(<RaceResultForm state={state} today={today} onSave={noop}/>);
   expect(form).toContain("race-effort");expect(form).toContain("disabled");
 });
});
