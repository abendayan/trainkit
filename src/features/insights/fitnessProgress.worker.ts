import type {AppState,ScheduledSession} from "../../types";
import {buildFitnessProgress} from "../../coaching/fitnessProgress";
import type {FitnessOptions} from "../../coaching/fitnessProgress";
self.onmessage=(event:MessageEvent<{state:AppState;schedule:ScheduledSession[];options:FitnessOptions}>)=>{
  try{const {state,schedule,options}=event.data;self.postMessage({result:buildFitnessProgress(state,schedule,options)});}
  catch{self.postMessage({error:"Could not compare these recordings. Check the reference run and selected HR band, or shorten the history."});}
};
