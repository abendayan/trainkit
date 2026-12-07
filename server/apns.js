import {createPrivateKey,sign,createHash} from "node:crypto";
import {connect} from "node:http2";
import {createClerkClient} from "@clerk/backend";
import {validPushToken} from "./coaching-push-state.js";
import {boundedJson,coachingConflict} from "./coaching-store.js";
const TOPIC="app.trainkit.companion";
const hash=(/** @type {string} */ s)=>createHash("sha256").update(s).digest("hex");
export function pushConfigured(){
  if(!/^[A-Z0-9]{10}$/.test(process.env.APNS_TEAM_ID??"")||!/^[A-Z0-9]{10}$/.test(process.env.APNS_KEY_ID??"")||!process.env.APNS_PRIVATE_KEY_BASE64)return false;
  try{
    const key=createPrivateKey(Buffer.from(process.env.APNS_PRIVATE_KEY_BASE64,"base64"));
    return key.asymmetricKeyType==="ec"&&key.asymmetricKeyDetails?.namedCurve==="prime256v1";
  }catch{return false;}
}
let cached=/** @type {{identity:string,at:number,token:string}|undefined} */(undefined);
export function providerToken(now=new Date()){
  if(!pushConfigured())throw new Error("APNs is not configured");
  const team=process.env.APNS_TEAM_ID??"",kid=process.env.APNS_KEY_ID??"",material=process.env.APNS_PRIVATE_KEY_BASE64??"";
  const identity=hash(team+":"+kid+":"+material),at=Math.floor(now.getTime()/1000);
  if(cached?.identity===identity&&at>=cached.at&&at-cached.at<40*60)return cached.token;
  const key=createPrivateKey(Buffer.from(material,"base64"));
  if(key.asymmetricKeyType!=="ec"||key.asymmetricKeyDetails?.namedCurve!=="prime256v1")throw new Error("Invalid APNs key");
  const head=Buffer.from(JSON.stringify({alg:"ES256",kid})).toString("base64url");
  const payload=Buffer.from(JSON.stringify({iss:team,iat:at})).toString("base64url");
  const unsigned=head+"."+payload;
  const signature=sign("sha256",Buffer.from(unsigned),{key,dsaEncoding:"ieee-p1363"}).toString("base64url");
  const token=unsigned+"."+signature;cached={identity,at,token};return token;
}
/** No athlete, account, workout, review ID or health context is sent to Apple. */
export const pushPayload=()=>JSON.stringify({aps:{alert:{title:"Trainkit",body:"A new coaching review is available."},sound:"default"}});
/** @param {string} token @returns {Promise<"accepted"|"invalid-token"|"failed">} */
export async function sendCoachingPush(token){
  if(!validPushToken(token)||!pushConfigured())return "failed";
  let jwt;
  try{jwt=providerToken();}catch{return "failed";}
  return new Promise(resolve=>{
    let done=false,status=0,text="";
    const client=connect("https://api.push.apple.com",{settings:{enablePush:false}});
    /** @param {"accepted"|"invalid-token"|"failed"} result */
    const finish=result=>{if(done)return;done=true;clearTimeout(timer);client.destroy();resolve(result);};
    const timer=setTimeout(()=>finish("failed"),8000);
    client.on("error",()=>finish("failed"));
    try{
      const request=client.request({":method":"POST",":path":"/3/device/"+token,authorization:"bearer "+jwt,
        "apns-topic":TOPIC,"apns-push-type":"alert","apns-priority":"5","apns-expiration":"0","apns-collapse-id":"trainkit-coaching-review","content-type":"application/json"});
      request.on("response",headers=>{status=Number(headers[":status"]??0);});
      request.setEncoding("utf8");request.on("data",chunk=>{if(text.length<4096)text+=chunk;});
      request.on("error",()=>finish("failed"));
      request.on("end",()=>{
        if(status===200){finish("accepted");return;}
        let reason="";try{reason=JSON.parse(text).reason;}catch{}
        finish(status===410||status===400&&(reason==="BadDeviceToken"||reason==="DeviceTokenNotForTopic")?"invalid-token":"failed");
      });
      request.end(pushPayload());
    }catch{finish("failed");}
  });
}
/** A provider-side check prevents delivery to ended/revoked/expired sessions.
 * Fail closed on Clerk errors. Only session metadata is checked.
 * @param {string} scope @param {string} sessionId @param {Date} now */
export async function activePushSession(scope,sessionId,now){
  if(!process.env.CLERK_SECRET_KEY)return false;
  try{
    const client=createClerkClient({secretKey:process.env.CLERK_SECRET_KEY});
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    try{
      const session=await Promise.race([client.sessions.getSession(sessionId),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4000);})]);
      return !!session&&typeof session==="object"&&"status" in session&&session.status==="active"&&"userId" in session&&typeof session.userId==="string"&&hash(session.userId)===scope&&"expireAt" in session&&typeof session.expireAt==="number"&&session.expireAt>now.getTime();
    }finally{if(timer!==undefined)clearTimeout(timer);}
  }catch{return false;}
}
/** A hashed token-owner binding fences account/device switches. The mapping
 * contains no raw token, account ID or review. The account blob holds the
 * actual token; disabling delivery/deleting coaching removes it there.
 * @param {string} token */
const ownerPath=token=>"coaching/push-owners/"+hash(token)+".json";
/** @param {string} scope @param {string} sessionId @param {string} id */
const binding=(scope,sessionId,id)=>hash(scope+":"+sessionId+":"+id);
/** @param {{get:typeof import("@vercel/blob").get}} store @param {string} token */
async function readOwner(store,token){
  const r=await store.get(ownerPath(token),{access:"private",useCache:false,headers:{"Accept-Encoding":"identity"}});
  if(!r)return {owner:null,etag:null};
  if(r.statusCode!==200||r.blob.size>1024){if(r.statusCode===200)await r.stream.cancel().catch(()=>{});throw new Error("Invalid push owner");}
  const o=await boundedJson(r.stream,1024);
  if(!o||typeof o.owner!=="string"||!/^[a-f0-9]{64}$/.test(o.owner)||typeof r.blob.etag!=="string")throw new Error("Invalid push owner");
  return {owner:o.owner,etag:r.blob.etag};
}
/** @param {{get:typeof import("@vercel/blob").get}} store @param {string} scope @param {import("./coaching-push-state.js").PushDevice} device */
export async function ownsPushToken(store,scope,device){
  const o=await readOwner(store,device.token);
  return o.owner===binding(scope,device.sessionId,device.id);
}
/** @param {{get:typeof import("@vercel/blob").get,put:typeof import("@vercel/blob").put}} store @param {string} scope @param {import("./coaching-push-state.js").PushDevice} device @param {boolean} explicit */
export async function bindPushToken(store,scope,device,explicit){
  const o=await readOwner(store,device.token),owner=binding(scope,device.sessionId,device.id);
  if(o.owner===owner)return true;
  if(o.owner&&!explicit)return false;
  try{await store.put(ownerPath(device.token),JSON.stringify({owner}),{access:"private",addRandomSuffix:false,contentType:"application/json",...(o.etag?{allowOverwrite:true,ifMatch:o.etag}:{allowOverwrite:false})});return true;}
  catch(e){if(coachingConflict(e))return false;throw e;}
}
