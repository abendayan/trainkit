import {useMemo,useState} from "react";
import type {AppState,ScheduledSession,Workout} from "../../types";
import type {AthleteState,FuelEntry} from "./model";
import {canPlanFuel,comparableFuelHistory,fuelGuidance,fuelPlanCurrent,fuelReview,fuelComparisonSession,fuelSourceKey,fuelTotals,itemDescription,saveStructuredFuel,sessionFuelIntent,structuredFuel,FUEL_POLICY,FUEL_SOURCES} from "../../coaching/fueling";
import type {FuelDraft,FuelItem,FuelPhase,FuelSubject,FuelTotals} from "../../coaching/fueling";
import {completionIndex} from "../../lib/sessionCompletion";
import "./fueling.css";

const uid=()=>crypto.randomUUID();
const num=(s:string)=>s.trim()===""?undefined:Number(s);
const txt=(n:number|undefined)=>n===undefined?"":String(n);
const round=(n:number)=>Math.round(n*10)/10;
const sportNames={run:"Run",bike:"Ride",swim:"Swim"} as const;
const phaseNames={before:"Before exercise",during:"During exercise",after:"After exercise"} as const;
type ItemDraft={id:string;name:string;phase:FuelPhase;quantity:string;carbs:string;fluid:string;sodium:string;minute:string;repeatCount:string;repeatEvery:string};
const draftItem=(i?:FuelItem):ItemDraft=>({id:i?.id??uid(),name:i?.name??"",phase:i?.phase??"during",quantity:txt(i?.quantity??1),carbs:txt(i?.carbsG),fluid:txt(i?.fluidMl),sodium:txt(i?.sodiumMg),minute:txt(i?.minute),repeatCount:txt(i?.repeat?.count??1),repeatEvery:txt(i?.repeat?.everyMin)});
function materialize(i:ItemDraft,kind:FuelSubject["kind"]):FuelItem{
  if(!i.name.trim())throw new Error("Name each food or drink.");
  const quantity=num(i.quantity);
  if(quantity===undefined||!Number.isFinite(quantity)||quantity<=0)throw new Error("Enter the number of servings.");
  const carbsG=num(i.carbs),fluidMl=num(i.fluid),sodiumMg=num(i.sodium),minute=num(i.minute);
  const count=Number(i.repeatCount||1),everyMin=num(i.repeatEvery);
  if(i.phase==="during"&&kind==="plan"&&count>1&&everyMin===undefined)throw new Error("Enter an interval for the repeated serving.");
  return {id:i.id,name:i.name.trim(),phase:i.phase,quantity,...(carbsG===undefined?{}:{carbsG}),...(fluidMl===undefined?{}:{fluidMl}),...(sodiumMg===undefined?{}:{sodiumMg}),...(i.phase==="during"&&minute!==undefined?{minute}:{}),
    ...(kind==="plan"&&i.phase==="during"&&count>1?{repeat:{count,everyMin:everyMin!}}:{})};
}
function Totals({totals,actual=false}:{totals:FuelTotals;actual?:boolean}){
  return <div className="fuel-totals">
    {([["carbsG","Carbohydrate","g"],["fluidMl","Fluid","ml"],["sodiumMg","Sodium","mg"]] as const).map(([key,name,unit])=>{
      const t=totals[key];return <div key={key}><small>{name} during exercise</small><strong>{t.known===undefined?"Unknown":round(t.known)+" "+unit}</strong>
      <small>{t.perHour===undefined?"Hourly rate withheld":round(t.perHour)+" "+unit+"/h"}</small>
      <small>{t.complete?(actual?"Reported complete":"All listed items have values"):"Known subtotal only"} · {t.knownItems}/{t.items} items</small></div>;
    })}
  </div>;
}
function History({state,session,workout,duration,today}:{state:AppState;session?:ScheduledSession;workout?:Workout;duration:number|undefined;today:string}){
  const sport=session?.sport??workout?.sport;
  const intent=session?sessionFuelIntent(state,session):workout?.intent;
  const rows=useMemo(()=>sport?comparableFuelHistory(state,sport,duration,intent,workout?.date??today,workout?.id):[],[state,sport,duration,intent,today,workout?.date,workout?.id]);
  const supported=rows.filter(r=>r.supported),rates=supported.map(r=>r.totals.carbsG.perHour!);
  return <section className="fuel-section"><h3>Previously practiced fueling</h3>
    <p>Earlier workouts in the same sport and recorded intent, within 25% of this duration and the previous 90 days. Up to eight latest structured logs.</p>
    {!intent||intent==="unspecified"?<p className="tiny muted">Set or review workout intent first. Unknown effort is not treated as easy.</p>:!rows.length?<p className="tiny muted">No comparable structured intake logs yet. Practice and record your own strategy before changing it.</p>:<>
      {!!rates.length&&<p><strong>{round(Math.min(...rates))}–{round(Math.max(...rates))} g/h</strong> recorded on {supported.length} of these workouts with complete carbohydrate intake, stable energy and reported good gut tolerance.</p>}
      {!rates.length&&<p className="tiny muted">None of the displayed sessions establishes a tolerated rate with complete intake, stable energy and favorable tolerance feedback.</p>}
      <div className="table-scroll"><table><thead><tr><th>Date / duration</th><th>Carbs / fluid per hour</th><th>Reported experience</th></tr></thead><tbody>{rows.map(r=><tr key={r.workout.id}><th scope="row">{r.workout.date}<small>{Math.round(r.workout.durationMin)} min</small></th><td>{r.totals.carbsG.perHour===undefined?"Carbs unknown":round(r.totals.carbsG.perHour)+" g/h"}<small>{r.totals.fluidMl.perHour===undefined?"Fluid unknown":round(r.totals.fluidMl.perHour)+" ml/h"}</small></td><td>{r.energy??"Energy unknown"}<small>{r.gut??"Gut feedback unknown"}{r.entry.tolerance===undefined?"":" · Tolerance "+r.entry.tolerance+"/5"}</small><small>{r.concern?"Review concern":r.supported?"Supported observation":"Limited evidence"}</small></td></tr>)}</tbody></table></div>
      <p className="tiny muted">This is observed experience, not an optimal dose or proof of tolerance in another workout. Weather, intensity and products can differ. No increase is calculated from it.</p>
    </>}
  </section>;
}
function Editor({entry,subject,state,athlete,schedule,session,workout,today,onSave,onCancel}:{entry?:FuelEntry;subject:FuelSubject;state:AppState;athlete:AthleteState;schedule:ScheduledSession[];session?:ScheduledSession;workout?:Workout;today:string;onSave:(a:AthleteState)=>boolean;onCancel:()=>void}){
  const plan=subject.kind==="plan",detail=entry?.detail;
  const [expected]=useState(entry),[sourceAtOpen]=useState(session?fuelSourceKey(session):undefined);
  const [duration,setDuration]=useState(txt(plan?(entry?.durationMin??session?.durationMin):workout?.durationMin));
  const [target,setTarget]=useState(txt(detail?.carbTargetGph)),[fluidTarget,setFluidTarget]=useState(txt(detail?.fluidTargetMlph));
  const [items,setItems]=useState<ItemDraft[]>(()=>detail?.items.map(draftItem)??[]);
  const [completeCarbs,setCompleteCarbs]=useState(detail?.completeCarbs??false),[completeFluid,setCompleteFluid]=useState(detail?.completeFluid??false),[completeSodium,setCompleteSodium]=useState(detail?.completeSodium??false);
  const [tolerance,setTolerance]=useState(txt(entry?.tolerance)),[notes,setNotes]=useState(entry?.notes??""),[error,setError]=useState("");
  const change=(id:string,patch:Partial<ItemDraft>)=>setItems(old=>old.map(i=>i.id===id?{...i,...patch}:i));
  const durationValue=plan?num(duration):workout?.durationMin,guide=fuelGuidance(durationValue);
  let preview:FuelEntry|undefined;
  try{
    preview={id:"preview",kind:subject.kind,date:session?.date??workout?.date??today,durationMin:durationValue,foods:"",notes,detail:{version:1,sport:session?.sport??workout?.sport??"run",items:items.map(i=>materialize(i,subject.kind)),...(plan?{}:{completeCarbs,completeFluid,completeSodium})}};
  }catch{/* incomplete input */}
  const totals=preview?fuelTotals(preview):undefined;
  const selectedTarget=num(target),selectedFluid=num(fluidTarget);
  return <form className="form fuel-section" onSubmit={e=>{
    e.preventDefault();setError("");
    try{
      if(durationValue===undefined)throw new Error("Enter an expected workout duration.");
      const draft:FuelDraft={durationMin:durationValue,items:items.map(i=>materialize(i,subject.kind)),notes,
        ...(plan?{carbTargetGph:selectedTarget,fluidTargetMlph:selectedFluid}:{completeCarbs,completeFluid,completeSodium,tolerance:num(tolerance)})};
      if(session&&sourceAtOpen!==fuelSourceKey(session))throw new Error("The source workout changed. Reopen the fueling editor.");
      if(onSave(saveStructuredFuel(state,athlete,schedule,subject,draft,expected,today)))onCancel();
    }catch(e){setError(e instanceof Error?e.message:"Could not save fueling record.");}
  }}>
    <h3>{plan?"Prepare the workout":"Record what you actually consumed"}</h3>
    <p>{session?.title??(workout?sportNames[workout.sport]+" · "+workout.date:"")} · {session?.date??workout?.date}</p>
    {plan?<><label>Expected exercise duration (minutes)<input required type="number" min="1" max="10080" step="any" value={duration} onChange={e=>setDuration(e.target.value)}/><small>Estimate for food/drink planning only; does not change the scheduled workout.</small></label>
      <p className="fuel-reference">{guide.text}</p>
      <div className="fuel-fields">
        <label>Your carbohydrate target (g/h, optional)<input type="number" min="0" max="150" step="any" value={target} onChange={e=>setTarget(e.target.value)}/></label>
        <label>Your fluid planning rate (ml/h, optional)<input type="number" min="0" max="3000" step="any" value={fluidTarget} onChange={e=>setFluidTarget(e.target.value)}/></label>
      </div>
      {durationValue!==undefined&&Number.isFinite(durationValue)&&durationValue>0&&<p>{selectedTarget===undefined?"No carbohydrate rate selected.":"Target total: "+round(selectedTarget*durationValue/60)+" g carbohydrate."} {selectedFluid===undefined?"No fluid rate selected.":"Planned fluid total: "+round(selectedFluid*durationValue/60)+" ml."}</p>}
      {selectedTarget!==undefined&&guide.max!==undefined&&selectedTarget>guide.max&&<p className="info-strip">This is above the general reference shown for this duration. Review the evidence, product mix and practiced tolerance before using it.</p>}
      <p className="tiny muted">No default rate is prescribed. Fluid needs vary with sweat loss, conditions and availability; avoid forced drinking or exceeding losses. Sodium is logged from labels, not automatically dosed.</p>
      <History state={state} session={session} duration={durationValue} today={today}/>
    </>:<p>{Math.round(workout?.durationMin??0)} recorded workout minutes. Do not copy planned items as consumed; enter only actual intake.</p>}
    <h4>{plan?"Planned servings":"Actual intake entries"}</h4>
    <p>Use the label per serving. For plain water, for example, enter 0 g carbohydrate if known. Blank means unknown. Drinks can contain carbohydrate, fluid and sodium together. Use one entry per distinct item or known total; do not log the same intake twice.</p>
    {items.map((i,index)=><article className="fuel-item" key={i.id}>
      <div className="fuel-row"><strong>Item {index+1}</strong><button type="button" className="text-button danger" onClick={()=>setItems(old=>old.filter(x=>x.id!==i.id))}>Remove item</button></div>
      <label>Food / drink / product name<input required maxLength={300} value={i.name} onChange={e=>change(i.id,{name:e.target.value})} placeholder="Gel, sports drink, water…"/></label>
      <div className="fuel-fields">
        <label>Phase<select value={i.phase} onChange={e=>change(i.id,{phase:e.target.value as FuelPhase,minute:"",repeatCount:"1",repeatEvery:""})}>{Object.entries(phaseNames).map(([k,label])=><option value={k} key={k}>{label}</option>)}</select></label>
        <label>Number of servings<input required type="number" min=".001" max="1000" step="any" value={i.quantity} onChange={e=>change(i.id,{quantity:e.target.value})}/></label>
        <label>Carbs / serving (g)<input type="number" min="0" max="3000" step="any" value={i.carbs} onChange={e=>change(i.id,{carbs:e.target.value})}/></label>
        <label>Fluid / serving (ml)<input type="number" min="0" max="30000" step="any" value={i.fluid} onChange={e=>change(i.id,{fluid:e.target.value})}/></label>
        <label>Sodium / serving (mg)<input type="number" min="0" max="30000" step="any" value={i.sodium} onChange={e=>change(i.id,{sodium:e.target.value})}/></label>
        {i.phase==="during"&&<label>Time from start (minutes, optional)<input type="number" min="0" max={durationValue??10080} step="any" value={i.minute} onChange={e=>change(i.id,{minute:e.target.value})}/></label>}
        {i.phase==="during"&&plan&&<><label>Number of occasions<input type="number" min="1" max={FUEL_POLICY.maxOccurrences} step="1" required value={i.repeatCount} onChange={e=>change(i.id,{repeatCount:e.target.value})}/></label>
          {Number(i.repeatCount)>1&&<label>Repeat every (minutes)<input required type="number" min="1" max="10080" step="any" value={i.repeatEvery} onChange={e=>change(i.id,{repeatEvery:e.target.value})}/></label>}</>}
      </div>
      {plan&&i.phase==="during"&&Number(i.repeatCount)>1&&i.minute!==""&&i.repeatEvery!==""&&<p className="tiny muted">Planned times: {Array.from({length:Math.min(12,Math.max(0,Math.floor(Number(i.repeatCount))))},(_,n)=>round(Number(i.minute)+n*Number(i.repeatEvery))).join(", ")} min{Number(i.repeatCount)>12?" …":""}. {Number(i.repeatCount)*Number(i.quantity)} total servings.</p>}
    </article>)}
    <button type="button" className="button secondary" disabled={items.length>=FUEL_POLICY.maxItems} onClick={()=>setItems(old=>[...old,draftItem()])}>Add food or drink</button>
    {!plan&&<><h4>Actual during-workout coverage</h4>
      <p>Only confirm a complete total if all intake for that nutrient during the workout is accounted for. With no during-workout items, confirming completeness explicitly means none was consumed.</p>
      <label className="checkbox-label"><input type="checkbox" checked={completeCarbs} onChange={e=>setCompleteCarbs(e.target.checked)}/> All carbohydrate accounted for</label>
      <label className="checkbox-label"><input type="checkbox" checked={completeFluid} onChange={e=>setCompleteFluid(e.target.checked)}/> All fluid accounted for</label>
      <label className="checkbox-label"><input type="checkbox" checked={completeSodium} onChange={e=>setCompleteSodium(e.target.checked)}/> All sodium accounted for</label>
      <label>Gut tolerance (optional)<select value={tolerance} onChange={e=>setTolerance(e.target.value)}><option value="">Unknown</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}/5 · {["Very poor","Poor","Okay","Good","Very good"][n-1]}</option>)}</select></label>
    </>}
    {totals&&<><Totals totals={totals} actual={!plan}/>{plan&&selectedTarget!==undefined&&totals.carbsG.perHour!==undefined&&<p>Listed carbohydrate rate differs from your target by {round(totals.carbsG.perHour-selectedTarget)} g/h. This compares the saved serving quantities, not expected absorption.</p>}</>}
    <label>Notes (conditions, access, tolerance, preparation)<textarea rows={3} maxLength={10000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="button-row"><button className="button primary" type="submit">{plan?"Save fueling plan":"Save actual intake"}</button><button className="button secondary" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}
