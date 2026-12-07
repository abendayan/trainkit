import {useCallback,useEffect,useRef,useState} from "react";
import {nativeHealthAvailable} from "./bridge";
import {pushClient} from "./coachingPush";
import type {PushView,NativePushStatus} from "./coachingPush";
import {getAccountScopeEpoch} from "../../lib/accountScope";
export function useCoachingPush(disabled:boolean,deliveryGeneration:string|undefined,deliveryRevision:string|undefined,deliveryEnabled:boolean){
  const native=nativeHealthAvailable();
  const [view,setView]=useState<PushView>(),[device,setDevice]=useState<NativePushStatus>(),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const latest=useRef({disabled,deliveryGeneration,deliveryRevision,deliveryEnabled});latest.current={disabled,deliveryGeneration,deliveryRevision,deliveryEnabled};
  const running=useRef<AbortController|null>(null);
  const run=useCallback(async(mode:"status"|"enable"|"disable"|"refresh")=>{
    if(!native||latest.current.disabled||running.current)return;
    const controller=new AbortController();running.current=controller;
    const epoch=getAccountScopeEpoch();
    const alive=()=>!controller.signal.aborted&&epoch===getAccountScopeEpoch()&&!latest.current.disabled;
    const guard=()=>{if(!alive())throw new Error("Notification request stopped.");};
    setBusy(true);setMessage("");
    try{
      const c=pushClient();
      let local=await c.status();guard();setDevice(local);
      if(mode==="disable"){
        await c.disable();guard();local=await c.status();guard();setDevice(local);
        try{
          const result=await c.request("DELETE",controller.signal);guard();setView(result);
          setMessage("Notifications disabled for this device.");
        }catch(e){if(alive())setMessage("Notifications stopped locally, but server revocation could not be confirmed. Retry Disable when connected.");}
        return;
      }
      let remote=await c.request("GET",controller.signal);guard();setView(remote);
      if(!remote.deliveryEnabled||local.registrationId&&local.registrationId!==remote.registrationId){
        if(local.registrationId){await c.disable();guard();setDevice(await c.status());}
        if(mode==="enable"&&!remote.deliveryEnabled)throw new Error("Enable scheduled coaching first.");
        if(mode!=="enable")return;
      }
      if(mode==="status")return;
      if(mode==="refresh"&&(!local.available||!local.registrationId||local.registrationId!==remote.registrationId))return;
      if(mode==="refresh"&&!local.authorized){
        await c.disable();guard();const removed=await c.request("DELETE",controller.signal);guard();setView(removed);setDevice(await c.status());return;
      }
      if(!local.available||!remote.configured||!remote.deliveryEnabled){
        if(mode==="enable")throw new Error("Apple push provisioning is not available yet.");return;
      }
      const token=await c.token(mode==="enable");guard();
      const result=await c.request("PUT",controller.signal,{action:mode==="enable"?"enable":"refresh",generation:remote.generation,deliveryRevision:remote.deliveryRevision,
        revision:remote.revision,registrationId:remote.registrationId,token,...(mode==="enable"?{consent:true}:{})});guard();
      if(!result.registrationId)throw new Error("The server did not confirm notification registration.");
      try{await c.confirm(result.registrationId);guard();}
      catch(e){
        // If consent cannot be committed to this device, revoke the newly
        // created registration where the account/session is still current.
        if(alive()){await c.request("DELETE",controller.signal).catch(()=>{});await c.disable().catch(()=>{});}
        throw e;
      }
      remote=result;setView(remote);const updated=await c.status();guard();setDevice(updated);
      if(mode==="enable")setMessage("Notifications registered for this iPhone. Delivery is best effort.");
    }catch(e){if(alive())setMessage(e instanceof Error?e.message:"Notifications could not be updated. Check the current status before retrying.");}
    finally{if(running.current===controller){running.current=null;if(alive())setBusy(false);}}
  },[native]);
  useEffect(()=>{
    running.current?.abort();running.current=null;setView(undefined);setDevice(undefined);setBusy(false);setMessage("");
    if(disabled||!native)return;
    void run("refresh");
    const refresh=()=>{if(document.visibilityState==="visible")void run("refresh");};
    window.addEventListener("trainkit-foreground",refresh);window.addEventListener("online",refresh);
    return()=>{running.current?.abort();running.current=null;window.removeEventListener("trainkit-foreground",refresh);window.removeEventListener("online",refresh);};
  },[disabled,native,deliveryGeneration,deliveryRevision,deliveryEnabled,run]);
  return {native,view:disabled?undefined:view,device:disabled?undefined:device,busy,message,enable:()=>void run("enable"),disable:()=>void run("disable"),refresh:()=>void run("refresh")};
}
export type CoachingPushController=ReturnType<typeof useCoachingPush>;
