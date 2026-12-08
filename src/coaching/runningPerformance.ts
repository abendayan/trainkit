import type {AppState,ScheduledSession,Workout} from "../types";
import {duplicateCandidates,effectivePrescription} from "../features/insights/model";
import {civilDay,dateString} from "../lib/planner";
import {KM_PER_MILE} from "../lib/distanceUnits";
import {distanceNeedsReview} from "../lib/explDistance";
import {validateWorkoutFeedback} from "./feedback";
import {emptyRunningCalibration,RACE_DISTANCES,validRunningDate} from "./runningCalibration";
import type {RaceResult,RaceDistance,RunningAnchors} from "./runningCalibration";
import type {WorkoutPurpose} from "./prescriptions";

/** Transparent coaching heuristics around published equations; age windows,
 * coverage checks and rounding are product policies, not validation cutoffs. */
export const RUNNING_POLICY=Object.freeze({version:1,raceDays:120,comparableRaceDays:42,hrDays:180,mileageDays:42,easyDays:28,minEasyDays:3,maxDailyRecords:100,
  riegelExponent:1.07,marathonMileageMinMi:10,marathonMileageMaxMi:100});
const DAY=86400000,P=RUNNING_POLICY;
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0;
const inWindow=(date:string,today:string,days:number)=>validRunningDate(date)&&date<=today&&civilDay(date)!>=civilDay(today)!-(days-1)*DAY;
const feedback=(w:Workout)=>validateWorkoutFeedback(w.feedback)?w.feedback:undefined;
const quantile=(xs:number[],p:number)=>{
  const s=[...xs].sort((a,b)=>a-b),n=(s.length-1)*p,i=Math.floor(n);
  return s[i]+(s[Math.min(i+1,s.length-1)]-s[i])*(n-i);
};
const median=(xs:number[])=>quantile(xs,.5);
export type PaceRange={fast:number;slow:number}; // sec/km, unrounded
export type RunningKind="recovery"|"easy"|"aerobic"|"long"|"threshold"|"marathon-pace"|"vo2max"|"strides";
export interface RunTarget{
  kind:RunningKind;label:string;pace?:PaceRange;hr?:{min?:number;max:number;approximate:boolean};
  cue:string;basis:string;qualityOnly?:boolean;
}
export interface RaceEstimate{
  distanceKm:RaceDistance;seconds:number;kind:"recorded"|"riegel"|"mileage-model"|"equivalent-only";source:RaceResult;note?:string;
}
export interface RunningPerformance{
  version:1;asOf:string;races:RaceResult[];reference?:RaceResult;vdot?:number;
  easy?:{days:number;pace:PaceRange;meanHr?:{min:number;max:number;days:number}};
  mileage?:{kmPerWeek:number;basis:"recorded"|"athlete";date:string};longestKm?:number;
  hr?:RunningAnchors;estimates:RaceEstimate[];targets:Record<RunningKind,RunTarget>;
}
export function riegelSeconds(timeSec:number,fromKm:number,toKm:number){
  return positive(timeSec)&&positive(fromKm)&&positive(toKm)?timeSec*Math.pow(toKm/fromKm,P.riegelExponent):undefined;
}
/** Daniels–Gilbert oxygen-cost and duration equations. VDOT here is a
 * performance-equivalent index, not measured VO2max. Speed is metres/minute. */
export function performanceVdot(distanceKm:number,timeSec:number):number|undefined{
  if(!positive(distanceKm)||!positive(timeSec))return;
  const t=timeSec/60,v=distanceKm*1000/t;
  const oxygen=-4.6+.182258*v+.000104*v*v;
  const fraction=.8+.1894393*Math.exp(-.012778*t)+.2989558*Math.exp(-.1932605*t);
  const score=oxygen/fraction;
  return Number.isFinite(score)&&score>=15&&score<=95?score:undefined;
}
function oxygenPace(vdot:number,fraction:number){
  const demand=vdot*fraction;
  const speed=(-.182258+Math.sqrt(.182258*.182258+4*.000104*(demand+4.6)))/(2*.000104);
  return 60000/speed;
}
function oxygenRange(vdot:number,lo:number,hi:number):PaceRange{
  return {fast:oxygenPace(vdot,hi),slow:oxygenPace(vdot,lo)};
}
function point(pace:number):PaceRange{return {fast:pace,slow:pace};}
function thresholdRange(race:RaceResult):PaceRange{
  // Pace of a modeled 50–70 minute race around the customary one-hour
  // threshold reference. This is not a lactate measurement.
  const paceAt=(minutes:number)=>{
    const t=minutes*60,km=race.distanceKm*Math.pow(t/race.timeSec,1/P.riegelExponent);
    return t/km;
  };
  return {fast:paceAt(50),slow:paceAt(70)};
}
/** Vickers & Vertosick (2016), supplement, Model 1. Mileage in miles/week,
 * Riegel marathon velocity in m/s, returned time in seconds. Input bounds
 * are conservative app policy, not a claim of the study's validation limits. */