export default function FuelingPanel({state,athlete,schedule,today,initialId,onSave,onBeforeNavigate}:{state:AppState;athlete:AthleteState;schedule:ScheduledSession[];today:string;initialId?:string;onSave:(a:AthleteState)=>boolean;onBeforeNavigate?:()=>boolean}){
  const [choice,setChoice]=useState(()=>initialId?(state.workouts.some(w=>w.id===initialId)?"actual:":"plan:")+initialId:"");
  const [editing,setEditing]=useState(false),[message,setMessage]=useState("");
  const colon=choice.indexOf(":"),kind=choice.slice(0,colon) as FuelSubject["kind"],id=choice.slice(colon+1);
  const subject:FuelSubject|undefined=choice&&(kind==="plan"||kind==="actual")?{kind,id}:undefined;
  const session=subject?.kind==="plan"?schedule.find(s=>s.id===id):undefined,workout=subject?.kind==="actual"?state.workouts.find(w=>w.id===id):undefined;
  const entry=subject?structuredFuel(athlete.fuel,subject):undefined;
  const canEdit=!!(session&&canPlanFuel(state,session,today)||workout&&workout.date<=today&&!state.insights?.excludedWorkoutIds.includes(workout.id));
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  const near=schedule.filter(s=>s.date>=today&&!s.beforeContinuation&&s.status==="planned");
  const completion=completionIndex(state,near,today);
  const upcoming=near.filter(s=>completion.get(s.id)?.kind==="planned").sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).slice(0,100);
  const recorded=state.workouts.filter(w=>w.date<=today&&!excluded.has(w.id)).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,100);
  const select=(next:string)=>{if(next===choice)return;if(onBeforeNavigate&&!onBeforeNavigate())return;setChoice(next);setEditing(false);setMessage("");};
  const matched=workout?state.insights?.matches.find(m=>m.workoutId===workout.id):undefined;
  const matchedSession=matched?schedule.find(s=>s.id===matched.sessionId):undefined;
  const comparisonSession=workout?fuelComparisonSession(state,schedule,workout):undefined;
  const review=workout?fuelReview(state,workout,comparisonSession):undefined;
  const current=entry&&session?fuelPlanCurrent(entry,session):true;
  return <section className="fueling-workspace">
    <header><p className="eyebrow">WORKOUT PREPARATION · ACTUAL INTAKE · TOLERANCE</p><h1>Fueling intelligence</h1><p>Prepare an individual workout, record what you consumed, and compare the experience with similar earlier sessions. Targets are yours to approve.</p></header>
    <label>Choose a workout<select value={choice} onChange={e=>select(e.target.value)}>
      <option value="">Choose a planned or recorded workout</option>
      {choice&&!upcoming.some(s=>"plan:"+s.id===choice)&&!recorded.some(w=>"actual:"+w.id===choice)&&<option value={choice}>{session?.date??workout?.date??"Saved record"} · {session?.title??(workout?sportNames[workout.sport]:"Selected workout")}</option>}
      <optgroup label="Upcoming sessions">{upcoming.map(s=><option key={s.id} value={"plan:"+s.id}>{s.date} · {s.title}</option>)}</optgroup>
      <optgroup label="Recorded activities">{recorded.map(w=><option key={w.id} value={"actual:"+w.id}>{w.date} · {sportNames[w.sport]} · {Math.round(w.durationMin)} min</option>)}</optgroup>
    </select></label>
    {message&&<p role="status" className="info-strip">{message}</p>}
    {(session||workout)&&subject&&<>
      {editing&&canEdit?<Editor key={choice} entry={entry} subject={subject} state={state} athlete={athlete} schedule={schedule} session={session} workout={workout} today={today} onSave={a=>{const ok=onSave(a);if(ok)setMessage("Fueling record saved.");return ok;}} onCancel={()=>setEditing(false)}/>:<section className="fuel-section">
        <h3>{session?"Saved preparation":"Recorded intake"} · {session?.date??workout?.date}</h3>
        {!entry?<p>No structured {session?"plan":"intake record"} for this workout.</p>:<>
          {!current&&<p className="info-strip">The source workout changed since this fueling plan was saved. Review its duration and serving schedule before using it.</p>}
          {session&&entry.date!==session.date&&<p className="tiny muted">Originally saved for {entry.date}; the linked workout moved to {session.date}. Confirm the timing and access at the new date.</p>}
          {workout&&entry.durationMin!==workout.durationMin&&<p className="tiny muted">Recorded duration changed. The hourly rate uses the current duration and valid timing bounds.</p>}
          {workout&&!review?.validActual?<p className="info-strip">The recorded workout date or sport changed. Review this intake record before using it for hourly comparisons.</p>:<Totals totals={fuelTotals(entry,"during",workout?.durationMin??entry.durationMin)} actual={!!workout}/>}
          {entry.detail?.carbTargetGph!==undefined&&<p>Saved carbohydrate target: {entry.detail.carbTargetGph} g/h.</p>}
          {entry.detail?.fluidTargetMlph!==undefined&&<p>Saved fluid planning rate: {entry.detail.fluidTargetMlph} ml/h.</p>}
          {entry.detail?.items.map(i=><p key={i.id}>{itemDescription(i)}</p>)}
          {entry.tolerance!==undefined&&<p>Gut tolerance: {entry.tolerance}/5.</p>}{entry.notes&&<p>{entry.notes}</p>}
        </>}
        {review&&<><p>Workout energy: {review.energy??"Not reported"} · gut feedback: {review.gut??"Not reported"}.</p>
          {review.concern&&<p className="info-strip">Review reported energy or tolerance before changing the next fueling plan. This does not establish the cause or a required dose.</p>}
          {review.comparison&&<p>Recorded carbohydrate {round(review.comparison.actualGph)} g/h versus your saved target {review.comparison.targetGph} g/h. Difference: {round(review.comparison.difference)} g/h.</p>}
          {review.fluidComparison&&<p>Recorded fluid {round(review.fluidComparison.actualMlph)} ml/h versus your saved planning rate {review.fluidComparison.targetMlph} ml/h. Difference: {round(review.fluidComparison.difference)} ml/h. This does not measure hydration status.</p>}
          {review.legacy.length>0&&<p className="tiny muted">{review.legacy.length} older unscoped intake records are retained separately, not added to the structured totals.</p>}
          {matchedSession&&!comparisonSession&&<p className="tiny muted">The linked plan outcome needs review; no target comparison is made.</p>}
          {review.plan&&!review.currentPlan&&<p className="tiny muted">Linked fueling plan belongs to a changed source prescription. Target comparison withheld.</p>}
        </>}
        <div className="button-row">{canEdit&&<button type="button" className="button primary" onClick={()=>setEditing(true)}>{entry?"Edit fueling record":session?"Prepare fueling":"Log actual intake"}</button>}
          {entry&&<button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Remove this structured fueling record? Other workout data and older notes will remain.")){if(onSave({...athlete,fuel:athlete.fuel.filter(f=>f.id!==entry.id)}))setMessage("Fueling record removed.");}}}>Delete record</button>}</div>
        {!canEdit&&<p className="tiny muted">The session is completed, excluded, or no longer available for editing. The saved record remains accessible.</p>}
      </section>}
      {(!editing||!session)&&<History state={state} session={session} workout={workout} duration={workout?.durationMin??entry?.durationMin??session?.durationMin} today={today}/>}
    </>}
    <details className="fuel-section"><summary>Saved structured records</summary>
      {athlete.fuel.filter(f=>f.detail).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,50).map(f=><div className="fuel-row" key={f.id}><p>{f.date} · {f.kind==="plan"?"Preparation":"Actual intake"} · {f.detail!.sport}</p><button type="button" className="text-button" onClick={()=>select(f.kind+":"+(f.kind==="plan"?f.sessionId:f.workoutId))}>Open</button></div>)}
      {!athlete.fuel.some(f=>f.detail)&&<p>No structured records yet.</p>}
      <p className="tiny muted">Latest 50 records. Older records remain in your backup and can be opened through the linked workout.</p>
    </details>
    <details className="fuel-section"><summary>Research and limitations</summary><p><a href={FUEL_SOURCES.carbs} target="_blank" rel="noreferrer">AIS carbohydrate guidance and gut training</a> · <a href={FUEL_SOURCES.hydration} target="_blank" rel="noreferrer">NATA fluid replacement position statement</a>.</p><p>These references support duration-sensitive carbohydrate preparation and individualized hydration, not a fixed prescription for each athlete. The app never diagnoses an energy deficit, calculates a sodium dose, infers intake from calories, or automatically increases intake. Keep normal meals and recovery nutrition separate from during-exercise rate calculations.</p><p className="tiny muted">Fueling policy v{FUEL_POLICY.version}. Saved locally with your training data and included in backups.</p></details>
  </section>;
}
