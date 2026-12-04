import { cp, mkdir, rm, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
await access(path.join(root,'dist/index.html'));
const destination=path.join(root,'ios/Trainkit/Web');
await rm(destination,{recursive:true,force:true});
await mkdir(destination,{recursive:true});
await cp(path.join(root,'dist'),destination,{recursive:true});
// The native bundle is its own offline shell. A browser service worker could retain
// stale JS across App Store updates, so never bundle/register one in the companion.
await rm(path.join(destination,'sw.js'),{force:true});
const result=spawnSync('xcodegen',['generate','--spec',path.join(root,'ios/project.yml')],{cwd:path.join(root,'ios'),stdio:'inherit'});
if (result.status !== 0) throw new Error('Install XcodeGen, then rerun node scripts/prepare-ios.mjs.');
console.log('Native iOS project generated. Open ios/Trainkit.xcodeproj; set your own bundle ID and signing team for a device.');
