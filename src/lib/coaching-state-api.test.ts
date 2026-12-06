import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import type {IncomingMessage,ServerResponse} from "node:http";
import {createCoachingStateHandler} from "../../api/coaching-state.js";
import {AppAuthError} from "../../api/auth-session.js";
import {captureCoachingState} from "../features/connections/coachingState";
import {initialState} from "./storage";
const snapshot=captureCoachingState(initialState());
function fixture(){
  const entries=new Map<string,{text:string;etag:string}>();let revision=0;
  const store={get:vi.fn(async(path:string)=>{
    const e=entries.get(path);if(!e)return null;
    return {statusCode:200,blob:{size:Buffer.byteLength(e.text),etag:e.etag},stream:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(e.text));c.close();}})};
  }),put:vi.fn(async(path:string,text:string,options:{ifMatch?:string;allowOverwrite?:boolean})=>{
    const old=entries.get(path);
    if(old&&(!options.allowOverwrite||options.ifMatch!==old.etag)||!old&&options.ifMatch)throw new Error("already exists");
    entries.set(path,{text,etag:String(++revision)});return {};
  })};
  const handler=createCoachingStateHandler(store as unknown as Parameters<typeof createCoachingStateHandler>[0],async req=>{
    const userId=req.headers.authorization;if(!userId||!["a","b"].includes(userId))throw new AppAuthError(401,"Sign in.");
    return {userId,email:userId+"@example.com"};
  });
  async function request(method:string,body?:unknown,user="a",origin?:string){
    let status=0,result="";
    const req={method,body,url:"/api/coaching-state",headers:{authorization:user,...(origin?{origin}:{})}};
    const res={setHeader(){},writeHead(code:number){status=code;},end(value?:string){result=value??"";}};
    await handler(req as unknown as IncomingMessage,res as unknown as ServerResponse);
    return {status,data:result?JSON.parse(result):null};
  }
  return {request,entries,store};
}
beforeEach(()=>{vi.stubEnv("BLOB_READ_WRITE_TOKEN","test");vi.stubEnv("NODE_ENV","production");});
afterEach(()=>vi.unstubAllEnvs());
describe("coaching state API",()=>{
  it("requires account auth, rejects foreign origins and never creates a snapshot on read",async()=>{
    const {request,store}=fixture();
    expect((await request("GET",undefined,"")).status).toBe(401);
    expect((await request("GET",undefined,"a","https://untrusted.example")).status).toBe(403);
    expect((await request("GET")).data.enabled).toBe(false);expect(store.put).not.toHaveBeenCalled();
  });
  it("isolates accounts and rejects stale writes, malformed snapshots and disabled replace",async()=>{
    const {request}=fixture();
    const enable={generation:null,revision:null,action:"enable",snapshot};
    expect((await request("PUT",{...enable,action:"replace"})).status).toBe(409);
    expect((await request("PUT",{...enable,snapshot:{...snapshot,connections:{}}})).status).toBe(400);
    expect((await request("PUT",{...enable,snapshot:{...snapshot,athlete:{...snapshot.athlete,track:{points:[]}}}})).status).toBe(400);
    const created=await request("PUT",enable);expect(created.status).toBe(200);
    expect((await request("GET",undefined,"b")).data.snapshot).toBeNull();
    const change={generation:created.data.generation,revision:created.data.revision,action:"replace",snapshot:{...snapshot,checkIns:[{date:"2026-12-06",fatigue:2,soreness:2,stress:2}]}};
    const newer=await request("PUT",change);expect(newer.status).toBe(200);expect((await request("PUT",change)).status).toBe(409);
    expect((await request("DELETE",{generation:created.data.generation,revision:created.data.revision})).status).toBe(409);
    expect((await request("GET")).data.revision).toBe(newer.data.revision);
  });
  it("rotates generation on delete and prevents stale resurrection",async()=>{
    const {request}=fixture();const created=(await request("PUT",{generation:null,revision:null,action:"enable",snapshot})).data;
    const old={generation:created.generation,revision:created.revision};
    const removed=(await request("DELETE",old)).data;
    expect(removed.enabled).toBe(false);expect(removed.snapshot).toBeNull();expect(removed.generation).not.toBe(old.generation);
    expect((await request("PUT",{...old,action:"replace",snapshot})).status).toBe(409);
    const fresh=await request("PUT",{generation:removed.generation,revision:removed.revision,action:"enable",snapshot});
    expect(fresh.status).toBe(200);expect(fresh.data.generation).not.toBe(removed.generation);
  });
  it("allows only one concurrent writer against a revision",async()=>{
    const {request}=fixture();const old=(await request("PUT",{generation:null,revision:null,action:"enable",snapshot})).data;
    const body={generation:old.generation,revision:old.revision,action:"replace",snapshot};
    const results=await Promise.all([request("PUT",body),request("PUT",body)]);
    expect(results.map(x=>x.status).sort()).toEqual([200,409]);
  });
});
