/** Manual refresh coordinates the existing owners; never creates a second
 * reader or uploads data outside the already granted permission scope. */
export interface ManualSyncProgress {
  startedAt:string;
  finishedAt?:string;
  running:boolean;
  phase:string;
  catalogCount?:number;
  issues:string[];
}
type Options={
  assertCurrent:()=>void;
  startNative?:()=>Promise<void>;
  retryDetails:()=>void;
  refreshSummary:()=>Promise<void>;
  refreshCatalog:()=>Promise<number>;
  publish:(value:ManualSyncProgress)=>void;
  now?:()=>Date;
};
const reason=(e:unknown)=>e instanceof Error?e.message:"Request could not finish.";
export async function runManualHealthSync(o:Options):Promise<ManualSyncProgress>{
  const now=o.now??(()=>new Date());
  let value:ManualSyncProgress={startedAt:now().toISOString(),running:true,phase:o.startNative?"Requesting a fresh iPhone HealthKit check…":"Requesting a fresh account sync…",issues:[]};
  const update=(patch:Partial<ManualSyncProgress>)=>{
    o.assertCurrent();value={...value,...patch};o.publish(value);
  };
  const issue=(label:string,error:unknown)=>update({issues:[...value.issues,label+": "+reason(error)]});
  update({});
  if(o.startNative){
    try{await o.startNative();o.assertCurrent();}
    catch(e){issue("iPhone upload",e);}
  }
  update({phase:"Refreshing workout summaries and checking detailed recording storage…"});
  try{o.retryDetails();}catch(e){issue("Detailed read retry",e);}
  // Both existing queues may make independent progress. A failed native
  // upload must not prevent checking records that are already on the server.
  const summary=async()=>{
    try{await o.refreshSummary();o.assertCurrent();return true;}
    catch(e){issue("Summary download",e);return false;}
  };
  const catalog=async()=>{
    try{const count=await o.refreshCatalog();update({catalogCount:count});return true;}
    catch(e){issue("Recording catalog",e);return false;}
  };
  const [summaries,recordings]=await Promise.all([summary(),catalog()]);
  update({running:false,finishedAt:now().toISOString(),phase:summaries&&recordings?
    "Workout summaries refreshed and recording catalog checked. New or pending detailed recordings may continue syncing.":
    "The sync check did not finish every stage. Review the items below and retry if needed."});
  return value;
}
