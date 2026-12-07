import {describe,it,expect} from "vitest";
import {initialState,parseBackup} from "./storage";
import {emptyInsights} from "../features/insights/model";
import {reconcileAutomaticMatches,compatibleVolume,sessionLinkCandidates,saveSessionLink,removeSessionLink,workoutPlanCandidates} from "./sessionLinking";
import {completionFor,completionLabel} from "./sessionCompletion";
import {buildWorkoutReport} from "../coaching/workoutReport";
import type {AppState,ScheduledSession,Workout} from "../types";
const today="2026-12-07";
const session=(id:string,extra:Partial<ScheduledSession>={}):ScheduledSession=>({id,enrollmentId:"e",templateId:id,sport:"run",title:"Easy run "+id,week:1,sequence:1,date:today,status:"planned",detail:"",sourceUrl:"",distanceKm:8,...extra});
const workout=(id:string,extra:Partial<Workout>={}):Workout=>({id,date:today,sport:"run",durationMin:58,distanceKm:8,source:"apple-health",sourceName:"Watch",intent:"easy",...extra});
const state=(workouts:Workout[]):AppState=>({...initialState(),workouts,insights:emptyInsights()});
describe("automatic day and sport matching",()=>{
  it("links one compatible recording without rewriting plan status and discloses automatic provenance",()=>{
    const s=session("s"),w=workout("w"),st=state([w]);
    const next=reconcileAutomaticMatches(st,[s],today);
    expect(next.insights?.matches).toEqual([{sessionId:"s",workoutId:"w",outcome:"full",origin:"automatic"}]);
    expect(next.overrides).toEqual(st.overrides);
    expect(completionLabel(completionFor(next,s,today))).toBe("Completed · automatically linked");
    expect(buildWorkoutReport(next,[s],w.id,{scanRoutes:false}).headline).toContain("Automatically linked");
    expect(reconcileAutomaticMatches(next,[s],today)).toBe(next);
    expect(parseBackup(JSON.stringify(next)).insights?.matches).toEqual(next.insights?.matches);
  });
  it("handles multiple sports independently but does not guess between two planned runs or two recordings",()=>{
    const run=session("r"),bike=session("b",{sport:"bike",distanceKm:20}),ride=workout("bike",{sport:"bike",distanceKm:20});
    const both=reconcileAutomaticMatches(state([workout("w"),ride]),[run,bike],today);
    expect(both.insights?.matches.map(m=>m.sessionId).sort()).toEqual(["b","r"]);
    const double=reconcileAutomaticMatches(state([workout("w")]),[run,session("second",{distanceKm:5})],today);
    expect(double.insights?.matches).toEqual([]);
    expect(reconcileAutomaticMatches(state([workout("w"),workout("extra",{distanceKm:4})]),[run],today).insights?.matches).toEqual([]);
  });
  it("withdraws a recent automatic match when a later recording makes it ambiguous; manual confirmations remain",()=>{
    const s=session("s"),w=workout("w"),st=reconcileAutomaticMatches(state([w]),[s],today);
    const ambiguous={...st,workouts:[w,workout("late",{distanceKm:4})]};
    expect(reconcileAutomaticMatches(ambiguous,[s],today).insights?.matches).toEqual([]);
    const confirmed=saveSessionLink(st,[s],{sessionId:s.id,workoutId:w.id,outcome:"full",expected:st.insights!.matches[0]},today);
    expect(confirmed.insights?.matches[0].origin).toBeUndefined();
    expect(reconcileAutomaticMatches({...confirmed,workouts:ambiguous.workouts},[s],today).insights?.matches).toEqual(confirmed.insights?.matches);
    expect(reconcileAutomaticMatches({...st,workouts:[]},[s],today).insights?.matches).toEqual(st.insights?.matches);
  });
  it("allows an explicitly resolved double, but not a possible duplicate of the already linked workout",()=>{
    const a=session("a"),b=session("b",{distanceKm:4}),w=workout("w"),other=workout("other",{distanceKm:4,durationMin:30});
    const st=saveSessionLink(state([w,other]),[a,b],{sessionId:a.id,workoutId:w.id,outcome:"full"},today);
    expect(reconcileAutomaticMatches(st,[a,b],today).insights?.matches.map(m=>m.sessionId)).toEqual(["a","b"]);
    const dup={...st,workouts:[w,workout("duplicate")]};
    expect(reconcileAutomaticMatches(dup,[a,session("b")],today).insights?.matches).toHaveLength(1);
  });
  it("does not guess when another session has a linked recording that has not synced to this device",()=>{
    const a=session("a"),b=session("b"),st=state([workout("w")]);
    st.insights!.matches=[{sessionId:a.id,workoutId:"missing",outcome:"full",origin:"automatic"}];
    expect(reconcileAutomaticMatches(st,[a,b],today)).toBe(st);
  });
  it("does not auto-complete missing targets, wrong volume, skipped/history/skills or contradictory feedback",()=>{
    const w=workout("w");
    for(const s of [session("s",{distanceKm:undefined}),session("s",{distanceKm:12}),session("s",{status:"skipped"}),session("s",{status:"done"}),session("s",{beforeContinuation:true}),session("s",{progression:"skills"}),session("s",{date:"2026-11-28"})])
      expect(reconcileAutomaticMatches(state([w]),[s],today).insights?.matches).toEqual([]);
    const bad=workout("bad",{feedback:{version:1,reportedAt:"2026-12-07T07:00:00.000Z",execution:"stopped-early"}});
    expect(reconcileAutomaticMatches(state([bad]),[session("s")],today).insights?.matches).toEqual([]);
    expect(compatibleVolume(session("t",{distanceKm:undefined,durationMin:60}),w)).toBe(true);
  });
  it("remembers unlinking, prevents immediate relink, but supports explicit replacement and partial/substitution links",()=>{
    const s=session("s"),w=workout("w"),st=reconcileAutomaticMatches(state([w]),[s],today),removed=removeSessionLink(st,st.insights!.matches[0]);
    expect(removed.insights?.autoMatchDismissedWorkoutIds).toEqual(["w"]);
    expect(reconcileAutomaticMatches(removed,[s],today)).toBe(removed);
    const manual=saveSessionLink(removed,[s],{sessionId:s.id,workoutId:w.id,outcome:"partial"},today);
    expect(completionFor(manual,s,today).kind).toBe("partial");
    const ride=workout("ride",{sport:"bike"});
    const changed=saveSessionLink({...manual,workouts:[w,ride]},[s],{sessionId:s.id,workoutId:ride.id,outcome:"substitution",expected:manual.insights!.matches[0]},today);
    expect(changed.insights?.matches).toEqual([{sessionId:"s",workoutId:"ride",outcome:"substitution"}]);
    expect(changed.workouts).toHaveLength(2);
    expect(()=>removeSessionLink(changed,manual.insights!.matches[0])).toThrow("changed");
  });
  it("prioritizes today's recordings and sessions and excludes recordings already used by another session",()=>{
    const s=session("s"),other=session("other"),a=workout("a"),b=workout("b",{date:"2026-12-06"}),c=workout("c",{sport:"bike"}),d=workout("d",{date:"2026-12-08"});
    const st=saveSessionLink(state([a,b,c,d]),[s,other],{sessionId:other.id,workoutId:b.id,outcome:"full"},today);
    expect(sessionLinkCandidates(st,s,today).map(x=>x.id)).toEqual(["a","c"]);
    expect(workoutPlanCandidates(st,[s,other],a,today).map(x=>x.id)).toEqual(["s"]);
    expect(()=>saveSessionLink(st,[s,other],{sessionId:s.id,workoutId:b.id,outcome:"full"},today)).toThrow("no longer available");
  });
});
