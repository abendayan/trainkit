import {describe,it,expect,vi} from "vitest";
import {runManualHealthSync} from "./manualHealthSync";
import type {ManualSyncProgress} from "./manualHealthSync";

const deferred=<T>()=>{let resolve!:(v:T)=>void,reject!:(e:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
function setup(overrides:Partial<Parameters<typeof runManualHealthSync>[0]>={}){
  const values:ManualSyncProgress[]=[];
  const options={assertCurrent:()=>{},startNative:vi.fn(async()=>{}),retryDetails:vi.fn(),
    refreshSummary:vi.fn(async()=>{}),refreshCatalog:vi.fn(async()=>12),publish:(value:ManualSyncProgress)=>values.push(value),
    now:()=>new Date("2026-12-06T08:30:00Z"),...overrides};
  return {options,values};
}
describe("manual unified Apple Health sync",()=>{
  it("shows immediate activity, wakes detail retry and waits for actual summary and catalog responses",async()=>{
    const native=deferred<void>(),summary=deferred<void>(),catalog=deferred<number>();
    const {options,values}=setup({startNative:()=>native.promise,refreshSummary:()=>summary.promise,refreshCatalog:()=>catalog.promise});
    const check=runManualHealthSync(options);
    expect(values.at(-1)).toMatchObject({running:true,phase:"Requesting a fresh iPhone HealthKit check…"});
    expect(options.retryDetails).not.toHaveBeenCalled();
    native.resolve(undefined);await flush();
    expect(options.retryDetails).toHaveBeenCalledTimes(1);
    expect(values.at(-1)?.running).toBe(true);
    catalog.resolve(12);await flush();
    expect(values.at(-1)).toMatchObject({running:true,catalogCount:12});
    summary.resolve(undefined);const result=await check;
    expect(result).toMatchObject({running:false,catalogCount:12,issues:[]});
    expect(result.finishedAt).toBeTruthy();
    expect(result.phase).toContain("may continue syncing");
  });
  it("reports an empty catalog as a successful check, not a stalled request",async()=>{
    const {options}=setup({startNative:undefined,refreshCatalog:async()=>0});
    const result=await runManualHealthSync(options);
    expect(result).toMatchObject({running:false,catalogCount:0,issues:[]});
    expect(options.retryDetails).toHaveBeenCalledOnce();
  });
  it("checks existing account records even when the iPhone upload request fails",async()=>{
    const {options}=setup({startNative:async()=>{throw new Error("Health access unavailable");}});
    const result=await runManualHealthSync(options);
    expect(options.refreshSummary).toHaveBeenCalledOnce();
    expect(options.refreshCatalog).toHaveBeenCalledOnce();
    expect(result).toMatchObject({running:false,catalogCount:12,issues:["iPhone upload: Health access unavailable"]});
  });
  it("reports failed or timed-out refresh stages rather than claiming success",async()=>{
    const {options}=setup({refreshSummary:async()=>{throw new Error("History is still uploading");},refreshCatalog:async()=>{throw new Error("Network unavailable");}});
    const result=await runManualHealthSync(options);
    expect(result.issues).toEqual(expect.arrayContaining(["Summary download: History is still uploading","Recording catalog: Network unavailable"]));
    expect(result.running).toBe(false);
    expect(result.catalogCount).toBeUndefined();
    expect(result.phase).toContain("did not finish every stage");
  });
  it("fences completion after an account change",async()=>{
    const native=deferred<void>();let active=true;
    const {options,values}=setup({startNative:()=>native.promise,assertCurrent:()=>{if(!active)throw new Error("Account changed");}});
    const result=runManualHealthSync(options);
    const cancelled=expect(result).rejects.toThrow("Account changed");
    active=false;native.resolve(undefined);await cancelled;
    expect(values).toHaveLength(1);
    expect(options.refreshSummary).not.toHaveBeenCalled();
    expect(options.refreshCatalog).not.toHaveBeenCalled();
  });
});