export function marathonSeconds(race:RaceResult,kmPerWeek:number):number|undefined{
  if(race.distanceKm>=42.195||!Number.isFinite(kmPerWeek))return;
  const miles=kmPerWeek/KM_PER_MILE;
  if(miles<P.marathonMileageMinMi||miles>P.marathonMileageMaxMi)return;
  const riegel=riegelSeconds(race.timeSec,race.distanceKm,42.195)!;
  const speed=.16018617+.83076202*(42195/riegel)+.06423826*(miles/10);
  const seconds=42195/speed;
  // Do not allow an extrapolation faster than the anchor race's pace.
  return positive(seconds)&&seconds/42.195>=race.timeSec/race.distanceKm?seconds:undefined;
}
function recentRuns(state:AppState,today:string){
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]),seen=new Set<string>();
  const runs=state.workouts.filter(w=>{
    if(w.sport!=="run"||w.source==="demo"||!inWindow(w.date,today,Math.max(P.raceDays,29))||excluded.has(w.id)||seen.has(w.id)||!positive(w.durationMin))return false;
    seen.add(w.id);return true;
  });
  const groups=new Map<string,Workout[]>(),ambiguous=new Set<string>();
  for(const w of runs){const group=groups.get(w.date)??[];group.push(w);groups.set(w.date,group);}
  for(const group of groups.values()){
    if(group.length>P.maxDailyRecords){group.forEach(w=>ambiguous.add(w.id));continue;}
    for(const [a,b] of duplicateCandidates(group)){ambiguous.add(a.id);ambiguous.add(b.id);}
  }
  return {runs,ambiguous};
}
const lowPurposes=new Set<WorkoutPurpose>(["recovery","easy","aerobic","medium-long","long"]);
function easyObservation(state:AppState,schedule:ScheduledSession[],runs:Workout[],ambiguous:Set<string>,today:string,hr:RunningAnchors|undefined):RunningPerformance["easy"]{
  const sessions=new Map(schedule.map(s=>[s.id,s])),matches=new Map((state.insights?.matches??[]).map(m=>[m.workoutId,m]));
  const confirmed=new Set(state.insights?.runningCalibration?.races.flatMap(r=>r.workoutId?[r.workoutId]:[])??[]);
  const days=new Map<string,{pace:number;hr?:number}[]>();
  for(const w of runs){
    if(!inWindow(w.date,today,P.easyDays)||ambiguous.has(w.id)||confirmed.has(w.id)||!positive(w.distanceKm)||w.distanceKm<3||w.durationMin<25||w.durationMin>150||w.intent==="hard"||w.intent==="moderate"||w.rpe!==undefined&&w.rpe>4)continue;
    const f=feedback(w),m=matches.get(w.id),s=m?sessions.get(m.sessionId):undefined;
    const p=s?(s.prescription??effectivePrescription(state,s)?.prescription):undefined;
    if(m&&(!s||m.outcome!=="full"||s.sport!=="run"||s.status==="skipped"||!p||!lowPurposes.has(p.purpose)||p.blocks.some(b=>b.role==="quality"||b.movement==="walk")))continue;
    if(w.intent!=="easy"&&!(m&&!m.origin&&p&&lowPurposes.has(p.purpose)))continue;
    if(f?.execution==="modified"||f?.execution==="stopped-early"||f?.stops==="occurred"||f?.gpsSensor==="suspect"||f?.hrSensor==="suspect"||
       f?.wind&&f.wind!=="calm"||f?.terrain&&f.terrain!=="no-notable-impact"||f?.weather?.length||f?.energy==="low-throughout"||f?.gut==="significant-issues")continue;
    const pace=w.durationMin*60/w.distanceKm;
    if(pace<150||pace>900)continue;
    const avg=positive(w.avgHeartRate)&&w.avgHeartRate>=50&&w.avgHeartRate<=250?w.avgHeartRate:undefined;
    const cap=hr?.easyCap??(hr?.maxHr===undefined?undefined:Math.round(hr.maxHr*.79));
    if(cap!==undefined&&avg!==undefined&&avg>cap)continue;
    const day=days.get(w.date)??[];day.push({pace,hr:avg});days.set(w.date,day);
  }
  if(days.size<P.minEasyDays)return;
  const paces=[...days.values()].map(d=>median(d.map(x=>x.pace)));
  const hrs=[...days.values()].flatMap(d=>{const h=d.flatMap(x=>x.hr===undefined?[]:[x.hr]);return h.length?[median(h)]:[];});
  return {days:days.size,pace:{fast:quantile(paces,.25),slow:quantile(paces,.75)},...(hrs.length>=P.minEasyDays?{meanHr:{min:quantile(hrs,.25),max:quantile(hrs,.75),days:hrs.length}}:{})};
}
function mileageReference(state:AppState,runs:Workout[],ambiguous:Set<string>,today:string):RunningPerformance["mileage"]{
  const manual=state.insights?.runningCalibration?.mileage;
  if(manual&&inWindow(manual.date,today,P.mileageDays))return {kmPerWeek:manual.kmPerWeek,basis:"athlete",date:manual.date};
  // Four non-overlapping complete trailing 7-day periods, ending yesterday.
  // Missing dates are not assumed to be rest; require observations in every
  // period and distance for every included activity. The result is explicitly
  // labeled recorded mileage, not proof of complete training history.
  const now=civilDay(today)!;
  const totals:number[]=[];
  for(let i=0;i<4;i++){
    const lo=dateString(now-(i+1)*7*DAY),hi=dateString(now-(i*7+1)*DAY);
    const records=runs.filter(w=>w.date>=lo&&w.date<=hi);
    if(new Set(records.map(w=>w.date)).size<2||records.some(w=>ambiguous.has(w.id)||!positive(w.distanceKm)||feedback(w)?.gpsSensor==="suspect"))return;
    totals.push(records.reduce((n,w)=>n+w.distanceKm!,0));
  }
  return {kmPerWeek:median(totals),basis:"recorded",date:dateString(now-DAY)};
}
function anchorFor(races:RaceResult[],km:number):RaceResult|undefined{
  // Prefer an actual result at this distance; otherwise a nearby shorter
  // race and only then a longer-distance extrapolation. All are recent.
  return [...races].sort((a,b)=>Number(b.distanceKm===km)-Number(a.distanceKm===km)||
    Number(b.distanceKm<km)-Number(a.distanceKm<km)||
    Math.abs(Math.log(a.distanceKm/km))-Math.abs(Math.log(b.distanceKm/km))||
    b.date.localeCompare(a.date)||a.id.localeCompare(b.id))[0];
}
function makeTargets(reference:RaceResult|undefined,vdot:number|undefined,easy:RunningPerformance["easy"],hr:RunningAnchors|undefined,marathon:RaceEstimate|undefined):Record<RunningKind,RunTarget>{
  const max=hr?.maxHr;
  const maxPercent=(fraction:number)=>max===undefined?undefined:Math.round(max*fraction);
  const cap=(value:number|undefined,approximate=false)=>value===undefined?undefined:{max:value,approximate};
  const easyCap=hr?.easyCap??maxPercent(.79),recoveryCap=hr?.recoveryCap??(hr?.easyCap!==undefined?Math.min(hr.easyCap,maxPercent(.72)??hr.easyCap):maxPercent(.72));
  const easyModel=vdot===undefined?undefined:oxygenRange(vdot,.60,.69);
  // Use the athlete's recent conversational-run observation when available,
  // even if slower than the model. If observations are quicker, do not
  // promote them beyond the conservative modeled easy band.
  const observed=easy?.pace;
  const easyPace=observed&&easyModel?{fast:Math.max(observed.fast,easyModel.fast),slow:Math.max(observed.slow,easyModel.slow)}:observed??easyModel;
  const easyBasis=observed?"Recent easy-run pace"+(easyModel?" · race-calibrated":""):"Race-calibrated easy reference";
  const recoveryPace=vdot===undefined?undefined:oxygenRange(vdot,.55,.60);
  const threshold=reference?thresholdRange(reference):undefined;
  const thresholdHr=hr?.thresholdHr!==undefined?cap(hr.thresholdHr):max===undefined||easyCap!==undefined&&easyCap>=Math.round(max*.88)?undefined:{min:Math.round(max*.88),max:Math.round(max*.92),approximate:true};
  const aerobicPace=vdot===undefined?easyPace:oxygenRange(vdot,.65,.74);
  const intervalPace=vdot===undefined?undefined:oxygenRange(vdot,.95,1);
  return {
    recovery:{kind:"recovery",label:"Recovery",pace:recoveryPace&&easyPace?{fast:Math.max(recoveryPace.fast,easyPace.slow),slow:Math.max(recoveryPace.slow,easyPace.slow)}:recoveryPace,hr:cap(recoveryCap,hr?.recoveryCap===undefined),cue:"Very relaxed. Slow down or walk on climbs.",basis:recoveryPace?"Low-intensity race-calibrated reference":"Easy conversational effort"},
    easy:{kind:"easy",label:"Easy",pace:easyPace,hr:cap(easyCap,hr?.easyCap===undefined),cue:"Full sentences; slow down for hills or heat.",basis:easyPace?easyBasis:"Talk test; add a race or easy-run history"},
    aerobic:{kind:"aerobic",label:"General aerobic",pace:aerobicPace,hr:cap(easyCap,hr?.easyCap===undefined),cue:"Comfortable and conversational; no forced pace.",basis:vdot!==undefined?"Race-calibrated aerobic reference":easyPace?easyBasis:"Talk test"},
    long:{kind:"long",label:"Long / medium-long",pace:easyPace,hr:cap(easyCap,hr?.easyCap===undefined),cue:"Conversational; let pace slow as needed.",basis:easyPace?easyBasis:"Talk test"},
    threshold:{kind:"threshold",label:"Threshold",pace:threshold,hr:thresholdHr,cue:"Comfortably hard, controlled; HR may lag.",basis:reference?"Modeled 50–70 min race pace":"Add a recent race result",qualityOnly:true},
    "marathon-pace":{kind:"marathon-pace",label:"Marathon pace",pace:marathon&&marathon.kind!=="equivalent-only"?point(marathon.seconds/42.195):undefined,cue:"Controlled marathon-specific effort.",basis:marathon&&marathon.kind!=="equivalent-only"?"Recent race / mileage-aware estimate":"Need a recent race and marathon mileage",qualityOnly:true},
    vo2max:{kind:"vo2max",label:"VO₂max intervals",pace:intervalPace,cue:"Hard but repeatable; do not chase HR.",basis:intervalPace?"Race-calibrated 3–5 min interval reference":"Follow source effort and recovery",qualityOnly:true},
    strides:{kind:"strides",label:"Strides",pace:easyPace,hr:cap(easyCap,hr?.easyCap===undefined),cue:"Easy base; strides fast and relaxed, not all-out.",basis:"Easy base; no numeric stride target"},
  };
}
export function buildRunningPerformance(state:AppState,schedule:ScheduledSession[],today:string):RunningPerformance{
  if(!validRunningDate(today))throw new Error("Invalid running performance date.");
  const calibration=state.insights?.runningCalibration??emptyRunningCalibration();
  const {runs,ambiguous}=recentRuns(state,today),ignored=new Set(state.insights?.excludedWorkoutIds??[]);
  const recent=calibration.races.filter(r=>inWindow(r.date,today,P.raceDays)&&(!r.workoutId||!ignored.has(r.workoutId)))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  // Use results in the same recent fitness period, not lifetime PBs. A newer
  // result supersedes an older result from a materially earlier training period.
  const races=recent.length?recent.filter(r=>inWindow(r.date,recent[0].date,P.comparableRaceDays)):[];
  const reference=races[0];
  const vdot=reference?performanceVdot(reference.distanceKm,reference.timeSec):undefined;
  const hr=calibration.hr&&inWindow(calibration.hr.date,today,P.hrDays)?calibration.hr:undefined;
  const easy=easyObservation(state,schedule,runs,ambiguous,today,hr);
  const mileage=mileageReference(state,runs,ambiguous,today);
  const longest=runs.filter(w=>inWindow(w.date,today,56)&&!ambiguous.has(w.id)&&positive(w.distanceKm)&&feedback(w)?.gpsSensor!=="suspect").reduce((n,w)=>Math.max(n,w.distanceKm!),0);
  const longestKm=longest>0?longest:undefined;
  const estimates:RaceEstimate[]=[];
  for(const distanceKm of RACE_DISTANCES){
    const source=anchorFor(races,distanceKm);if(!source)continue;
    if(source.distanceKm===distanceKm){estimates.push({distanceKm,seconds:source.timeSec,kind:"recorded",source});continue;}
    if(distanceKm===42.195){
      const model=mileage?marathonSeconds(source,mileage.kmPerWeek):undefined;
      estimates.push(model!==undefined?{distanceKm,seconds:model,kind:"mileage-model",source,note:"Conditional on marathon preparation."}:
        {distanceKm,seconds:riegelSeconds(source.timeSec,source.distanceKm,distanceKm)!,kind:"equivalent-only",source,note:"Optimistic equivalence only; typical mileage missing or outside model policy."});
    }else estimates.push({distanceKm,seconds:riegelSeconds(source.timeSec,source.distanceKm,distanceKm)!,kind:"riegel",source,...(source.distanceKm>distanceKm?{note:"Shorter-distance extrapolation."}:{})});
  }
  return {version:1,asOf:today,races,reference,vdot,easy,mileage,longestKm,hr,estimates,targets:makeTargets(reference,vdot,easy,hr,estimates.find(r=>r.distanceKm===42.195))};
}
/** Respect source instructions. Never replace explicit numeric targets, a
 * mixed AM/PM prescription, run/walk or ambiguous distance with a guessed pace. */
