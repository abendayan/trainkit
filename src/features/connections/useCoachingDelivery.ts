import {useCallback,useEffect,useRef,useState} from "react";
import {getAccountScopeEpoch} from "../../lib/accountScope";
import {deliveryRequest} from "./coachingDelivery";
import type {DeliveryView,DeliverySettings} from "./coachingDelivery";
import {useCoachingPush} from "./useCoachingPush";
export function useCoachingDelivery(disabled:boolean,generation:string|undefined){
  const [view,setView]=useState<DeliveryView>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const current=useRef({disabled,generation,view});current.current={disabled,generation,view};
  const running=useRef<AbortController|null>(null);
  const run=useCallback(async(method:"GET"|"PUT"|"DELETE",settings?:DeliverySettings)=>{
    if(current.current.disabled||running.current)return;
    const prior=current.current.view;
    if(method!=="GET"&&(!prior?.cloudEnabled||!prior.generation))return;
    const controller=new AbortController();running.current=controller;
    const epoch=getAccountScopeEpoch(),gen=current.current.generation;
    const alive=()=>!controller.signal.aborted&&epoch===getAccountScopeEpoch()&&!current.current.disabled&&gen===current.current.generation;
    setBusy(true);setError("");
    try{
      const result=await deliveryRequest(method,controller.signal,method==="GET"?undefined:{generation:prior!.generation,revision:prior!.revision,...(method==="PUT"?{settings,consent:true}:{})});
      if(alive())setView(result);
    }catch(e){if(alive())setError(e instanceof Error?e.message:"Scheduled coaching is unavailable.");}
    finally{if(running.current===controller){running.current=null;if(alive())setBusy(false);}}
  },[]);
  useEffect(()=>{
    running.current?.abort();running.current=null;setView(undefined);setBusy(false);setError("");
    if(disabled)return;
    void run("GET");
    const refresh=()=>{if(document.visibilityState==="visible")void run("GET");};
    const timer=window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);window.addEventListener("trainkit-foreground",refresh);window.addEventListener("online",refresh);
    return()=>{running.current?.abort();running.current=null;window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("trainkit-foreground",refresh);window.removeEventListener("online",refresh);};
  },[disabled,generation,run]);
  const push=useCoachingPush(disabled,view?.generation??undefined,view?.revision??undefined,!!view?.settings);
  return {view:disabled?undefined:view,busy,error,push,refresh:()=>void run("GET"),save:(settings:DeliverySettings)=>void run("PUT",settings),remove:()=>void run("DELETE")};
}
export type DeliveryController=ReturnType<typeof useCoachingDelivery>;
