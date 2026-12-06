import type { AppState,Workout } from "../types";

/** Explicit athlete observations, distinct from measurements and a plan match.
 * An omitted answer means unknown, not no symptoms, no stops or a normal session. */
export const feedbackOptions = {
  execution:["as-planned","modified","stopped-early","unplanned"],
  reserve:["none","under-5-min","5-to-15-min","over-15-min"],
  reserveScope:["whole-session","quality-block"],
  effortPattern:["steady","easier-at-end","harder-at-end","variable"],
  wind:["calm","headwind","tailwind","crosswind","mixed"],
  terrain:["no-notable-impact","uphill","downhill","mixed"],
  weather:["heat","humidity","rain","cold"],
  stops:["none","occurred"],
  stopReasons:["traffic","bathroom","equipment","planned-recovery","walked-hills","fatigue","other"],
  energy:["stable","dipped","low-throughout"],
  gut:["no-issues","mild-issues","significant-issues"],
  sensor:["trusted","suspect"],
} as const;
type Choice<K extends keyof typeof feedbackOptions>=(typeof feedbackOptions)[K][number];
export interface WorkoutFeedback {
  version:1;
  reportedAt:string;
  execution?:Choice<"execution">;
  reserve?:Choice<"reserve">;
  reserveScope?:Choice<"reserveScope">;
  effortPattern?:Choice<"effortPattern">;
  wind?:Choice<"wind">;
  terrain?:Choice<"terrain">;
  weather?:Choice<"weather">[];
  stops?:Choice<"stops">;
  stopReasons?:Choice<"stopReasons">[];
  energy?:Choice<"energy">;
  gut?:Choice<"gut">;
  hrSensor?:Choice<"sensor">;
  gpsSensor?:Choice<"sensor">;
  powerSensor?:Choice<"sensor">;
  comment?:string;
}
export type FeedbackDraft=Omit<WorkoutFeedback,"version"|"reportedAt">;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const choice=(x:unknown,options:readonly string[])=>typeof x==="string"&&options.includes(x);
const optional=(x:unknown,f:(v:unknown)=>boolean)=>x===undefined||f(x);
const choices=(x:unknown,options:readonly string[])=>Array.isArray(x)&&x.length<=options.length&&x.every(v=>choice(v,options))&&new Set(x).size===x.length;
const keys=["version","reportedAt","execution","reserve","reserveScope","effortPattern","wind","terrain","weather","stops","stopReasons","energy","gut","hrSensor","gpsSensor","powerSensor","comment"];
export function validateWorkoutFeedback(x:unknown):x is WorkoutFeedback{
  if(!obj(x)||Object.keys(x).some(k=>!keys.includes(k))||x.version!==1||typeof x.reportedAt!=="string"||
     !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.reportedAt)||
     !Number.isFinite(Date.parse(x.reportedAt))||new Date(x.reportedAt).toISOString()!==x.reportedAt)return false;
  for(const field of ["execution","reserve","reserveScope","effortPattern","wind","terrain","stops","energy","gut"] as const)
    if(!optional(x[field],v=>choice(v,feedbackOptions[field])))return false;
  for(const field of ["hrSensor","gpsSensor","powerSensor"] as const)
    if(!optional(x[field],v=>choice(v,feedbackOptions.sensor)))return false;
  return optional(x.weather,v=>choices(v,feedbackOptions.weather))&&optional(x.stopReasons,v=>choices(v,feedbackOptions.stopReasons))&&
    optional(x.comment,v=>typeof v==="string"&&v.length<=2000)&&
    (x.reserve===undefined?x.reserveScope===undefined:x.reserveScope!==undefined)&&
    (x.stopReasons===undefined||x.stops==="occurred");
}
export function buildFeedback(draft:FeedbackDraft,at:Date):WorkoutFeedback|undefined{
  const result:WorkoutFeedback={version:1,reportedAt:at.toISOString(),...draft};
  if(!validateWorkoutFeedback(result))throw new Error("Review the workout feedback fields.");
  // Empty arrays are omitted by the editor; an explicit empty weather list
  // is not interpreted as a measured calm/comfortable environment.
  const entries=Object.entries(result).filter(([k,v])=>k!=="version"&&k!=="reportedAt"&&v!==undefined&&v!==""&&(!Array.isArray(v)||v.length>0));
  if(!entries.length)return undefined;
  return {version:1,reportedAt:result.reportedAt,...Object.fromEntries(entries)};
}
export function saveWorkoutFeedback(state:AppState,workoutId:string,feedback:WorkoutFeedback|undefined,rpe:number|undefined):AppState{
  if(feedback!==undefined&&!validateWorkoutFeedback(feedback))throw new Error("Invalid workout feedback.");
  if(rpe!==undefined&&(!Number.isFinite(rpe)||rpe<0||rpe>10))throw new Error("RPE must be between 0 and 10.");
  if(!state.workouts.some(w=>w.id===workoutId))throw new Error("This activity is no longer available.");
  // This is a report, not a change to the original workout or an accepted plan decision.
  return {...state,workouts:state.workouts.map(w=>w.id===workoutId?{...w,feedback,rpe}:w)};
}
export type FeedbackQuestion="rpe"|"execution"|"reserve"|"sensor"|"conditions"|"fueling";
export interface FeedbackQuestionContext {
  matchedPrescription?:boolean;
  qualityBlock?:boolean;
  hrFlags?:boolean;
  gpsFlags?:boolean;
  powerFlags?:boolean;
}
/** Prioritized follow-up questions; do not infer answers from sensor flags.
 * Contextual questions can be dismissed simply by leaving fields unknown. */
export function feedbackQuestions(workout:Workout,context:FeedbackQuestionContext={}):FeedbackQuestion[]{
  const f=workout.feedback;
  const q:FeedbackQuestion[]=[];
  if((context.hrFlags&&!f?.hrSensor)||(context.gpsFlags&&!f?.gpsSensor)||(context.powerFlags&&!f?.powerSensor))q.push("sensor");
  if(context.matchedPrescription&&!f?.execution)q.push("execution");
  if(workout.rpe===undefined)q.push("rpe");
  if((context.qualityBlock||workout.intent==="hard")&&!f?.reserve)q.push("reserve");
  if(workout.sport!=="swim"&&workout.durationMin>=60&&!f?.wind&&!f?.terrain&&!f?.weather?.length)q.push("conditions");
  if(workout.durationMin>=90&&!f?.energy&&!f?.gut)q.push("fueling");
  return q;
}
export interface FeedbackObservation {field:string;value:string|number;source:"athlete"}
export function feedbackObservations(workout:Workout):FeedbackObservation[]{
  const result:FeedbackObservation[]=[];
  if(workout.rpe!==undefined)result.push({field:"rpe",value:workout.rpe,source:"athlete"});
  const f=workout.feedback;
  if(!f)return result;
  for(const [field,value] of Object.entries(f)){
    if(field==="version"||field==="reportedAt"||field==="comment"||value===undefined)continue;
    if(Array.isArray(value))for(const item of value)result.push({field,value:item,source:"athlete"});
    else if(typeof value==="string")result.push({field,value,source:"athlete"});
  }
  return result;
}
