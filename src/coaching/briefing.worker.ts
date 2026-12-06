import type {AppState,ScheduledSession} from "../types";
import {buildWorkoutReport} from "./workoutReport";
import {recentReportCandidates,BRIEFING_POLICY} from "./briefing";
self.onmessage=(event:MessageEvent<{state:AppState;schedule:ScheduledSession[];today:string}>)=>{
  const {state,schedule,today}=event.data;
  try{
    const candidates=recentReportCandidates(state,today).slice(0,BRIEFING_POLICY.maxReports);
    for(const w of candidates){
      try{
        const report=buildWorkoutReport(state,schedule,w.id,{scanRoutes:false});
        self.postMessage({type:"report",id:w.id,title:report.title,headline:report.headline,summary:report.summary.slice(0,4),questions:report.questions.slice(0,2)});
      }catch{self.postMessage({type:"unavailable",id:w.id});}
    }
    self.postMessage({type:"done"});
  }catch{self.postMessage({type:"error"});}
};