export function runningKind(session:ScheduledSession):RunningKind|undefined{
  if(session.sport!=="run"||session.progression==="skills"||distanceNeedsReview(session)||/\b(?:a\.m\.|p\.m\.|double\b|run\s*\/\s*walk\b|run.walk\b)/i.test(session.title))return;
  const p=session.prescription;
  if(p){
    if(p.blocks.some(b=>b.target&&["pace","heart-rate","power","rpe"].includes(b.target.kind)))return;
    if(p.purpose!=="strides"&&lowPurposes.has(p.purpose)&&p.blocks.some(b=>b.role==="quality"||b.movement==="walk"||b.target?.kind==="race-pace"))return;
    if(p.purpose==="medium-long"||p.purpose==="long")return "long";
    if(["recovery","easy","aerobic","threshold","marathon-pace","vo2max","strides"].includes(p.purpose))return p.purpose as RunningKind;
    return;
  }
  // Unstructured source titles: only recognized, simple categories.
  const title=session.title.trim();
  if(/\b(strides|speed)\b/i.test(title)&&/^(?:general aerobic|recovery|easy)/i.test(title))return "strides";
  if(/^recovery(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "recovery";
  if(/^easy(?: run)?(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "easy";
  if(/^general aerobic(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "aerobic";
  if(/^(?:medium-long|long) run(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "long";
  if(/^(?:lactate threshold|threshold)(?: run)?(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "threshold";
  if(/^marathon[- ]pace(?: run)?(?:\s+\d+(?:\.\d+)?\s*km)?$/i.test(title))return "marathon-pace";
  return;
}
function paceForDistance(performance:RunningPerformance,km:number):number|undefined{
  if(km===42.195){
    const e=performance.estimates.find(x=>x.distanceKm===km);
    return e&&e.kind!=="equivalent-only"?e.seconds/km:undefined;
  }
  const r=anchorFor(performance.races,km);
  return r?riegelSeconds(r.timeSec,r.distanceKm,km)!/km:undefined;
}
export function sessionRunningTarget(session:ScheduledSession,performance:RunningPerformance):RunTarget|undefined{
  if(session.status!=="planned"||session.beforeContinuation||session.date<performance.asOf)return;
  const kind=runningKind(session);if(!kind)return;
  const base=performance.targets[kind];
  const blocks=session.prescription?.blocks.filter(b=>b.role==="quality"||b.role==="main")??[];
  const distances=blocks.flatMap(b=>b.target?.kind==="race-pace"?[b.target.distancesM]:[]);
  if(distances.length){
    // Different source targets require individual block guidance, not one
    // blended pace. Explicit race references take precedence over generic zones.
    if(distances.length!==blocks.length||distances.some(d=>JSON.stringify(d)!==JSON.stringify(distances[0])))return;
    const paces=distances[0].map(d=>paceForDistance(performance,d/1000));
    const pace=paces.every((p):p is number=>p!==undefined)?{fast:Math.min(...paces),slow:Math.max(...paces)}:undefined;
    const label=distances[0].map(d=>d===42195?"marathon":d===21097.5?"half marathon":d/1000+"K").join("–")+" pace";
    return {...base,pace,qualityOnly:blocks.every(b=>b.role==="quality"),basis:"Source "+label+" · "+(pace?"current race estimate":"add race reference")};
  }
  // Only attach generic interval pace to source-defined 3–5 minute reps.
  // Other interval lengths are not interchangeable with the generic reference.
  if(kind==="vo2max"&&(!blocks.length||blocks.some(b=>b.durationSec===undefined||b.durationSec<180||b.durationSec>300)))return {...base,pace:undefined,basis:"Follow source interval effort"};
  if(kind==="threshold"&&blocks.some(b=>b.role==="main")&&session.prescription?.layout==="within-session")return {...base,pace:undefined,hr:undefined,basis:"Review source blocks"};
  return base;
}
