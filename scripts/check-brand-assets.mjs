import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
const root=new URL("../",import.meta.url);
const master="branding/trainkit-flow-1024.png",native="ios/Trainkit/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png",launch="ios/Trainkit/Assets.xcassets/BrandMark.imageset/BrandMark-512.png";
const paths=[
 [master,1024,"67ace5534efc220790184abff213a0d6572a65e92b733c952e38aeb308ddf513"],
 ["public/trainkit-flow-192.png",192,"3864adecd966b633404ce46f5f6c47732a18ce4d1e31641ffd7e6b51ddfc81d5"],
 ["public/trainkit-flow-512.png",512,"8f25df38845e00963d23cb0028dd438c2da010b27a3181796ad92604c7fbfb7c"],
 ["public/trainkit-flow-apple-touch-180.png",180,"a1f581f5525080bab1c86ae9507e0c317e400b2f47b089cb9b44402c5ee75d55"],
 ["public/trainkit-flow-favicon-48.png",48,"eddd402516968c4732339c82c4b8c25376156db0f05c6efff8a61f167eb9e30c"],
 ["public/trainkit-flow-maskable-512.png",512,"d2185a7e7ce017451662715c01f63559de379bf4a232b640033d586376a19289"]
];
const read=path=>readFileSync(new URL(path,root));
for(const [path,size,hash] of paths){
 const b=read(path);
 assert.equal(b.subarray(0,8).toString("hex"),"89504e470d0a1a0a",path);
 assert.equal(b.subarray(12,16).toString(),"IHDR",path);
 assert.equal(b.readUInt32BE(16),size,path);assert.equal(b.readUInt32BE(20),size,path);
 assert.equal(b[24],8,path+" bit depth");assert.equal(b[25],2,path+" must be opaque RGB, not RGBA");
 assert.equal(createHash("sha256").update(b).digest("hex"),hash,path+" differs from approved release artwork");
}
assert.deepEqual(read(native),read(master),"iOS icon must match master");
assert.deepEqual(read(launch),read("public/trainkit-flow-512.png"),"Native launch mark must match web artwork");
for(const [legacy,current] of [["icon-192.png","trainkit-flow-192.png"],["icon-512.png","trainkit-flow-512.png"],["apple-touch-icon.png","trainkit-flow-apple-touch-180.png"]])
 assert.deepEqual(read("public/"+legacy),read("public/"+current),"Older installed app alias must not retain the old icon");
const manifest=JSON.parse(read("public/manifest.webmanifest").toString());
assert.equal(manifest.theme_color,"#064b43");
assert.ok(manifest.icons.some(x=>x.src==="/trainkit-flow-maskable-512.png"&&x.purpose==="maskable"));
assert.ok(manifest.icons.some(x=>x.src==="/trainkit-flow-512.png"&&x.purpose==="any"));
for(const icon of manifest.icons)assert.ok(existsSync(new URL("public"+icon.src,root)),icon.src);
const html=read("index.html").toString();assert.ok(html.includes("/trainkit-flow-favicon-48.png"));assert.ok(html.includes("/trainkit-flow-apple-touch-180.png"));
assert.ok(read("src/components/Primitives.tsx").toString().includes('src="/trainkit-flow-192.png"'));
if(process.argv.includes("--dist")){
 for(const [path] of paths.filter(([path])=>path.startsWith("public/")))assert.deepEqual(read(path.replace("public/","dist/")),read(path),"Vite must copy exact release assets");
 const sw=read("dist/sw.js").toString();assert.ok(sw.includes("/trainkit-flow-192.png")&&sw.includes("/trainkit-flow-maskable-512.png"));
 assert.ok(!sw.includes("__BUILD__")&&!sw.includes("__ASSET_MANIFEST__"));
}
console.log("Trainkit Flow artwork, opaque dimensions, aliases, native and web install assets verified.");
