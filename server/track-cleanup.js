/** Private detail-object lifecycle. Queue only server-generated relative paths,
 * never a client-provided Blob pathname. Retired prefixes cannot be reused. */
const id="[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const safe=new RegExp("^"+id+"/(?:"+id+"/(?:"+id+"/(?:"+id+"\\.gz\\.b64)?)?)?$");
const limit=100000;
/** @param {import("./health-state.js").HealthState} state */
export const trackCleanupPending=state=>!!state.trackCleanup?.length;
/** @param {import("./health-state.js").HealthState} state @param {string[]} paths */
export function queueTrackCleanup(state,paths){
  const combined=[...new Set([...(state.trackCleanup??[]),...paths])];
  if(combined.length>limit||combined.some(p=>!safe.test(p)))throw new Error("Invalid detailed cleanup queue");
  // A retired ancestor prefix supersedes all of its descendant entries.
  const prefixes=new Set(combined.filter(p=>p.endsWith("/")));
  state.trackCleanup=combined.filter(p=>{
    const parts=p.split("/");
    for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join("/")+"/";if(parent!==p&&prefixes.has(parent))return false;}
    return true;
  });
}
/** Draining is safe after a successful commit, or before the next CAS write.
 * A failure retains the queue in the durable snapshot for retry.
 * @param {{list?:typeof import("@vercel/blob").list,del?:typeof import("@vercel/blob").del}} store
 * @param {string} scope @param {import("./health-state.js").HealthState} state */
export async function drainTrackCleanup(store,scope,state){
  if(!trackCleanupPending(state))return true;
  if(!store.list||!store.del)return false;
  const pending=state.trackCleanup??[];
  const root="health/accounts/"+scope+"/tracks/";
  if(!/^[a-f0-9]{64}$/.test(scope)||pending.length>limit||pending.some(p=>!safe.test(p)))throw new Error("Invalid detail cleanup scope");
  /** @type {string[]} */ const remaining=[];
  for(const suffix of pending.slice(0,100)){
    try{
      const path=root+suffix;
      if(!suffix.endsWith("/")){await store.del(path);continue;}
      // Collect before deleting to avoid changing list cursors mid-pagination.
      /** @type {string[]} */ const paths=[];
      /** @type {string|undefined} */ let cursor;
      const seen=new Set();
      do{
        const result=await store.list({prefix:path,limit:1000,...(cursor?{cursor}:{})});
        paths.push(...result.blobs.filter(b=>b.pathname.startsWith(path)&&safe.test(b.pathname.slice(root.length))&&!b.pathname.endsWith("/")).map(b=>b.pathname));
        if(!result.hasMore)break;
        if(!result.cursor||seen.has(result.cursor)||paths.length>limit)throw new Error("Invalid detail cleanup listing");
        cursor=result.cursor;seen.add(cursor);
      }while(true);
      for(let i=0;i<paths.length;i+=100)await store.del(paths.slice(i,i+100));
    }catch{remaining.push(suffix);}
  }
  state.trackCleanup=[...remaining,...pending.slice(100)];
  if(!state.trackCleanup.length)delete state.trackCleanup;
  return !state.trackCleanup?.length;
}
