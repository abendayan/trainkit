import {describe,it,expect} from "vitest";
import {buildExplPlan} from "./expl";
import {normalizeExplPlanDistances} from "./explDistance";
import {milesToKm} from "./distanceUnits";
import {buildSchedule} from "./planner";
import {sourcePrescription} from "../features/insights/model";
import {initialState} from "./storage";
import type {PlanDefinition} from "../types";
describe("source mile conversion",()=>{
  it("repairs literal long-run titles and details, including a correct rounded source pair",()=>{
    for(const miles of [18,20,21]){
      const p=buildExplPlan({workouts:[{description:"Long run "+miles+" mi (34 km)",totalDistance:miles}]},"Test","test.json","personal-expl-test");
      const s=p.sessions[0],km=milesToKm(miles);
      expect(s.title).toBe("Long run "+Number(km.toFixed(2))+" km");
      expect(s.distanceKm).toBeCloseTo(km,10);
      expect(s.detail).not.toContain("34 km");
      expect(s.prescription?.blocks[0].distanceM).toBeCloseTo(km*1000,6);
      expect(normalizeExplPlanDistances(p)).toBe(p);
    }
  });
  it("repairs legacy saved EXPL imports in the calendar and source lookup without changing identities or overrides",()=>{
    const p=buildExplPlan({workouts:[{description:"Long run 18 mi (34 km)",totalDistance:18}]},"Test","marathon_pfitz_18_55.json","personal-expl-legacy");
    const legacy:PlanDefinition={...p,sessions:[{...p.sessions[0],title:"Long run 18 mi (34 km)",detail:"Long run 18 mi (34 km)",prescription:undefined}]};
    const e={id:"e",planId:legacy.id,startDate:"2026-12-07",trainingDays:[],createdAt:"2026-12-01T00:00:00Z"};
    const state={...initialState(),personalPlans:[legacy],enrollments:[e],overrides:{"e:day-1":{date:"2026-12-11",durationMin:180}}};
    const s=buildSchedule(state.enrollments,state.overrides,state.personalPlans)[0];
    expect(s).toMatchObject({id:"e:day-1",date:"2026-12-11",durationMin:180,title:"Long run 28.97 km"});
    expect(sourcePrescription(state,s)?.title).toBe(s.title);
    expect(legacy.sessions[0].title).toContain("34 km");
    expect(normalizeExplPlanDistances({...legacy,provider:"Your own schedule"}).sessions[0].title).toContain("34 km");
  });
  it("withholds the audited contradictory single-session target, preserves ranges",()=>{
    const workouts=Array.from({length:61},()=>({description:"Rest",totalDistance:0}));
    workouts[60]={description:"Medium-long run [[ 11 * multiplier|number:0 ]] [[ units ]]",totalDistance:14};
    const p=buildExplPlan({workouts},"12/55","marathon_pfitz_12_55.json","personal-expl-test");
    expect(p.sessions[0].title).toContain("distance needs review");
    expect(p.sessions[0].distanceKm).toBeUndefined();
    expect(p.sessions[0].detail).toContain("22.53 km");
    const race=buildExplPlan({workouts:[{description:"8K-15K tune-up race (total 9-13 mi/14-21 km)",totalDistance:9}]},"Race","test.json","expl-test");
    expect(race.sessions[0].title).toContain("9-13 mi/14-21 km");
    expect(race.sessions[0].distanceKm).toBeCloseTo(milesToKm(9),8);
  });
});
