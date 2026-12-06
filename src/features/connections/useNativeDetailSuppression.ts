import {useEffect,useMemo,useRef} from "react";
import type {AppState} from "../../types";
import {nativeCall,nativeHealthAvailable} from "./bridge";
import {captureRequestSession} from "../auth/session";
import {currentHealthProgress,HEALTH_PROGRESS_EVENT} from "./healthRefresh";
import {detailSuppressedIds} from "./unifiedHealth";

/** Reconcile only device-local exclusion/removal choices, not permission.
 * No native detail delivery is enabled by this observer. */
export function useNativeDetailSuppression(state:AppState,disabled:boolean){
  const key=useMemo(()=>JSON.stringify(detailSuppressedIds(state)),[state.workouts,state.insights?.excludedWorkoutIds]);
  const latest=useRef(key);latest.current=key;
  useEffect(()=>{
    if(disabled||!nativeHealthAvailable())return;
    const account=captureRequestSession();let active=true,running=false,last="";
    const tick=async()=>{
      if(!active||running)return;
      const status=currentHealthProgress().nativeStatus;
      if(!status?.detailSyncEnabled){last="";return;}
      const value=latest.current,signature=(status.detailSyncConsentId??"")+"/"+value;
      if(last===signature)return;
      running=true;
      try{
        account.assertCurrent();
        await nativeCall("updateHealthDetailSuppression",{userId:account.userId,sessionId:account.sessionId,suppressedIds:JSON.parse(value)});
        account.assertCurrent();if(active)last=signature;
      }catch{/* The current native journal retains its previous exclusions. Retry on next event. */}
      finally{running=false;}
    };
    const trigger=()=>{void tick();};
    const interval=window.setInterval(trigger,5000);
    window.addEventListener(HEALTH_PROGRESS_EVENT,trigger);trigger();
    return()=>{active=false;clearInterval(interval);window.removeEventListener(HEALTH_PROGRESS_EVENT,trigger);};
  },[disabled]);
}
