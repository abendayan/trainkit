// Exercise the exact API entry points with the production Node ESM resolver.
 // Vitest/Vite resolve extensionless TypeScript imports that deployed Node may reject.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import health from "../api/health.js";
import tracks from "../api/workout-tracks.ts";
import coaching from "../api/coaching-state.js";
import delivery from "../api/coaching-delivery.js";
import cron from "../api/coaching-cron.js";
import push from "../api/coaching-push.js";

const origin="http://127.0.0.1:43127";
const server=createServer(async(req,res)=>{
  try {
    await (req.url?.startsWith("/api/coaching-push")?push:req.url?.startsWith("/api/coaching-cron")?cron:req.url?.startsWith("/api/coaching-delivery")?delivery:req.url?.startsWith("/api/coaching-state")?coaching:req.url?.startsWith("/api/workout-tracks")?tracks:health)(req,res);
  }catch(error){console.error("API smoke request failed:",error?.name);res.writeHead(500);res.end();}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
try{
  const base="http://127.0.0.1:"+server.address().port;
  for(const path of ["/api/health","/api/workout-tracks","/api/coaching-state","/api/coaching-delivery","/api/coaching-push"]){
    const preflight=await fetch(base+path,{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,content-type"}});
    assert.equal(preflight.status,204,path+" must load and accept native preflight");
    assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
    assert.match(preflight.headers.get("access-control-allow-headers")??"",/authorization/i);
    assert.match(preflight.headers.get("access-control-allow-methods")??"",path.startsWith("/api/coaching-")?/PUT/:/POST/);
    const rejected=await fetch(base+path,{method:"OPTIONS",headers:{Origin:"https://untrusted.example"}});
    assert.equal(rejected.status,403);
    const denied=await fetch(base+path,{headers:{Origin:origin}});
    // No credentials are supplied. A configured function denies access; a
    // credential-free CI environment reports configuration unavailable.
    assert.ok([401,503].includes(denied.status),path+" must respond through the authentication layer");
    assert.equal(denied.headers.get("access-control-allow-origin"),origin);
    assert.equal(typeof (await denied.json()).error,"string");
  }
  const rejectedCron=await fetch(base+"/api/coaching-cron");
  assert.ok([401,503].includes(rejectedCron.status));
  console.log("Node ESM Health and coaching API smoke checks passed.");
}finally{await new Promise(resolve=>server.close(resolve));}
