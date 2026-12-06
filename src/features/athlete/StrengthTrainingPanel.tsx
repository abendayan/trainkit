import {strengthCalendarReview,emphasisLabels} from "../../coaching/concurrentTraining";
import type {StrengthEmphasis} from "../../coaching/strengthTraining";
import {useMemo,useState} from "react";
import type {AppState} from "../../types";
import type {AthleteState,StrengthBooking} from "./model";
import {recordStrengthLog,removeStrengthLog,saveStrengthRoutine,scheduleStrengthRoutine,setupText,resistanceText,resistanceKinds,resistanceLabels,strengthBookingStatus,strengthBookingTitle,strengthSuggestions,strengthHistory,STRENGTH_POLICY} from "../../coaching/strengthTraining";
import type {StrengthRoutine,StrengthExercise,StrengthResistance,StrengthSetup,StrengthSetResult,StrengthExerciseResult,StrengthSessionLog,StrengthSuggestion,ResistanceKind} from "../../coaching/strengthTraining";
import "./strength-training.css";

const uid=()=>crypto.randomUUID();
const clone=<T,>(x:T):T=>JSON.parse(JSON.stringify(x)) as T;
const num=(s:string)=>s.trim()===""?undefined:Number(s);
const targetText=(e:StrengthExercise,targets=e.targets)=>targets.join(" / ")+" "+(e.measure==="seconds"?"sec":"reps")+(e.sides==="per-side"?" per side":"");
const lastText=(e:StrengthExercise,s:StrengthSetResult)=>(s.amount??"—")+(e.sides==="per-side"?"/"+(s.right??"—"):"")+(e.measure==="seconds"?" s":" reps")+(s.rir===undefined&&s.rightRir===undefined?"":" · "+(s.rir??"—")+(e.sides==="per-side"?"/"+(s.rightRir??"—"):"")+" RIR")+(s.resistance?" · "+resistanceText(s.resistance):"")+" · "+s.quality;
const progressionNames={baseline:"Baseline",repeat:"Repeat verified work","increase-reps":"Suggested rep progression","review-resistance":"Review a harder setup",review:"Review before progressing"} as const;
const blankSetup=():StrengthSetup=>({variant:"",resistance:{kind:"bodyweight"}});
const defaultExercise=():StrengthExercise=>({id:uid(),name:"",setup:blankSetup(),measure:"reps",sides:"both",targets:[8,8],rangeMin:6,rangeMax:10,minRir:3});
function LoadEditor({value,onChange}:{value:StrengthResistance;onChange:(r:StrengthResistance)=>void}){
  const kind=value.kind;
  const changeKind=(k:ResistanceKind)=>onChange(k==="external"?{kind:k,count:1}:k==="assistance-kg"?{kind:k}:k==="bodyweight"?{kind:k}:{kind:k,label:""});
  return <div className="strength-fields">
    <label>Resistance type<select value={kind} onChange={e=>changeKind(e.target.value as ResistanceKind)}>{resistanceKinds.map(k=><option key={k} value={k}>{resistanceLabels[k]}</option>)}</select></label>
    {(kind==="external"||kind==="assistance-kg")&&<label>{kind==="external"?"Weight per implement (kg)":"Assistance (kg)"}<input type="number" min=".01" max="1000" step="any" value={value.kg??""} required onChange={e=>onChange({...value,kg:num(e.target.value)})}/></label>}
    {kind==="external"&&<label>Number of implements<input type="number" min="1" max="10" step="1" value={value.count??""} required onChange={e=>onChange({...value,count:num(e.target.value)})}/></label>}
    {kind!=="bodyweight"&&<label>{kind==="band-assist"||kind==="band-resist"?"Exact band combination / setup":kind==="other"?"Resistance description":"Equipment label (optional)"}<input maxLength={200} value={value.label??""} required={kind!=="external"&&kind!=="assistance-kg"} onChange={e=>onChange({...value,label:e.target.value||undefined})} placeholder={kind.startsWith("band")?"Brand, colors and anchor":"Equipment / configuration"}/></label>}
  </div>;
}
function SetupEditor({value,onChange}:{value:StrengthSetup;onChange:(s:StrengthSetup)=>void}){
  return <div className="strength-setup">
    <label>Exact variation / setup<input required maxLength={500} value={value.variant} onChange={e=>onChange({...value,variant:e.target.value})} placeholder="Grip, range, tempo, bench height, anchor…"/></label>
    <LoadEditor value={value.resistance} onChange={resistance=>onChange({...value,resistance})}/>
  </div>;
}
type ExerciseDraft=Omit<StrengthExercise,"targets"|"rangeMin"|"rangeMax"|"minRir"|"restSec">&{targetText:string;min:string;max:string;reserve:string;rest:string};
function draftExercise(e:StrengthExercise):ExerciseDraft{
  const {targets,rangeMin,rangeMax,minRir,restSec,...rest}=clone(e);
  return {...rest,targetText:targets.join(", "),min:String(rangeMin),max:String(rangeMax),reserve:minRir===undefined?"":String(minRir),rest:restSec===undefined?"":String(restSec)};
}
function RoutineEditor({initial,onSave,onCancel}:{initial?:StrengthRoutine;onSave:(r:StrengthRoutine)=>boolean;onCancel:()=>void}){
  const [name,setName]=useState(initial?.name??""),[notes,setNotes]=useState(initial?.notes??"");
  const [emphasis,setEmphasis]=useState<StrengthEmphasis>(initial?.emphasis??"unknown");
  const [exercises,setExercises]=useState<ExerciseDraft[]>(()=>initial?initial.exercises.map(draftExercise):[draftExercise(defaultExercise())]);
  const [error,setError]=useState("");
  const change=(index:number,patch:Partial<ExerciseDraft>)=>setExercises(old=>old.map((x,i)=>i===index?{...x,...patch}:x));
  return <form className="form strength-editor" onSubmit={e=>{
    e.preventDefault();
    try{
      const list:StrengthExercise[]=exercises.map(x=>{
        const {targetText,min,max,reserve,rest,...fields}=x;
        const values=targetText.split(",").map(v=>v.trim());
        if(values.some(v=>!v||!/^\d+$/.test(v)))throw new Error("Enter comma-separated whole-number targets, one for each working set.");
        return {...fields,name:fields.name.trim(),targets:values.map(Number),rangeMin:Number(min),rangeMax:Number(max),...(fields.measure==="reps"&&reserve!==""?{minRir:Number(reserve)}:{}),...(rest!==""?{restSec:Number(rest)}:{})};
      });
      if(onSave({id:initial?.id??uid(),version:1,revision:initial?.revision??1,name:name.trim(),notes,emphasis,exercises:list}))setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not save routine.");}
  }}>
    <h3>{initial?"Edit reusable routine":"New strength routine"}</h3>
    <label>Routine name<input required maxLength={200} value={name} onChange={e=>setName(e.target.value)} placeholder="Upper A, Runner strength, Lower E…"/></label>
    <label>Routine focus<select value={emphasis} onChange={e=>setEmphasis(e.target.value as StrengthEmphasis)}>{Object.entries(emphasisLabels).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select><small>Used to review overlapping endurance sessions; not inferred from exercise names.</small></label>
    <label>Routine notes (optional)<textarea maxLength={4000} rows={2} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    {exercises.map((x,i)=><section className="strength-exercise" key={x.id}>
      <div className="strength-row"><h4>Exercise {i+1}</h4>{exercises.length>1&&<button type="button" className="text-button danger" onClick={()=>setExercises(old=>old.filter((_,n)=>n!==i))}>Remove</button>}</div>
      <label>Exercise name<input required maxLength={200} value={x.name} onChange={e=>change(i,{name:e.target.value})} placeholder="Pull-up, split squat, RDL…"/></label>
      <SetupEditor value={x.setup} onChange={setup=>change(i,{setup})}/>
      <div className="strength-fields">
        <label>Measure<select value={x.measure} onChange={e=>{const measure=e.target.value as StrengthExercise["measure"];change(i,{measure,reserve:measure==="seconds"?"":x.reserve});}}><option value="reps">Repetitions</option><option value="seconds">Hold time (seconds)</option></select></label>
        <label>Side tracking<select value={x.sides} onChange={e=>change(i,{sides:e.target.value as StrengthExercise["sides"]})}><option value="both">One value per set</option><option value="per-side">Left and right separately</option></select></label>
        <label>Working set targets<input required value={x.targetText} maxLength={140} onChange={e=>change(i,{targetText:e.target.value})} placeholder="8, 7, 7"/></label>
        <label>Lower end of range<input type="number" required min="1" max={x.measure==="seconds"?3600:1000} step="1" value={x.min} onChange={e=>change(i,{min:e.target.value})}/></label>
        <label>Upper end of range<input type="number" required min="1" max={x.measure==="seconds"?3600:1000} step="1" value={x.max} onChange={e=>change(i,{max:e.target.value})}/></label>
        {x.measure==="reps"&&<label>Minimum intended RIR (optional)<input type="number" min="0" max="10" step="1" value={x.reserve} onChange={e=>change(i,{reserve:e.target.value})}/></label>}
        <label>Rest seconds (optional)<input type="number" min="0" max="3600" step="1" value={x.rest} onChange={e=>change(i,{rest:e.target.value})}/></label>
      </div>
      <p className="tiny muted">Enter one target per working set. RIR means estimated clean repetitions remaining, not measured strength. Changing the setup or exercise prescription starts a new comparison context.</p>
    </section>)}
    <button type="button" className="button secondary" disabled={exercises.length>=STRENGTH_POLICY.maxExercises} onClick={()=>setExercises(old=>[...old,draftExercise(defaultExercise())])}>Add exercise</button>
    {error&&<p role="alert">{error}</p>}
    <div className="button-row"><button type="submit" className="button primary">Save routine</button><button type="button" className="button secondary" onClick={onCancel}>Cancel</button></div>
  </form>;
}
type SetDraft={amount:string;right:string;rir:string;rightRir:string;quality:StrengthSetResult["quality"];resistance?:StrengthResistance};
type LogExerciseDraft={exerciseId:string;setup:StrengthSetup;notes:string;sets:SetDraft[]};
const draftSet=(s?:StrengthSetResult):SetDraft=>({amount:s?.amount===undefined?"":String(s.amount),right:s?.right===undefined?"":String(s.right),rir:s?.rir===undefined?"":String(s.rir),rightRir:s?.rightRir===undefined?"":String(s.rightRir),quality:s?.quality??"clean",...(s?.resistance?{resistance:clone(s.resistance)}:{})});
function LogEditor({booking,onSave,onCancel}:{booking:StrengthBooking&{routine:StrengthRoutine};onSave:(input:Omit<StrengthSessionLog,"version"|"recordedAt">)=>boolean;onCancel:()=>void}){
  const routine=booking.routine,log=booking.log;
  const [outcome,setOutcome]=useState<StrengthSessionLog["outcome"]>(log?.outcome??"full"),[notes,setNotes]=useState(log?.notes??""),[duration,setDuration]=useState(log?.durationMin===undefined?"":String(log.durationMin));
  const [sessionRpe,setSessionRpe]=useState(log?.sessionRpe===undefined?"":String(log.sessionRpe));
  const [emphasis,setEmphasis]=useState<StrengthEmphasis|"">(log?.emphasis??"");
  const [exercises,setExercises]=useState<LogExerciseDraft[]>(()=>routine.exercises.map(e=>{
    const actual=log?.exercises.find(a=>a.exerciseId===e.id);
    return {exerciseId:e.id,setup:clone(actual?.setup??e.setup),notes:actual?.notes??"",sets:Array.from({length:Math.max(e.targets.length,...(actual?.sets.map(s=>s.slot)??[]))},(_,i)=>draftSet(actual?.sets.find(s=>s.slot===i+1)))};
  }));
  const [error,setError]=useState("");
  const change=(i:number,patch:Partial<LogExerciseDraft>)=>setExercises(old=>old.map((x,n)=>n===i?{...x,...patch}:x));
  const setChange=(i:number,j:number,patch:Partial<SetDraft>)=>setExercises(old=>old.map((x,n)=>n===i?{...x,sets:x.sets.map((s,k)=>k===j?{...s,...patch}:s)}:x));
  return <form className="form strength-editor" onSubmit={e=>{
    e.preventDefault();
    try{
      const actual:StrengthExerciseResult[]=exercises.flatMap((x,i)=>{
        const target=routine.exercises[i];
        const sets:StrengthSetResult[]=x.sets.flatMap((s,j)=>{
          const amount=num(s.amount),right=num(s.right),rir=num(s.rir),rightRir=num(s.rightRir);
          if(amount===undefined&&right===undefined){
            if(rir!==undefined||rightRir!==undefined||s.resistance||s.quality!=="clean")throw new Error("Enter at least one actual value for a recorded set, or leave the set blank.");
            return [];
          }
          return [{slot:j+1,...(amount===undefined?{}:{amount}),quality:s.quality,...(target.sides==="per-side"&&right!==undefined?{right}:{}),
            ...(target.measure==="reps"&&rir!==undefined?{rir}:{}),...(target.measure==="reps"&&target.sides==="per-side"&&rightRir!==undefined?{rightRir}:{}),...(s.resistance?{resistance:s.resistance}:{})}];
        });
        return sets.length?[{exerciseId:x.exerciseId,setup:x.setup,sets,notes:x.notes}]:[];
      });
      if(onSave({outcome,notes,...(duration!==""?{durationMin:Number(duration)}:{}),...(sessionRpe!==""?{sessionRpe:Number(sessionRpe)}:{}),...(emphasis?{emphasis}:{}),exercises:actual}))setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not save recorded sets.");}
  }}>
    <h3>{log?"Correct recorded session":"Log performed sets"} · {booking.date}</h3>
    <p>Enter actual results, not the prescribed targets. Blank sets are unrecorded. A partial session stays distinct from full completion.</p>
    {routine.exercises.map((e,i)=>{
      const x=exercises[i],max=e.measure==="seconds"?3600:1000;
      return <section className="strength-exercise" key={e.id}>
        <h4>{e.name}</h4><p><strong>Target:</strong> {targetText(e)} · {setupText(e.setup)}{e.minRir===undefined?"":" · ≥"+e.minRir+" RIR"}{e.restSec===undefined?"":" · "+e.restSec+" s rest"}</p>
        <details><summary>Actual setup / resistance</summary><p className="tiny muted">If the setup changed, record it here. The booked prescription is unchanged.</p><SetupEditor value={x.setup} onChange={setup=>change(i,{setup})}/></details>
        {x.sets.map((s,j)=><div className="strength-set" key={j}>
          <div className="strength-row"><strong>Set {j+1} · {e.targets[j]===undefined?"Additional set":"target "+e.targets[j]+(e.measure==="seconds"?" s":"")+(e.sides==="per-side"?" each side":"")}</strong>{j>=e.targets.length&&j===x.sets.length-1&&<button type="button" className="text-button danger" onClick={()=>change(i,{sets:x.sets.slice(0,-1)})}>Remove extra set</button>}</div>
          <div className="strength-fields">
            <label>{e.sides==="per-side"?"Left":e.measure==="reps"?"Actual reps":"Actual seconds"}<input aria-label={"Set "+(j+1)+" "+(e.sides==="per-side"?"left":e.measure)} type="number" min="0" max={max} step="1" value={s.amount} onChange={v=>setChange(i,j,{amount:v.target.value})}/></label>
            {e.sides==="per-side"&&<label>Right<input aria-label={"Set "+(j+1)+" right"} type="number" min="0" max={max} step="1" value={s.right} onChange={v=>setChange(i,j,{right:v.target.value})}/></label>}
            {e.measure==="reps"&&<label>{e.sides==="per-side"?"Left RIR":"RIR (optional)"}<input type="number" min="0" max="10" step="1" value={s.rir} onChange={v=>setChange(i,j,{rir:v.target.value})}/></label>}
            {e.measure==="reps"&&e.sides==="per-side"&&<label>Right RIR<input type="number" min="0" max="10" step="1" value={s.rightRir} onChange={v=>setChange(i,j,{rightRir:v.target.value})}/></label>}
            <label>Set execution<select value={s.quality} onChange={v=>setChange(i,j,{quality:v.target.value as StrengthSetResult["quality"]})}><option value="clean">Clean</option><option value="modified">Modified</option><option value="stopped">Stopped / incomplete</option></select></label>
          </div>
          <details><summary>Different set resistance{ s.resistance?" · recorded":""}</summary><label className="checkbox-label"><input type="checkbox" checked={!!s.resistance} onChange={v=>setChange(i,j,{resistance:v.target.checked?clone(x.setup.resistance):undefined})}/> Record a different resistance for this set</label>{s.resistance&&<LoadEditor value={s.resistance} onChange={resistance=>setChange(i,j,{resistance})}/>}</details>
        </div>)}
        <button type="button" className="text-button" disabled={x.sets.length>=STRENGTH_POLICY.maxSets} onClick={()=>change(i,{sets:[...x.sets,draftSet()]})}>Add performed extra set</button>
        <label>Exercise notes (optional)<textarea rows={2} maxLength={2000} value={x.notes} onChange={v=>change(i,{notes:v.target.value})}/></label>
      </section>;
    })}
    <label>Session execution<select value={outcome} onChange={e=>setOutcome(e.target.value as StrengthSessionLog["outcome"])}><option value="full">All prescribed sets performed</option><option value="partial">Partial / incomplete session</option></select></label>
    <label>Actual duration in minutes (optional)<input type="number" min="1" max="1440" step="any" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
    <label>Actual strength focus (optional)<select value={emphasis} onChange={e=>setEmphasis(e.target.value as StrengthEmphasis|"")}><option value="">Not recorded</option>{Object.entries(emphasisLabels).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select><small>Record what you actually performed, not only what was planned.</small></label>
    <label>Whole-session RPE (optional)<input type="number" min="0" max="10" step="1" value={sessionRpe} onChange={e=>setSessionRpe(e.target.value)}/><small>Overall effort 0–10; distinct from per-set reps in reserve.</small></label>
    <label>Session notes (optional)<textarea rows={3} maxLength={4000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="button-row"><button type="submit" className="button primary">Save actual session</button><button type="button" className="button secondary" onClick={onCancel}>Cancel</button></div>
  </form>;
}
function Suggestion({e,s}:{e:StrengthExercise;s:StrengthSuggestion}){
  return <div className="strength-suggestion">
    <strong>{progressionNames[s.kind]}</strong>
    {s.last&&<p>Last · {s.last.date} · {setupText(s.last.setup)}{s.last.outcome==="partial"?" · partial session":""}: {s.last.sets.slice().sort((a,b)=>a.slot-b.slot).map(x=>"set "+x.slot+" "+lastText(s.last!.prescribed,x)).join("; ")}</p>}
    <p>Suggested targets: <strong>{targetText(e,s.targets)}</strong>. {s.reason}</p>
  </div>;
}
function BookingDetails({b,today,onSave,athlete,onRemove}:{b:StrengthBooking&{routine:StrengthRoutine};today:string;onSave:(a:AthleteState)=>boolean;athlete:AthleteState;onRemove:()=>void}){
  const [editing,setEditing]=useState(false),[error,setError]=useState("");
  const act=(fn:()=>AthleteState)=>{try{setError("");return onSave(fn());}catch(e){setError(e instanceof Error?e.message:"Could not update booking.");return false;}};
  return <article className="strength-exercise strength-booking">
    <div className="strength-row"><div><h3>{b.routine.name}</h3><p>{b.date} · {b.durationMin} min booked · {strengthBookingStatus(b)}</p></div></div>
    {b.log&&<p>{b.log.durationMin===undefined?"Actual duration not recorded":b.log.durationMin+" min actual duration"} · {b.log.outcome==="full"?"All prescribed sets reported performed":"Partial session"}</p>}
    <p className="tiny muted">Booked focus: {emphasisLabels[b.routine.emphasis??"unknown"]}{b.log?" · Actual focus: "+emphasisLabels[b.log.emphasis??"unknown"]+(b.log.sessionRpe===undefined?"":" · Session RPE "+b.log.sessionRpe+"/10"):""}</p>
    {b.routine.notes&&<p>{b.routine.notes}</p>}
    {b.routine.exercises.map(e=>{
      const actual=b.log?.exercises.find(x=>x.exerciseId===e.id),progress=b.progression?.find(x=>x.exerciseId===e.id);
      return <div key={e.id} className="strength-saved-exercise"><h4>{e.name}</h4>
        <p><strong>Target:</strong> {targetText(e)} · {setupText(e.setup)}{e.minRir===undefined?"":" · ≥"+e.minRir+" RIR"}{e.restSec===undefined?"":" · "+e.restSec+" s rest"}</p>
        {progress&&<details><summary>Approved target change · {progress.before.join("/")} → {progress.after.join("/")}</summary><p>{progress.reason}</p><p className="tiny muted">Source bookings: {progress.sourceBookingIds.join(", ")}</p></details>}
        {actual?<><p>Recorded: {setupText(actual.setup)}</p><ul>{actual.sets.slice().sort((a,b)=>a.slot-b.slot).map(s=><li key={s.slot}>Set {s.slot}: {lastText(e,s)}</li>)}</ul>{actual.notes&&<p>{actual.notes}</p>}</>:b.log?<p className="tiny muted">No recorded sets for this exercise.</p>:null}
      </div>;
    })}
    {b.log?.notes&&<p>{b.log.notes}</p>}
    {editing?<LogEditor key={b.id+":"+(b.log?.recordedAt??"new")} booking={b} onCancel={()=>setEditing(false)} onSave={input=>{
      const ok=act(()=>recordStrengthLog(athlete,b.id,b.log,input,today));if(ok)setEditing(false);return ok;
    }}/>:<div className="button-row">
      {b.date<=today&&b.status!=="skipped"&&<button type="button" className="button primary" onClick={()=>setEditing(true)}>{b.log?"Edit actual sets":"Log sets"}</button>}
      {!b.log&&<button type="button" className="button secondary" onClick={()=>act(()=>({...athlete,strength:athlete.strength.map(x=>x.id===b.id?{...x,status:b.status==="skipped"?"planned":b.status==="done"?"planned":"skipped"}:x)}))}>{b.status==="planned"?"Skip booking":"Reopen booking"}</button>}
      {b.log?<button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Remove the actual set log and reopen this booking? The original targets stay saved."))act(()=>removeStrengthLog(athlete,b.id));}}>Remove actual log</button>:<button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Remove this booking?")){if(act(()=>({...athlete,strength:athlete.strength.filter(x=>x.id!==b.id)})))onRemove();}}}>Remove booking</button>}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </article>;
}
export default function StrengthTrainingPanel({state,athlete,today,initialBookingId,onSave,onBeforeNavigate}:{state:AppState;athlete:AthleteState;today:string;initialBookingId?:string;onSave:(a:AthleteState)=>boolean;onBeforeNavigate?:()=>boolean}){
  const routines=athlete.strengthRoutines??[];
  const [view,setView]=useState<"sessions"|"routines"|"progress">("sessions");
  const [editor,setEditor]=useState<StrengthRoutine|"new">();
  const [routineId,setRoutineId]=useState(""),[bookingDate,setBookingDate]=useState(today),[minutes,setMinutes]=useState("30");
  const [selected,setSelected]=useState(initialBookingId??"");
  const [approved,setApproved]=useState<string[]>([]),[message,setMessage]=useState("");
  const [progressRoutineId,setProgressRoutineId]=useState(""),[progressExerciseId,setProgressExerciseId]=useState("");
  const routine=routines.find(r=>r.id===routineId)??routines[0],progressRoutine=routines.find(r=>r.id===progressRoutineId)??routines[0];
  const progressExercise=progressRoutine?.exercises.find(e=>e.id===progressExerciseId)??progressRoutine?.exercises[0];
  const stateWithAthlete=useMemo(()=>({...state,athlete}),[state,athlete]);
  const suggestions=useMemo(()=>routine&&/^\d{4}-\d\d-\d\d$/.test(bookingDate)?(()=>{try{return strengthSuggestions(stateWithAthlete,routine,bookingDate,today);}catch{return [];}})():[],[routine,stateWithAthlete,bookingDate,today]);
  const calendarReviews=useMemo(()=>routine?strengthCalendarReview(stateWithAthlete,routine,bookingDate,today):[],[routine,stateWithAthlete,bookingDate,today]);
  const bookings=athlete.strength.filter((b):b is StrengthBooking&{routine:StrengthRoutine}=>b.routineId==="custom-strength"&&!!b.routine).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  const chosen=bookings.find(b=>b.id===selected);
  const [limit,setLimit]=useState(20);
  const act=(fn:()=>AthleteState,success:string)=>{
    try{setMessage("");if(!onSave(fn()))return false;setMessage(success);return true;}catch(e){setMessage(e instanceof Error?e.message:"Could not save strength data.");return false;}
  };
  const changeView=(v:typeof view)=>{if(onBeforeNavigate&&!onBeforeNavigate())return;setView(v);setEditor(undefined);setMessage("");};
  const history=progressRoutine&&progressExercise?strengthHistory(athlete,progressRoutine.id,progressExercise.id,today):[];
  const nextDate=new Date(today+"T00:00:00Z");nextDate.setUTCDate(nextDate.getUTCDate()+1);
  const progressSuggestion=progressRoutine&&progressExercise?strengthSuggestions(stateWithAthlete,progressRoutine,nextDate.toISOString().slice(0,10),today).find(s=>s.exerciseId===progressExercise.id):undefined;
  return <div className="strength-training">
    <header><p className="eyebrow">EXERCISE-LEVEL TRAINING</p><h1>Strength progression</h1><p>Build your own routines, record actual sets, and review next targets against comparable previous performance. Calendar estimates and actual training remain separate.</p></header>
    <div className="workspace-tabs" role="group" aria-label="Strength workspace">{(["sessions","routines","progress"] as const).map(v=><button type="button" key={v} className={view===v?"button primary":"button secondary"} aria-pressed={view===v} onClick={()=>changeView(v)}>{v==="sessions"?"Sessions":v==="routines"?"Routines":"Progress"}</button>)}</div>
    {message&&<p className="info-strip" role="status">{message}</p>}
    {view==="routines"?<>
      {editor?<RoutineEditor key={editor==="new"?"new":editor.id+":"+editor.revision} initial={editor==="new"?undefined:editor} onCancel={()=>setEditor(undefined)} onSave={draft=>{
        const ok=act(()=>saveStrengthRoutine(athlete,draft),"Routine saved. Existing booked prescriptions were not changed.");if(ok)setEditor(undefined);return ok;
      }}/>:<><button type="button" className="button primary" onClick={()=>setEditor("new")}>Create custom routine</button>
        {!routines.length&&<p>No custom routines yet. Enter the exercises and working-set targets from your own program.</p>}
        {routines.map(r=><article className="strength-exercise" key={r.id}><h3>{r.name}</h3><p>{r.exercises.length} exercises · revision {r.revision}</p>{r.exercises.map(e=><p key={e.id}>{e.name} · {targetText(e)} · {setupText(e.setup)}</p>)}<div className="button-row"><button type="button" className="button secondary" onClick={()=>setEditor(r)}>Edit routine</button><button type="button" className="text-button" onClick={()=>{setRoutineId(r.id);setApproved([]);changeView("sessions");}}>Schedule routine</button><button type="button" className="text-button danger" onClick={()=>{if(window.confirm("Remove this reusable routine? All existing bookings and actual logs retain their original snapshots."))act(()=>({...athlete,strengthRoutines:routines.filter(x=>x.id!==r.id)}),"Routine removed.");}}>Remove routine</button></div></article>)}</>}
    </>:view==="sessions"?<>
      {chosen&&<BookingDetails key={chosen.id} b={chosen} today={today} athlete={athlete} onSave={onSave} onRemove={()=>setSelected("")}/>}
      {!routines.length?<button type="button" className="button primary" onClick={()=>changeView("routines")}>Create a routine</button>:<form className="form strength-editor" onSubmit={e=>{
        e.preventDefault();if(!routine)return;
        const chosenSuggestions=suggestions.filter(s=>approved.includes(JSON.stringify(s)));
        const ok=act(()=>scheduleStrengthRoutine(stateWithAthlete,athlete,routine.id,bookingDate,Number(minutes),today,chosenSuggestions,routine.revision),"Strength session booked with frozen targets.");
        if(ok){setApproved([]);setSelected("");}
      }}>
        <h3>Book a strength session</h3>
        <label>Routine<select value={routine?.id??""} onChange={e=>{setRoutineId(e.target.value);setApproved([]);}}>{routines.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <div className="strength-fields"><label>Date<input type="date" min="1900-01-01" max="2200-12-31" required value={bookingDate} onChange={e=>{setBookingDate(e.target.value);setApproved([]);}}/></label><label>Calendar time (minutes)<input type="number" min="1" max="1440" step="any" required value={minutes} onChange={e=>setMinutes(e.target.value)}/></label></div>
        {calendarReviews.length>0&&<section className="strength-exercise" role="status"><h4>Combined training review</h4>{calendarReviews.slice(0,4).map(r=><p key={r.id}>{r.text}</p>)}{calendarReviews.length>4&&<p>{calendarReviews.length-4} more pairings in this review.</p>}<p className="tiny muted">Additional progression targets are withheld for this date. Your authored targets and existing bookings remain unchanged.</p></section>}
        {routine?.exercises.map(e=>{
          const s=suggestions.find(x=>x.exerciseId===e.id),key=s?JSON.stringify(s):"";
          const selectable=s&&(s.kind==="repeat"||s.kind==="increase-reps"||s.kind==="review-resistance")&&JSON.stringify(e.targets)!==JSON.stringify(s.targets)&&bookingDate>=today;
          return <section className="strength-exercise" key={e.id}><h4>{e.name}</h4><p>Authored targets: {targetText(e)} · {setupText(e.setup)}</p>{s&&<Suggestion e={e} s={s}/>}
            {selectable&&<label className="checkbox-label"><input type="checkbox" checked={approved.includes(key)} onChange={v=>setApproved(old=>v.target.checked?[...old,key]:old.filter(x=>x!==key))}/> Approve these suggested targets for this booking</label>}
          </section>;
        })}
        <p className="tiny muted">Only checked, currently supported target changes are applied. A suggestion never changes resistance or the reusable routine automatically.</p>
        <button type="submit" className="button primary">Book session</button>
      </form>}
      <h3>Strength sessions</h3>
      {!bookings.length&&<p>No custom strength bookings yet.</p>}
      {bookings.slice(0,limit).map(b=><div className="strength-booking-row" key={b.id}><div><strong>{strengthBookingTitle(b)}</strong><p>{b.date} · {strengthBookingStatus(b)} · {b.durationMin} min booked</p></div><button className="button secondary" type="button" onClick={()=>{if(onBeforeNavigate&&!onBeforeNavigate())return;setSelected(b.id);}}>View / log</button></div>)}
      {bookings.length>limit&&<button type="button" className="button secondary" onClick={()=>setLimit(n=>n+20)}>Show more sessions</button>}
    </>:<>
      {!routines.length?<p>Create a routine to review exercise-level progression. Historical bookings remain accessible under Sessions.</p>:<>
        <label>Routine<select value={progressRoutine?.id??""} onChange={e=>{setProgressRoutineId(e.target.value);setProgressExerciseId("");}}>{routines.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>Exercise<select value={progressExercise?.id??""} onChange={e=>setProgressExerciseId(e.target.value)}>{progressRoutine?.exercises.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        {progressSuggestion&&progressExercise&&<section className="strength-exercise"><h3>Next exposure review</h3><Suggestion e={progressExercise} s={progressSuggestion}/><p className="tiny muted">Preview for tomorrow, using available dated observations. Set your booking date and approve targets under Sessions.</p></section>}
        <h3>Recorded exercise history</h3>
        {!history.length&&<p>No recorded exposures for this exercise.</p>}
        {history.map(x=><article className="strength-exercise" key={x.booking.id}><strong>{x.booking.date} · {strengthBookingStatus(x.booking)}</strong><p>Prescribed: {targetText(x.prescribed)} · {setupText(x.prescribed.setup)}</p>
          {x.actual?<><p>Actual: {setupText(x.actual.setup)}</p>{x.actual.sets.slice().sort((a,b)=>a.slot-b.slot).map(s=><p key={s.slot}>Set {s.slot}: {lastText(x.prescribed,s)}</p>)}</>:<p>No recorded sets for this exercise.</p>}
          <button className="text-button" type="button" onClick={()=>{setSelected(x.booking.id);changeView("sessions");}}>Open session</button></article>)}
      </>}
    </>}
    <details className="strength-methods"><summary>Progression method and evidence</summary><p>Compare the latest dated exposure with the same exercise identity, setup, resistance, set count, range, rest and intended reserve. Progress only from clean, fully recorded work. For repetitions, the minimum reported reserve across both sides governs progression. At most one previously unverified repetition is suggested; two clean top-of-range exposures prompt review of a harder setup. Holds repeat verified time only. Missing reserve, mixed load, a partial session, a long gap or reported recovery concerns withhold increases. These are app conventions, not validated physiological thresholds.</p><p><a href="https://pubmed.ncbi.nlm.nih.gov/41843416/" target="_blank" rel="noreferrer">ACSM 2026 resistance training position stand</a> · <a href="https://doi.org/10.1080/10833196.2025.2564026" target="_blank" rel="noreferrer">2025 systematic review of RIR estimation accuracy</a>.</p><p className="tiny muted">Local training state and backups, not HealthKit strength-set synchronization. No load conversion for bands, bodyweight, or assistance. No failure testing or automatic load changes.</p></details>
  </div>;
}
