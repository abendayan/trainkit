import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import type {IncomingMessage,ServerResponse} from "node:http";
import {createCoachingStateHandler} from "../../api/coaching-state.js";
import {createDeliveryHandler} from "../../api/coaching-delivery.js";
import {createCoachingCron,authorizedCron} from "../../api/coaching-cron.js";
import {AppAuthError} from "../../api/auth-session.js";
import {captureCoachingState} from "../features/connections/coachingState";
import {initialState} from "./storage";
import {buildScheduledReviews} from "../coaching/scheduledReview";
const secret="x".repeat(48);
const snapshot=captureCoachingState(initialState());
const settings={timezone:"Asia/Jerusalem",morning:"00:00",evening:null,weekly:null,postWorkout:false,includeHealth:false};
function fixture(){
  const entries=new Map<string,{text:string,etag:string}>();let rev=0;
  const store={get:vi.fn(async(path:string)=>{
    const e=entries.get(path);return e?{statusCode:200,blob:{size:Buffer.byteLength(e.text),etag:e.etag},stream:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(e.text));c.close();}})}:null;
  }),put:vi.fn(async(path:string,text:string,o:{ifMatch?:string,allowOverwrite?:boolean})=>{
    const old=entries.get(path);if(old&&(!o.allowOverwrite||o.ifMatch!==old.etag)||!old&&o.ifMatch)throw new Error("already exists");
    entries.set(path,{text,etag:String(++rev)});return {};
  }),list:vi.fn(async({prefix}:{prefix:string})=>({blobs:[...entries.keys()].filter(p=>p.startsWith(prefix)).map(pathname=>({pathname})),hasMore:false}))};
  const auth=async(req:IncomingMessage)=>{const userId=req.headers.authorization;if(!userId||!["a","b"].includes(userId))throw new AppAuthError(401,"Sign in.");return {userId,email:userId+"@example.com"};};
  const coaching=createCoachingStateHandler(store as unknown as Parameters<typeof createCoachingStateHandler>[0],auth);
  const delivery=createDeliveryHandler(store as unknown as Parameters<typeof createDeliveryHandler>[0],auth);
  const cron=createCoachingCron(store as unknown as Parameters<typeof createCoachingCron>[0],async(s,d,h,now)=>buildScheduledReviews(s,d,h,now));
  async function req(which:"coaching"|"delivery"|"cron",method:string,body?:unknown,user="a",origin?:string){
    let status=0,result="";
    const request={method,body,url:"/api/"+which,headers:{authorization:user,...(origin?{origin}:{})}};
    const res={setHeader(){},writeHead(code:number){status=code;},end(v?:string){result=v??"";}};
    await ({coaching,delivery,cron}[which])(request as unknown as IncomingMessage,res as unknown as ServerResponse);
    return {status,data:result?JSON.parse(result):null};
  }
  return {req,entries,store};
}
beforeEach(()=>{vi.stubEnv("BLOB_READ_WRITE_TOKEN","test");vi.stubEnv("CRON_SECRET",secret);vi.stubEnv("NODE_ENV","production");});
afterEach(()=>vi.unstubAllEnvs());
describe("scheduled delivery API and cron",()=>{
  it("requires separate consent, verified account, existing coaching generation and configured secret",async()=>{
    const {req}=fixture();
    expect((await req("delivery","GET",undefined,"")).status).toBe(401);
    expect((await req("delivery","GET",undefined,"a","https://untrusted.example")).status).toBe(403);
    const c=(await req("coaching","PUT",{generation:null,revision:null,action:"enable",snapshot})).data;
    const body={generation:c.generation,revision:null,settings,consent:true};
    expect((await req("delivery","PUT",{...body,consent:false})).status).toBe(400);
    vi.stubEnv("CRON_SECRET","");expect((await req("delivery","PUT",body)).status).toBe(503);
    vi.stubEnv("CRON_SECRET",secret);
    expect((await req("delivery","PUT",body)).status).toBe(200);
    expect((await req("delivery","GET",undefined,"b")).data.settings).toBeNull();
    expect((await req("coaching","GET")).data.delivery).toBeUndefined();
  });
  it("cron rejects unauthenticated requests, persists one review per slot and preserves settings on coaching updates",async()=>{
    const {req,store}=fixture();
    expect(authorizedCron("Bearer "+secret,secret)).toBe(true);
    expect(authorizedCron("Bearer "+secret+"x",secret)).toBe(false);
    expect((await req("cron","GET",undefined,"no")).status).toBe(401);expect(store.list).not.toHaveBeenCalled();
    const c=(await req("coaching","PUT",{generation:null,revision:null,action:"enable",snapshot})).data;
    const d=(await req("delivery","PUT",{generation:c.generation,revision:null,settings,consent:true})).data;
    expect((await req("cron","GET",undefined,"Bearer "+secret)).status).toBe(200);
    expect((await req("delivery","GET")).data.entries).toHaveLength(1);
    expect((await req("cron","GET",undefined,"Bearer "+secret)).status).toBe(200);
    expect((await req("delivery","GET")).data.entries).toHaveLength(1);
    const changed=await req("coaching","PUT",{generation:c.generation,revision:c.revision,action:"replace",snapshot});
    expect(changed.status).toBe(200);expect((await req("delivery","GET")).data.revision).toBe(d.revision);
    const deleted=await req("delivery","DELETE",{generation:c.generation,revision:d.revision});
    expect(deleted.data.entries).toEqual([]);expect(deleted.data.settings).toBeNull();
    expect((await req("delivery","PUT",{generation:c.generation,revision:null,settings,consent:true})).status).toBe(409);
  });
  it("deleting coaching data also atomically removes the delivery inbox and fences old settings",async()=>{
    const {req}=fixture();
    const c=(await req("coaching","PUT",{generation:null,revision:null,action:"enable",snapshot})).data;
    const d=(await req("delivery","PUT",{generation:c.generation,revision:null,settings,consent:true})).data;
    expect((await req("coaching","DELETE",{generation:c.generation,revision:c.revision})).status).toBe(200);
    const v=(await req("delivery","GET")).data;expect(v.cloudEnabled).toBe(false);expect(v.entries).toEqual([]);expect(v.settings).toBeNull();
    expect((await req("delivery","PUT",{generation:c.generation,revision:d.revision,settings,consent:true})).status).toBe(409);
  });
});
