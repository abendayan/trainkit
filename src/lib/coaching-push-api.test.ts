import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {generateKeyPairSync,verify} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {createCoachingStateHandler} from "../../api/coaching-state.js";
import {createDeliveryHandler} from "../../api/coaching-delivery.js";
import {createPushHandler} from "../../api/coaching-push.js";
import {AppAuthError} from "../../api/auth-session.js";
import {coachingAccountPath,loadCoaching,saveCoaching} from "../../server/coaching-store.js";
import {appendDeliveryEntries} from "../../server/coaching-delivery.js";
import {dispatchCoachingPush} from "../../server/coaching-push-dispatch.js";
import {providerToken,pushConfigured,pushPayload,ownsPushToken} from "../../server/apns.js";
import {captureCoachingState} from "../features/connections/coachingState";
import {initialState} from "./storage";
const snapshot=captureCoachingState(initialState());
const settings={timezone:"Asia/Jerusalem",morning:"00:00",evening:null,weekly:null,postWorkout:false,includeHealth:false};
const token="ab".repeat(32),token2="cd".repeat(32);
function fixture(){
  const entries=new Map<string,{text:string,etag:string}>();let seq=0;
  const store={get:vi.fn(async(path:string)=>{
    const e=entries.get(path);return e?{statusCode:200,blob:{size:Buffer.byteLength(e.text),etag:e.etag},stream:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(e.text));c.close();}})}:null;
  }),put:vi.fn(async(path:string,text:string,o:{ifMatch?:string;allowOverwrite?:boolean})=>{
    const old=entries.get(path);if(old&&(!o.allowOverwrite||o.ifMatch!==old.etag)||!old&&o.ifMatch)throw new Error("already exists");
    entries.set(path,{text,etag:String(++seq)});return {};
  })};
  const typedStore=store as unknown as Parameters<typeof createPushHandler>[0];
  const auth=async(req:IncomingMessage)=>{
    const id=req.headers.authorization;
    if(!id||!["a","b","a2"].includes(id))throw new AppAuthError(401,"Sign in.");
    const userId=id==="a2"?"a":id;
    return {userId,email:userId+"@example.com",sessionId:"sess_"+id};
  };
  const handlers={coaching:createCoachingStateHandler(typedStore,auth),delivery:createDeliveryHandler(typedStore,auth),push:createPushHandler(typedStore,auth,()=>true)};
  async function req(which:keyof typeof handlers,method:string,body?:unknown,user="a",origin?:string){
    let status=0,result="";
    const request={method,body,url:"/api/"+which,headers:{authorization:user,...(origin?{origin}:{})}};
    const res={setHeader(){},writeHead(code:number){status=code;},end(v?:string){result=v??"";}};
    await handlers[which](request as unknown as IncomingMessage,res as unknown as ServerResponse);
    return {status,data:result?JSON.parse(result):null};
  }
  async function setup(user="a"){
    const c=await req("coaching","PUT",{generation:null,revision:null,action:"enable",snapshot},user);expect(c.status).toBe(200);
    const d=await req("delivery","PUT",{generation:c.data.generation,revision:null,settings,consent:true},user);expect(d.status).toBe(200);
    return c.data;
  }
  async function enable(user="a",value=token){
    const v=(await req("push","GET",undefined,user)).data;
    const body={action:"enable",generation:v.generation,deliveryRevision:v.deliveryRevision,revision:v.revision,registrationId:v.registrationId,token:value,consent:true};
    const result=await req("push","PUT",body,user);expect(result.status).toBe(200);return {view:result.data,body};
  }
  async function addReview(user="a",kind:"morning"|"evening"="morning",at=new Date(Date.now()+1000)){
    const path=coachingAccountPath(user),loaded=await loadCoaching(typedStore,path);
    const date=at.toISOString().slice(0,10),createdAt=at.toISOString();
    const next=appendDeliveryEntries(loaded.delivery!,[{id:kind+":"+date,kind,date,createdAt,sourceRevision:loaded.state.revision,sourceUpdatedAt:loaded.state.updatedAt,title:"Private review",lines:["Sensitive training content"]}],date);
    await saveCoaching(typedStore,path,loaded.state,loaded.etag,next);return at;
  }
  const send=vi.fn(async(_token:string)=>"accepted" as const);
  const deps={configured:()=>true,active:vi.fn(async()=>true),send,owns:ownsPushToken};
  return {req,entries,setup,enable,addReview,send,deps,store:typedStore};
}
beforeEach(()=>{vi.stubEnv("BLOB_READ_WRITE_TOKEN","test");vi.stubEnv("CRON_SECRET","x".repeat(48));vi.stubEnv("NODE_ENV","production");});
afterEach(()=>vi.unstubAllEnvs());
describe("native coaching notification registration",()=>{
  it("requires consent, a verified session, active delivery and a fresh revision; never returns raw tokens",async()=>{
    const f=fixture();
    expect((await f.req("push","GET",undefined,"")).status).toBe(401);
    expect((await f.req("push","GET",undefined,"a","https://untrusted.example")).status).toBe(403);
    await f.setup();
    const v=(await f.req("push","GET")).data;
    const body={action:"enable",generation:v.generation,deliveryRevision:v.deliveryRevision,revision:v.revision,registrationId:null,token,consent:false};
    expect((await f.req("push","PUT",body)).status).toBe(409);
    expect((await f.req("push","PUT",{...body,consent:true,token:"bad"})).status).toBe(400);
    const e=await f.enable();
    expect(e.view.registrationId).toBeTruthy();expect(JSON.stringify(e.view)).not.toContain(token);
    expect((await f.req("push","GET",undefined,"a2")).data.registrationId).toBeNull();
    expect((await f.req("push","PUT",e.body)).status).toBe(409);
    expect(JSON.stringify((await f.req("delivery","GET")).data)).not.toContain(token);
    expect(JSON.stringify((await f.req("coaching","GET")).data)).not.toContain(token);
  });
  it("claims a new batch once even across concurrent sweeps and skips earlier reviews",async()=>{
    const f=fixture();await f.setup();
    await f.addReview("a","morning",new Date(Date.now()-1000));await f.enable();
    const path=coachingAccountPath("a");
    expect((await dispatchCoachingPush(f.store,path,new Date(),f.deps)).claimed).toBe(0);
    const now=await f.addReview("a","evening");
    await Promise.all([dispatchCoachingPush(f.store,path,now,f.deps),dispatchCoachingPush(f.store,path,now,f.deps)]);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect((await f.req("push","GET")).data.lastAttempt.status).toBe("accepted");
    expect((await dispatchCoachingPush(f.store,path,now,f.deps)).claimed).toBe(0);
    expect((await f.req("delivery","GET")).data.entries).toHaveLength(2);
  });
  it("fences a token rebound to a different account, ended sessions and explicit revocation",async()=>{
    const f=fixture();await f.setup("a");const original=await f.enable("a");await f.setup("b");await f.enable("b");
    const now=await f.addReview("a");
    await dispatchCoachingPush(f.store,coachingAccountPath("a"),now,f.deps);
    expect(f.send).not.toHaveBeenCalled();
    const a=(await f.req("push","GET",undefined,"a")).data;
    expect((await f.req("push","PUT",{action:"refresh",generation:a.generation,deliveryRevision:a.deliveryRevision,revision:a.revision,registrationId:a.registrationId,token},"a")).status).toBe(409);
    const when=await f.addReview("b");
    f.deps.active.mockResolvedValue(false);
    await dispatchCoachingPush(f.store,coachingAccountPath("b"),when,f.deps);
    expect(f.send).not.toHaveBeenCalled();
    expect((await f.req("push","DELETE",undefined,"a")).data.registrationId).toBeNull();
    expect((await f.req("push","PUT",original.body,"a")).status).toBe(409);
  });
  it("removes invalid tokens and deletes active registrations with delivery or cloud deletion",async()=>{
    const f=fixture();const c=await f.setup();await f.enable();
    const now=await f.addReview();
    await dispatchCoachingPush(f.store,coachingAccountPath("a"),now,{...f.deps,send:async()=>"invalid-token"});
    expect((await f.req("push","GET")).data.registrationId).toBeNull();
    await f.enable("a",token2);
    const d=(await f.req("delivery","GET")).data;
    expect((await f.req("delivery","DELETE",{generation:c.generation,revision:d.revision})).status).toBe(200);
    expect((await f.req("push","GET")).data.registrationId).toBeNull();
    expect((await f.req("coaching","DELETE",{generation:c.generation,revision:c.revision})).status).toBe(200);
    const account=await loadCoaching(f.store,coachingAccountPath("a"));expect(account.delivery).toBeUndefined();
    expect(JSON.stringify(account)).not.toContain(token2);
  });
});
describe("APNs provider contract",()=>{
  it("signs a short-lived ES256 provider JWT and emits a constant generic payload",()=>{
    const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
    vi.stubEnv("APNS_TEAM_ID","ABCDEFGHIJ");vi.stubEnv("APNS_KEY_ID","0123456789");
    vi.stubEnv("APNS_PRIVATE_KEY_BASE64",Buffer.from(privateKey.export({type:"pkcs8",format:"pem"})).toString("base64"));
    const now=new Date("2026-12-07T08:00:00.000Z");
    expect(pushConfigured()).toBe(true);
    const jwt=providerToken(now),[h,p,s]=jwt.split(".");
    expect(JSON.parse(Buffer.from(h,"base64url").toString())).toEqual({alg:"ES256",kid:"0123456789"});
    expect(JSON.parse(Buffer.from(p,"base64url").toString())).toEqual({iss:"ABCDEFGHIJ",iat:Math.floor(now.getTime()/1000)});
    expect(verify("sha256",Buffer.from(h+"."+p),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(s,"base64url"))).toBe(true);
    expect(providerToken(new Date(now.getTime()+60000))).toBe(jwt);
    expect(providerToken(new Date(now.getTime()+41*60000))).not.toBe(jwt);
    expect(JSON.parse(pushPayload())).toEqual({aps:{alert:{title:"Trainkit",body:"A new coaching review is available."},sound:"default"}});
    vi.stubEnv("APNS_PRIVATE_KEY_BASE64","not-a-key");expect(pushConfigured()).toBe(false);
  });
});
