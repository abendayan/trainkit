import {describe,it,expect} from "vitest";
import {initialState} from "../lib/storage";
import {captureCoachingState} from "../features/connections/coachingState";
import {buildScheduledReviews} from "./scheduledReview";
import {deliveryLocalTime,dueDeliverySlots,validDeliveryState,appendDeliveryEntries} from "../../server/coaching-delivery.js";
import type {DeliveryState} from "../../server/coaching-delivery.js";
import type {Workout} from "../types";
const rev="00000000-0000-4000-8000-000000000001",now=new Date("2026-12-04T14:10:00.000Z");
const state=():DeliveryState=>({version:1,revision:rev,settings:{timezone:"Asia/Jerusalem",morning:"05:00",evening:"18:00",weekly:"16:00",postWorkout:true,includeHealth:false},enabledAt:"2026-12-04T00:00:00.000Z",lastSlots:{},seenWorkouts:[],entries:[]});
const workout:Workout={id:"a",date:"2026-12-04",sport:"run",source:"manual",sourceName:"Manual",durationMin:60,distanceKm:8,intent:"easy"};
const source=()=>({snapshot:captureCoachingState({...initialState(),workouts:[workout]}),revision:rev,updatedAt:"2026-12-04T12:00:00.000Z"});
describe("scheduled coaching",()=>{
  it("uses local civil times with DST and Friday, not UTC weekday or repeated hours",()=>{
    expect(deliveryLocalTime(now,"Asia/Jerusalem")).toEqual({date:"2026-12-04",time:"16:10",weekday:5});
    expect(deliveryLocalTime(new Date("2026-07-03T13:00:00.000Z"),"Asia/Jerusalem").time).toBe("16:00");
    expect(dueDeliverySlots(state(),now).kinds).toEqual(["morning","weekly"]);
    expect(dueDeliverySlots({...state(),lastSlots:{morning:"2026-12-05",weekly:"2026-12-04"}},now).kinds).toEqual([]);
  });
  it("creates dated reviews from the shared engine, deduplicates retries, does not mutate the snapshot",()=>{
    const s=source(),before=JSON.stringify(s),first=buildScheduledReviews(s,state(),undefined,now);
    expect(validDeliveryState(first)).toBe(true);
    expect(first.entries.map(e=>e.id).sort()).toEqual(["morning:2026-12-04","weekly:2026-12-04","workout:a"]);
    expect(first.entries.find(e=>e.kind==="weekly")?.lines.join(" ")).toContain("Friday checkpoint");
    expect(first.entries.find(e=>e.kind==="workout")?.lines.join(" ")).toContain("8.00 km");
    expect(first.entries.every(e=>e.lines[0].includes("Apple Health measurements were not included"))).toBe(true);
    expect(buildScheduledReviews(s,first,undefined,now)).toEqual(first);
    expect(JSON.stringify(s)).toBe(before);
    const evening=buildScheduledReviews(s,first,undefined,new Date("2026-12-04T16:15:00.000Z"));
    expect(evening.entries.filter(e=>e.kind==="evening")).toHaveLength(1);
  });
  it("does not use Health data without separate consent or generate reviews from excluded or pre-opt-in workouts",()=>{
    const s=source(),health={revision:rev,updatedAt:"2026-12-04T12:00:00.000Z",records:[{id:"00000000-0000-4000-8000-000000000004",type:"workout" as const,sourceName:"Watch",sourceBundle:"test",start:"2026-12-04T08:00:00Z",end:"2026-12-04T09:00:00Z",day:"2026-12-04",sport:"run" as const,durationMin:60,distanceKm:9}]};
    const off=buildScheduledReviews(s,state(),health,now);
    expect(off.entries.filter(e=>e.kind==="workout")).toHaveLength(1);
    const on=buildScheduledReviews(s,{...state(),settings:{...state().settings!,includeHealth:true}},health,now);
    expect(on.entries.filter(e=>e.kind==="workout")).toHaveLength(2);
    expect(on.entries.some(e=>e.healthRevision===rev)).toBe(true);
    const excluded={...s,snapshot:{...s.snapshot,insights:{...s.snapshot.insights,excludedWorkoutIds:["a"]}}};
    expect(buildScheduledReviews(excluded,state(),undefined,now).entries.some(e=>e.kind==="workout")).toBe(false);
    expect(buildScheduledReviews(s,{...state(),enabledAt:"2026-12-05T00:00:00.000Z"},undefined,new Date("2026-12-05T08:00:00.000Z")).entries.some(e=>e.kind==="workout")).toBe(false);
  });
  it("keeps a bounded inbox and retains slot deduplication independently of visible entries",()=>{
    let d=state();
    for(let i=1;i<=31;i++){
      const date="2026-01-"+String(i).padStart(2,"0"),stamp=date+"T08:00:00.000Z";
      d=appendDeliveryEntries(d,[{id:"morning:"+date,kind:"morning",date,createdAt:stamp,sourceRevision:rev,sourceUpdatedAt:stamp,title:"Morning",lines:["Review"]}],date);
    }
    expect(d.entries).toHaveLength(30);expect(d.lastSlots.morning).toBe("2026-01-31");
    expect(d.entries.some(e=>e.date==="2026-01-01")).toBe(false);
  });
});
