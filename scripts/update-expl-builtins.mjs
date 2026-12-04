// Regenerate the local EXPL snapshot. Network is used only by this script.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const base = 'https://www.expl.space/resources/';
const read = async file => {
  if (!/^[\w-]+\.json$/.test(file)) throw new Error(`Invalid filename: ${file}`);
  const response = await fetch(base + file);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const text = await response.text();
  return { data: JSON.parse(text.replace(/^\uFEFF/, '')), sha256: createHash('sha256').update(text).digest('hex') };
};
const index = await read('plans.json');
if (!Array.isArray(index.data.plans) || index.data.plans.length !== 34) throw new Error('Unexpected catalog; review before updating');
const plans = await Promise.all(index.data.plans.map(async ({name,file}) => {
  const {data,sha256} = await read(file);
  if (!Array.isArray(data.workouts) || !data.workouts.every(w => typeof w.description === 'string' && typeof w.totalDistance === 'number' && Number.isFinite(w.totalDistance))) throw new Error(`Unexpected workout data in ${file}`);
  return {name,file,sha256,workouts:data.workouts.map(w => ({description:w.description.trim(),totalDistance:w.totalDistance}))};
}));
const output = {source:base+'plans.json',retrievedAt:new Date().toISOString().slice(0,10),catalogSha256:index.sha256,plans};
await writeFile(new URL('../src/data/expl-builtins.json', import.meta.url), JSON.stringify(output));
console.log(`Saved ${plans.length} plans and ${plans.reduce((n,p)=>n+p.workouts.length,0)} days.`);
