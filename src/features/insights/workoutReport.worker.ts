import type {AppState,ScheduledSession} from "../../types";
import {buildWorkoutReport} from "../../coaching/workoutReport";

self.onmessage=(event:MessageEvent<{state:AppState;schedule:ScheduledSession[];workoutId:string}>)=>{
  try{
    const {state,schedule,workoutId}=event.data;
    const report=buildWorkoutReport(state,schedule,workoutId);
    self.postMessage({report});
  }catch{
    // Do not expose raw coordinates, private notes or stack traces.
    self.postMessage({error:"The report could not be generated from the current recording. Review the activity or retry."});
  }
};
