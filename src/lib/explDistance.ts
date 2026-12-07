import type {PlanDefinition,PlanTemplate} from "../types";
import {milesToKm,metricKm} from "./distanceUnits";
import {explPrescription} from "../coaching/prescriptions";
const PAIRED_LONG=/^Long run (\d+(?:\.\d+)?) mi \((\d+(?:\.\d+)?) km\)$/i;
const GOAL_MARATHON=/^Goal marathon (\d+(?:\.\d+)?)\s*mi$/i;
const close=(a:number|undefined,b:number)=>a!==undefined&&Math.abs(a-b)<1e-6;
export const distanceNeedsReview=(s:Pick<PlanTemplate,"title">)=>s.title.endsWith(" · distance needs review");
function repair(s:PlanTemplate,sourceFile:string):PlanTemplate{
  const paired=PAIRED_LONG.exec(s.title);
  if(paired&&close(s.distanceKm,milesToKm(Number(paired[1])))){
    const miles=Number(paired[1]),km=milesToKm(miles),title="Long run "+metricKm(km);
    const first=s.detail.split("\n")[0];
    const rest=first===s.title||first==="Long run 18 mi (28.97 km; the source incorrectly states 34 km)"?s.detail.slice(first.length).trimStart():s.detail;
    const note=Math.abs(Number(paired[2])-km)>.5?"Source unit correction: the written metric equivalent was inconsistent with the matching mileage fields.":"Source metric conversion uses the exact statute-mile factor before display rounding.";
    const prescription=s.prescription??explPrescription("Long run [[ "+miles+" * multiplier|number:2 ]] [[ units ]]",miles);
    return {...s,title,distanceKm:km,detail:[title+" ("+miles+" mi).",note,rest].filter(Boolean).join("\n\n"),...(prescription?{prescription}:{})};
  }
  const goal=GOAL_MARATHON.exec(s.title);
  if(goal&&close(s.distanceKm,milesToKm(Number(goal[1])))){
    const title="Goal marathon "+metricKm(milesToKm(Number(goal[1])));
    const rest=s.detail.startsWith(s.title)?s.detail.slice(s.title.length).trimStart():s.detail;
    return {...s,title,detail:[title+" (source: "+goal[1]+" mi, rounded race mileage).",rest].filter(Boolean).join("\n\n")};
  }
  // A known single-session transcription has competing mileage totals.
  // Do not guess a target or interpret ranges/intervals as whole-session totals.
  if(sourceFile==="marathon_pfitz_12_55.json"&&s.id==="day-61"&&s.title==="Medium-long run 17.7 km"&&close(s.distanceKm,milesToKm(14))){
    const {distanceKm:_distance,prescription:_prescription,...original}=s;
    return {...original,title:"Medium-long run · distance needs review",detail:"Source distance conflict: written workout 11 mi ("+metricKm(milesToKm(11))+"); numeric daily total 14 mi ("+metricKm(milesToKm(14))+"). Confirm against the original plan before running. No single target distance is assumed.\n\n"+s.detail};
  }
  return s;
}
/** Exact, source-scoped corrections for new and already-enrolled EXPL plans.
 * Keep upstream source, IDs, dates, overrides and links intact. */
export function normalizeExplPlanDistances(plan:PlanDefinition):PlanDefinition{
  if(plan.provider!=="EXPL.SPACE"||plan.sourceUrl!=="https://www.expl.space/plan"||
    !(plan.id.startsWith("expl-")||plan.id.startsWith("personal-expl-")))return plan;
  const sourceFile=/EXPL\.SPACE \(([a-zA-Z0-9_-]+\.json)\)/.exec(plan.sourceNote)?.[1]??(plan.id.startsWith("expl-")?plan.id.slice(5)+".json":"");
  const sessions=plan.sessions.map(s=>repair(s,sourceFile));
  return sessions.every((s,i)=>s===plan.sessions[i])?plan:{...plan,sessions};
}
