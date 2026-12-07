import {strengthBookingTitle,strengthBookingStatus} from "./coaching/strengthTraining";
import {decideAdaptiveOption} from "./features/planning/adaptivePlanning";
import type {AdaptiveIntent} from "./features/planning/adaptivePlanning";
import {evaluateCoachingRules,decideCoachingRule} from "./coaching/rules";
import CoachingBriefingPanel from "./components/CoachingBriefingPanel";
import {briefingEvidence} from "./coaching/briefing";
import type {CoachingRecommendation} from "./coaching/rules";
import CoachingJournalPanel from "./features/planning/CoachingJournalPanel";
import {recordWorkoutObservation,recordRecoveryObservation,appendReviewedRule,recordBriefingObservation} from "./coaching/journal";
import WorkoutCloudPanel from "./features/connections/WorkoutCloudPanel";
import {useCloudWorkoutTracks,refreshWorkoutCloud} from "./features/connections/useCloudWorkoutTracks";
import {removeCloudCache,healthTrackId} from "./features/connections/trackCloud";
import {compactCloudTracks,isCloudBacked} from "./coaching/tracks";
import {useNativeDetailSuppression} from "./features/connections/useNativeDetailSuppression";
import {useNativeWorkoutDetailSync,stopNativeDetails} from "./features/connections/useNativeWorkoutDetailSync";
import FitnessProgressPanel from "./features/insights/FitnessProgressPanel";
import TodayWorkouts from "./components/TodayWorkouts";
import {completionIndex,displayCompletionSchedule,todayCompletionRows,completionLabel} from "./lib/sessionCompletion";
import {reconcileAutomaticMatches,saveSessionLink,removeSessionLink} from "./lib/sessionLinking";
import {currentSessionSchedule,canQuickMove,applyQuickMove} from "./lib/quickMove";
import {SessionLinkPanel,WorkoutPlanPicker,QuickMovePanel} from "./components/SessionActionPanels";
import type {SessionMatch} from "./features/insights/model";
import type {SessionCompletion} from "./lib/sessionCompletion";
import WorkoutReportPanel from "./features/insights/WorkoutReportPanel";
import WorkoutFeedbackPanel from "./features/insights/WorkoutFeedbackPanel";
import {saveWorkoutFeedback} from "./coaching/feedback";
import HistoryComparisonPanel from "./features/insights/HistoryComparisonPanel";
import TerrainPanel from "./features/insights/TerrainPanel";
import SegmentPanel from "./features/insights/SegmentPanel";
import TrackQualityPanel from "./features/insights/TrackQualityPanel";
import WorkoutFileImport from "./features/connections/WorkoutFileImport";
import NativeWorkoutTrackImport from "./features/connections/NativeWorkoutTrackImport";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Download,
  FileUp,
  Flag,
  HeartPulse,
  Leaf,
  Library,
  LoaderCircle,
  LogOut,
  Menu,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  AppState,
  Enrollment,
  PlanDefinition,
  ScheduledSession,
  Sport,
  Workout,
} from "./types";
import { plans } from "./data/plans";
import {
  buildSchedule,
  createEnrollment,
  planStartDate,
  validateEnrollment,
} from "./lib/planner";
import {
  initialState,
  loadState,
  createStateSaver,
  parseBackup,
  withoutCoachingSync,
  mergeWorkouts,
} from "./lib/storage";
import { importHealthFile } from "./lib/health";
import { weeklySeries, compareBenchmarks, formatPace } from "./lib/analytics";
import { parsePersonalPlanCsv, personalPlanTemplate } from "./lib/personalPlan";
import { addDays, dateKey, demoState } from "./lib/demo";
import { getWeekStart, orderedWeekdays } from "./lib/week";
import {
  AthleticArt,
  Empty,
  Modal,
  SourceLink,
  SportBadge,
  SportIcon,
  sportNames,
} from "./components/Primitives";
import ActivityTrend from "./components/ActivityTrend";
import WeeklyDaysEditor from "./components/WeeklyDaysEditor";
import Recovery from "./components/Recovery";
import RecoveryCheckinForm from "./components/RecoveryCheckinForm";
import { mergeRecoveryMetrics } from "./lib/recovery";
import PlanningHub, { applyAlternatives } from "./features/planning";
import PlanFit from "./features/planning/PlanFit";
import InsightsHub, { includedWorkouts } from "./features/insights";
import ConnectionsHub, {
  useConnections,
  clearSnapshots,
  recordSnapshot,
} from "./features/connections";
import { clearSyncPairing } from "./features/connections/cloud";
import {useCoachingSync} from "./features/connections/useCoachingSync";
import {useCoachingDelivery} from "./features/connections/useCoachingDelivery";
import {CoachingInbox} from "./features/connections/CoachingDeliverySettings";
import { pauseHealthCloud } from "./features/connections/healthCloud";
import { defaultConnections } from "./features/connections/model";
import AthleteHub from "./features/athlete";
import { planContentId } from "./lib/planVersion";
import { getAccountScopeEpoch } from "./lib/accountScope";
import LegacyRecovery from "./features/auth/LegacyRecovery";
import { recordSessionActivity } from "./lib/recordSessionActivity";
import PlanContinuationForm from "./components/PlanContinuationForm";
import PriorHealthReview from "./components/PriorHealthReview";

type Page = "today" | "plan" | "progress" | "recovery" | "library" | "data";
type Dialog =
  | { kind: "log"; sport?: Sport; session?: ScheduledSession }
  | { kind: "enroll"; plan: PlanDefinition }
  | { kind: "continue"; plan: PlanDefinition; enrollment?: Enrollment }
  | { kind: "review-health"; enrollment: Enrollment }
  | { kind: "weekdays"; plan: PlanDefinition; enrollment: Enrollment }
  | { kind: "session"; session: ScheduledSession }
  | { kind: "link-session"; sessionId:string; workoutId?:string }
  | { kind: "link-workout"; workoutId:string }
  | { kind: "move-session"; sessionId:string }
  | { kind: "edit"; workout: Workout }
  | { kind: "report"; workoutId: string }
  | { kind: "profile" }
  | { kind: "checkin"; date?: string }
  | { kind: "personal" }
  | { kind: "delete" }
  | null;
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const navItems = [
  { id: "today", label: "Today", icon: Leaf },
  { id: "plan", label: "My plan", icon: CalendarDays },
  { id: "progress", label: "Progress", icon: ChartNoAxesColumnIncreasing },
  { id: "recovery", label: "Recovery", icon: HeartPulse },
  { id: "library", label: "Plan library", icon: Library },
  { id: "data", label: "Your data", icon: Database },
] as const;
const prettyDate = (
  date: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
) => new Date(`${date}T12:00:00`).toLocaleDateString("en", options);
const minutes = (n: number) =>
  n >= 60
    ? `${Math.floor(n / 60)}h${n % 60 ? ` ${Math.round(n % 60)}m` : ""}`
    : `${Math.round(n)} min`;
function distanceLabel(distance: number, sport: Sport, compact = false) {
  if (sport === "swim" || distance < 1)
    return `${Math.round(distance * 1000)}${compact ? "m" : " m"}`;
  return `${Number(distance.toFixed(1))}${compact ? "k" : " km"}`;
}
function download(text: string, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function App({ accountEmail, onSignOut }: { accountEmail: string; onSignOut: () => void }) {
  const [today, setToday] = useState(() => dateKey(new Date()));
  useEffect(() => {
    const refresh = () => setToday(dateKey(new Date()));
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("trainkit-foreground", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("trainkit-foreground", refresh);
    };
  }, []);
  const [real, setReal] = useState<AppState>(initialState);
  const [demo, setDemo] = useState<AppState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [page, setPage] = useState<Page>("today");
  const [connectionSection,setConnectionSection]=useState("health");
  const [planWorkspace, setPlanWorkspace] = useState<
    "calendar" | "availability" | "athlete" | "journal"
  >("calendar");
  const [planningView, setPlanningView] = useState("week");
  const [adaptiveTarget,setAdaptiveTarget]=useState<{id:string;intent:AdaptiveIntent}>();
  const [toolkitSection, setToolkitSection] = useState("home");
  const [toolkitSessionId, setToolkitSessionId] = useState<string>();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [week, setWeek] = useState(getWeekStart(today));
  const [calendarFocus,setCalendarFocus]=useState<{date:string;nonce:number}>();
  const [pendingSessionAction,setPendingSessionAction]=useState<{check:(state:AppState)=>boolean;message:string;finish:()=>void}>();
  const [sessionActionError,setSessionActionError]=useState("");
  const pageDraftDirty = useRef(false);
  const confirmLeavePage = () => {
    if (pageDraftDirty.current && !window.confirm("Discard the unsaved entry on this screen?")) return false;
    pageDraftDirty.current = false;
    return true;
  };
  const scrollPositions = useRef<Partial<Record<Page, number>>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sportFilter, setSportFilter] = useState<Sport | "all">("all");
  const [progressWorkspace,setProgressWorkspace]=useState<"overview"|"fitness">("overview");
  const [librarySport, setLibrarySport] = useState<Sport | "all">("all");
  const [libraryMulti, setLibraryMulti] = useState(false);
  const [planSearch, setPlanSearch] = useState("");
  const [importProgress, setImportProgress] = useState<number | null>(null);
  const [importMessage, setImportMessage] = useState("");
  const importAbort = useRef<AbortController | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const mounted = useRef(true);
  const scopeEpoch = useRef(getAccountScopeEpoch());
  const accountIsCurrent = () => mounted.current && scopeEpoch.current === getAccountScopeEpoch();
  const state = demo ?? real;
  useEffect(()=>{
    if(!pendingSessionAction)return;
    setPendingSessionAction(undefined);
    if(pendingSessionAction.check(state)){setNotice(pendingSessionAction.message);pendingSessionAction.finish();}
    else setSessionActionError("The workout or calendar changed before saving. Review the current records and try again.");
  },[state,pendingSessionAction]);
   const weekStartsOn = state.profile.weekStartsOn ?? 1;
  const previousWeek = useRef({ today, weekStartsOn });
  useEffect(() => {
    const previous = previousWeek.current;
    previousWeek.current = { today, weekStartsOn };
    setWeek(value => getWeekStart(value === getWeekStart(previous.today, previous.weekStartsOn) ? today : addDays(value, 3), weekStartsOn));
  }, [weekStartsOn, today]);
  const coachingSync=useCoachingSync(real,setReal,!loaded||!persistenceReady||!!demo,!!dialog||pageDraftDirty.current);
  const coachingDelivery=useCoachingDelivery(!loaded||!persistenceReady||!!demo,real.coachingSync?.generation);
  useEffect(()=>{
    const opened=()=>{
      if(demo||!loaded||!persistenceReady)return;
      if(pageDraftDirty.current||dialog){setNotice("A coaching review is available on Today. Finish your current entry before opening it.");return;}
      setPage("today");
      window.scrollTo({top:0,behavior:"instant"});
    };
    window.addEventListener("trainkit-coaching-push",opened);
    return()=>window.removeEventListener("trainkit-coaching-push",opened);
  },[demo,loaded,persistenceReady,dialog]);
  useConnections(
    real,
    setReal,
    !loaded || !persistenceReady || !!demo,
    setError,
  );
  useNativeWorkoutDetailSync(real,setReal,!loaded||!persistenceReady||!!demo,today,dialog?.kind==="report"?dialog.workoutId:undefined,!!dialog&&dialog.kind!=="report");
  useCloudWorkoutTracks(real,setReal,!loaded||!persistenceReady||!!demo,today,dialog?.kind==="report"?dialog.workoutId:undefined,!!dialog&&dialog.kind!=="report");
  useNativeDetailSuppression(real,!loaded||!persistenceReady||!!demo);
  const analysisState = useMemo(
    () => ({
      ...state,
      workouts: includedWorkouts(state.workouts, state.insights),
    }),
    [state],
  );
  const latestWorkout = useMemo(()=>[...analysisState.workouts].filter(w=>w.date<=today).sort((a,b)=>b.date.localeCompare(a.date)||(b.startDate??"").localeCompare(a.startDate??"")||a.id.localeCompare(b.id))[0],[analysisState.workouts,today]);
  const reportWorkout = dialog?.kind==="report" ? state.workouts.find(w=>w.id===dialog.workoutId) : undefined;
  const allPlans = useMemo(
    () => [...plans, ...(state.personalPlans ?? [])],
    [state.personalPlans],
  );
  const libraryPlans = plans
    .filter(
      (p) =>
        p.mode === "embedded" &&
        (libraryMulti
          ? p.multiSport
          : librarySport === "all" ||
            (!p.multiSport && p.sport === librarySport)),
    )
    .filter((p) => {
      const text =
        `${p.id} ${p.title} ${p.provider} ${p.summary}`.toLowerCase();
      return planSearch
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .every((word) => text.includes(word));
    })
    .sort((a, b) => {
      const rank = (p: PlanDefinition) =>
        p.progression === "skills"
          ? -3
          : p.id === "swimathon-400"
            ? -2
            : p.id === "bc-sofa50" || p.id === "se-fitness"
              ? 1
              : 0;
      return rank(a) - rank(b);
    });
  const baseSchedule = useMemo(
    () =>
      applyAlternatives(
        buildSchedule(state.enrollments, state.overrides, state.personalPlans),
        state.planning,
        state.personalPlans,
      ),
    [state.enrollments, state.overrides, state.personalPlans, state.planning],
  );
  // Reconcile after the current import/sync batch and never while the
  // athlete is selecting a link, editing a workout or moving a session.
  useEffect(()=>{
    if(!loaded||!persistenceReady||demo||dialog||pageDraftDirty.current)return;
    const timer=window.setTimeout(()=>{
      if(!accountIsCurrent()||pageDraftDirty.current)return;
      setReal(current=>reconcileAutomaticMatches(current,currentSessionSchedule(current),today));
    },500);
    return()=>window.clearTimeout(timer);
  },[loaded,persistenceReady,demo,dialog,today,page,real.workouts,real.insights,real.enrollments,real.overrides,real.personalPlans,real.planning]);
  const completion = useMemo(()=>completionIndex(state,baseSchedule,today),[state,baseSchedule,today]);
  const linkedSessionIds=useMemo(()=>new Set((state.insights?.matches??[]).map(m=>m.sessionId)),[state.insights?.matches]);
  const actionSession=dialog?.kind==="link-session"||dialog?.kind==="move-session"?baseSchedule.find(s=>s.id===dialog.sessionId):undefined;
  const linkWorkout=dialog?.kind==="link-workout"?state.workouts.find(w=>w.id===dialog.workoutId):undefined;
  const schedule = useMemo(()=>displayCompletionSchedule(baseSchedule,completion),[baseSchedule,completion]);
  const todayRows = useMemo(()=>todayCompletionRows(state,baseSchedule,completion,today),[state,baseSchedule,completion,today]);
  const coachingRecommendations=useMemo(()=>page==="today"||page==="plan"&&planWorkspace==="journal"?evaluateCoachingRules(state,baseSchedule,today):[],[state,baseSchedule,today,page,planWorkspace]);
   const sessionCompletion = dialog?.kind==="session"?completion.get(dialog.session.id):undefined;
  const editSession = dialog?.kind==="session"?(sessionCompletion?.session??dialog.session):undefined;
  const update = (fn: (s: AppState) => AppState) => {
    pageDraftDirty.current = false;
    if (demo) setDemo((s) => fn(s!));
    else setReal(fn);
  };
  const queueSessionAction=(action:(current:AppState)=>AppState,check:(current:AppState)=>boolean,message:string,finish:()=>void)=>{
    if(pendingSessionAction)throw new Error("A workout change is already being saved.");
    const next=action(state);
    setSessionActionError("");
    update(current=>{
      if(current===state)return next;
      try{return action(current);}catch{return current;}
    });
    setPendingSessionAction({check,message,finish});
  };
  const openSessionLink=(session:ScheduledSession,workoutId?:string)=>{setSessionActionError("");setDialog({kind:"link-session",sessionId:session.id,workoutId});};
  const openWorkoutLink=(workout:Workout)=>{
    const match=state.insights?.matches.find(m=>m.workoutId===workout.id);
    const s=match?baseSchedule.find(s=>s.id===match.sessionId):undefined;
    if(s)openSessionLink(s,workout.id);else{setSessionActionError("");setDialog({kind:"link-workout",workoutId:workout.id});}
  };
  const openQuickMove=(session:ScheduledSession)=>{setSessionActionError("");setDialog({kind:"move-session",sessionId:session.id});};
  useEffect(() => {
    let active = true;
    mounted.current = true;
    loadState()
      .then((s) => {
        if (active && accountIsCurrent()) {
          setReal(s);
          setPersistenceReady(true);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active && accountIsCurrent()) {
          setError(
            `Could not read browser storage: ${String(e)}. You can still use Trainkit this visit.`,
          );
          setLoaded(true);
        }
      });
    return () => {
      active = false;
      mounted.current = false;
      importAbort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!loaded || !persistenceReady || !accountIsCurrent()) return;
    const save = createStateSaver();
    saveQueue.current = saveQueue.current
      .then(() => save(real))
      .catch(() => {
        if (accountIsCurrent()) setError(
          "Changes could not be saved to this browser. Download a backup from Your data.",
        );
      });
  }, [real, loaded, persistenceReady]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  const weekSessions = schedule.filter(
    (s) => s.date >= week && s.date <= addDays(week, 6),
  );
  const plannedMinutes =
    weekSessions
      .filter((s) => s.status !== "skipped" && !(s.beforeContinuation && s.status === "planned"))
      .reduce((n, s) => n + (s.durationMin ?? 0), 0) +
    (state.athlete?.strength ?? [])
      .filter(
        (s) =>
          s.date >= week &&
          s.date <= addDays(week, 6) &&
          s.status !== "skipped",
      )
      .reduce((n, s) => n + s.durationMin, 0);
  const unknownMinutes = weekSessions.filter(
    (s) => s.status !== "skipped" && !(s.beforeContinuation && s.status === "planned") && s.durationMin === undefined,
  ).length;
  const currentWeek = getWeekStart(today, weekStartsOn);
  const recorded = analysisState.workouts.filter(
    (w) => w.date >= currentWeek && w.date <= addDays(currentWeek, 6),
  );
  const next = schedule.find((s) => s.date >= today && s.status === "planned" && !s.beforeContinuation);
  const todayCheck = state.checkIns.find((c) => c.date === today);
  const budget = state.profile.weeklyBudgetMin;
  const setOverride = (
    s: ScheduledSession,
    value: AppState["overrides"][string],
  ) =>
    update((st) => {
      const alternatives = { ...st.planning?.alternatives };
      const changedBlock =
        !!s.substitutionSource &&
        value.durationMin !== undefined &&
        value.durationMin !== s.durationMin;
      if (changedBlock) delete alternatives[s.id];
      return {
        ...st,
        planning:
          changedBlock && st.planning
            ? { ...st.planning, alternatives }
            : st.planning,
        overrides: {
          ...st.overrides,
          [s.id]: { ...st.overrides[s.id], ...value },
        },
      };
    });
  const navigate = (p: Page) => {
    if (!confirmLeavePage()) return;
    scrollPositions.current[page] = window.scrollY;
    setPage(p);
    requestAnimationFrame(() => {
      document.getElementById("main-content")?.focus({ preventScroll: true });
      window.scrollTo({ top: scrollPositions.current[p] ?? 0, behavior: "instant" });
    });
  };
  const handleImport = async (file: File) => {
    if (demo) {
      setError("Exit the demo to import into your personal data.");
      return;
    }
    const controller = new AbortController();
    importAbort.current = controller;
    setImportProgress(0);
    setImportMessage("Reading your export on this device…");
    setError("");
    try {
      const data = await importHealthFile(
        file,
        (progress) => { if (accountIsCurrent()) setImportProgress(progress); },
        controller.signal,
      );
      if (!accountIsCurrent()) return;
      setReal((s) => {
        const metrics = new Map(
          s.dailyMetrics.map((m) => [`${m.date}|${m.source}`, m]),
        );
        data.dailyMetrics.forEach((m) =>
          metrics.set(`${m.date}|${m.source}`, m),
        );
        return {
          ...s,
          workouts: mergeWorkouts(s.workouts, data.workouts),
          dailyMetrics: [...metrics.values()].sort((a, b) =>
            a.date.localeCompare(b.date),
          ),
          recoveryMetrics: mergeRecoveryMetrics(
            s.recoveryMetrics ?? [],
            data.recoveryMetrics ?? [],
          ),
          lastImport: {
            importedAt: new Date().toISOString(),
            workouts: data.workouts.length,
            warnings: data.warnings,
          },
        };
      });
      setImportMessage(
        `Import complete. Found ${data.workouts.length} supported workouts, ${data.dailyMetrics.length} resting heart rate records and ${data.recoveryMetrics?.length ?? 0} sleep/HRV daily records. Repeated records are deduplicated.`,
      );
    } catch (e) {
      if (!accountIsCurrent()) return;
      setImportMessage("");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (accountIsCurrent()) {
        setImportProgress(null);
        importAbort.current = null;
      }
    }
  };
  const uploadBackup = async (file: File) => {
    try {
      const restored = parseBackup(await file.text());
      if (!accountIsCurrent()) return;
      await recordSnapshot(real, new Date(), true);
      if (!accountIsCurrent()) return;
      coachingSync.stop();
      await pauseHealthCloud();
      if (!accountIsCurrent()) return;
      setReal({
        ...restored,
        connections: {
          ...(restored.connections ?? defaultConnections()),
          healthEnabled: false,
          healthCloudPaused: true,
          healthStatus: "idle",
        },
      });
      setPersistenceReady(true);
      setNotice("Backup restored to your personal data.");
    } catch (e) {
      if (!accountIsCurrent()) return;
      setError(
        e instanceof Error ? e.message : "Could not restore this backup.",
      );
    }
  };
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate("today");
          }}
        >
          <span className="brand-mark">
            <span />
            <span />
            <span />
          </span>
          trainkit
        </a>
        <div className="workspace-label">YOUR EVERYDAY ENDURANCE</div>
        <nav aria-label="Main navigation">
          {navItems.map((n) => (
            <button
              key={n.id}
              className={`nav-link ${page === n.id ? "active" : ""}`}
              onClick={() => navigate(n.id)}
              aria-current={page === n.id ? "page" : undefined}
            >
              <n.icon size={20} />
              {n.label}
              {n.id === "library" ? (
                <span className="new-pill">EXPLORE</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-badge">
            <ShieldCheck size={18} />
            <div>
              <strong>Where your data is stored</strong>
              <span>You control your training data.</span>
            </div>
          </div>
          <button
            className="profile-button"
            onClick={() => setDialog({ kind: "profile" })}
          >
            <span className="avatar">
              {state.profile.name
                ? state.profile.name.charAt(0).toUpperCase()
                : "Y"}
            </span>
            <span>
              <strong>{state.profile.name || "Your training space"}</strong>
              <small>Time & preferences</small>
            </span>
            <Settings2 size={17} />
          </button>
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <span className="mobile-brand" aria-hidden="true">
            <span className="brand-mark">
              <span />
              <span />
              <span />
            </span>
            trainkit
          </span>
          <strong className="mobile-page-title">{navItems.find(n => n.id === page)?.label}</strong>
          <div className="breadcrumb">
            Your training space <span>/</span>{" "}
            {navItems.find((n) => n.id === page)?.label}
          </div>
          <div className="topbar-right">
            <div className="account-control">
              <span className="account-email" title={accountEmail}>{accountEmail}</span>
              <span className="account-mobile-email" title={accountEmail}>{accountEmail}</span>
              <button className="account-signout" onClick={() => { if (confirmLeavePage()) onSignOut(); }} aria-label={`Sign out of ${accountEmail}`}><LogOut size={14} /> Sign out</button>
            </div>
            <span className="device-status">
              <span /> On-device storage
            </span>
            <button
              className="icon-button profile-entry"
              aria-label="Profile and settings"
              onClick={() => setDialog({ kind: "profile" })}
            >
              <Settings2 size={18} />
            </button>
            <button
              className="button small primary"
              onClick={() => setDialog({ kind: "log" })}
            >
              <Plus size={16} /> Log activity
            </button>
          </div>
        </header>
        {demo ? (
          <div className="demo-banner">
            <span>
              <Sparkles size={16} />
              <strong>Demo space</strong>
              <span>Illustrative data. Your personal space is separate.</span>
            </span>
            <button
              onClick={() => {
                setDemo(null);
                setNotice("Back in your personal space.");
              }}
            >
              Exit demo <X size={15} />
            </button>
          </div>
        ) : null}
        <main id="main-content" tabIndex={-1} onInputCapture={event => {
          if (event.target instanceof Element && event.target.closest("form")) pageDraftDirty.current = true;
        }} onChangeCapture={event => {
          if (event.target instanceof Element && event.target.closest("form")) pageDraftDirty.current = true;
        }}>
          {error ? (
            <div className="alert error" role="alert">
              <span>{error}</span>
              <button
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          ) : null}
          {!loaded ? (
            <div className="loading">
              <LoaderCircle className="spin" /> Loading your training…
            </div>
          ) : (
            <>
              {page === "today" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">
                        {prettyDate(today, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                      </p>
                      <h1>{state.profile.name ? `Hi, ${state.profile.name}` : "Today"}</h1>
                      <p>{todayRows.sessions.length||todayRows.unlinked.length ? "Today’s training, actual completion and the week ahead." : next ? "Your next session and the week ahead." : state.enrollments.length ? "Your recorded training and the week ahead." : "Choose a plan to build your training week."}</p>
                    </div>
                    <button
                      className="button secondary"
                      onClick={() => setDialog({ kind: "profile" })}
                    >
                      <Clock3 size={16} /> {minutes(budget)} / week{" "}
                      <Settings2 size={14} />
                    </button>
                  </div>
                  {!state.enrollments.length && <section className="hero-panel">
                    <div className="hero-copy">
                      <span className="hero-kicker">
                        <span /> RUN · RIDE · SWIM
                      </span>
                      <h2>
                        {state.enrollments.length
                          ? "Your next session"
                          : "Plan your training.\nMake it fit your week."}
                      </h2>
                      <p>
                        {state.enrollments.length
                          ? "Move, shorten or skip sessions to fit your week."
                          : "Choose a running, cycling or swimming plan, then pick your training days."}
                      </p>
                      <div className="hero-actions">
                        <button
                          className="button lime"
                          onClick={() =>
                            next
                              ? setDialog({ kind: "session", session: next })
                              : navigate("library")
                          }
                        >
                          {next ? "See next session" : "Find your first plan"}
                          <ArrowRight size={17} />
                        </button>
                        {!demo && !state.enrollments.length ? (
                          <button
                            className="hero-demo"
                            onClick={() => setDemo(demoState())}
                          >
                            Explore demo <ArrowUpRight size={15} />
                          </button>
                        ) : null}
                      </div>
                      <div className="hero-sports">
                        {(["run", "bike", "swim"] as Sport[]).map((s) => (
                          <span key={s}>
                            <SportIcon sport={s} size={16} />
                            {sportNames[s]}
                          </span>
                        ))}
                      </div>
                    </div>
                    <AthleticArt />
                  </section>}
                  <div className="today-actions">
                    <button className="button primary" onClick={() => setDialog({ kind: "log" })}><Plus size={17} /> Log activity</button>
                    <button className="button secondary" onClick={() => { setToolkitSection("review"); setPlanWorkspace("athlete"); navigate("plan"); }}>Review week</button>
                  </div>
                  <TodayWorkouts today={today} sessions={todayRows.sessions} unlinked={todayRows.unlinked} onSession={session=>setDialog({kind:"session",session})} onReport={workout=>setDialog({kind:"report",workoutId:workout.id})} onLink={openSessionLink} onMove={openQuickMove} onLinkWorkout={openWorkoutLink}/>
                  {(state.athlete?.strength??[]).some(b=>b.date===today)&&<section className="panel"><p className="eyebrow">STRENGTH TODAY</p><h3>Strength sessions</h3>
                    {(state.athlete?.strength??[]).filter(b=>b.date===today).map(b=><div key={b.id} className="strength-booking-row"><div><strong>{strengthBookingTitle(b)}</strong><p>{b.durationMin} min booked · {strengthBookingStatus(b)}{b.log?.durationMin===undefined?"":" · "+b.log.durationMin+" min actual"}</p></div><button type="button" className="button secondary" onClick={()=>{if(confirmLeavePage()){setToolkitSection("strength");setToolkitSessionId(b.id);setPlanWorkspace("athlete");navigate("plan");}}}>{b.log?"View strength log":b.routine&&b.status!=="skipped"?"View / log sets":"View strength"}</button></div>)}
                  </section>}
                  <CoachingInbox controller={coachingDelivery} onSettings={()=>{setConnectionSection("delivery");navigate("data");}} onReport={id=>setDialog({kind:"report",workoutId:id})} hasWorkout={id=>state.workouts.some(w=>w.id===id)}/>
                  <CoachingBriefingPanel state={state} schedule={baseSchedule} today={today} recommendations={coachingRecommendations}
                    actions={{
                      onSession:id=>{const session=baseSchedule.find(s=>s.id===id);if(session)setDialog({kind:"session",session});},
                      onReport:id=>setDialog({kind:"report",workoutId:id}),
                      onStrength:id=>{setToolkitSection("strength");setToolkitSessionId(id);setPlanWorkspace("athlete");navigate("plan");},
                      onFuel:id=>{setToolkitSection("fuel");setToolkitSessionId(id);setPlanWorkspace("athlete");navigate("plan");},
                    }}
                    onJournal={()=>{setPlanWorkspace("journal");navigate("plan");}}
                    onCheckin={()=>setDialog({kind:"checkin",date:today})}
                    onRecovery={()=>navigate("recovery")}
                    onCalendar={()=>{setPlanWorkspace("calendar");setWeek(getWeekStart(today,weekStartsOn));navigate("plan");}}
                    onSave={(briefing,kind)=>{
                      try{
                        const input={date:briefing.date,kind,periodEnd:kind==="daily"?briefing.date:briefing.friday.end,evidence:briefingEvidence(briefing,kind)};
                        const next=recordBriefingObservation(state,input);
                        if(next===state){setNotice("This exact briefing is already saved.");return;}
                        update(current=>current===state?next:recordBriefingObservation(current,input));
                        setNotice("Coaching briefing saved to the journal. No plan changes made.");
                      }catch(e){setError(e instanceof Error?e.message:"Could not save the coaching briefing.");}
                    }}/>
                  <div className="dashboard-columns">
                    <section className="week-section">
                      <SectionHeading
                        title="This week"
                        action={
                          <button
                            className="text-button"
                            onClick={() => navigate("plan")}
                          >
                            View calendar <ArrowRight size={15} />
                          </button>
                        }
                      />
                      <WeekCalendar
                        week={week}
                        weekStartsOn={weekStartsOn}
                        onWeekStartChange={value => update(current => ({ ...current, profile: { ...current.profile, weekStartsOn: value } }))}
                        focusDate={calendarFocus} linkedSessionIds={linkedSessionIds} onLink={openSessionLink} onMove={openQuickMove}
                        sessions={weekSessions}
                        onChange={setWeek}
                        onSession={(s) =>
                          setDialog({ kind: "session", session: s })
                        }
                      />
                      <div className="budget-row">
                        <div>
                          <Clock3 size={17} />
                          <strong>{minutes(plannedMinutes)} planned</strong>
                          <span>of {minutes(budget)} available</span>
                        </div>
                        <button
                          className="text-button"
                          onClick={() => setDialog({ kind: "profile" })}
                        >
                          Edit budget
                        </button>
                      </div>
                      <div
                        className={`budget-track ${plannedMinutes > budget ? "over" : ""}`}
                      >
                        <span
                          style={{
                            width: `${Math.min(100, (plannedMinutes / budget) * 100)}%`,
                          }}
                        />
                      </div>
                      {plannedMinutes > budget ? (
                        <p className="warning-text">
                          {minutes(plannedMinutes - budget)} over your weekly
                          budget. Adjust any session to make room.
                        </p>
                      ) : null}
                      {unknownMinutes ? (
                        <p className="muted tiny">
                          {unknownMinutes} session
                          {unknownMinutes > 1 ? "s have" : " has"} no published
                          duration and {unknownMinutes > 1 ? "are" : "is"}{" "}
                          excluded from this total. Add your estimated duration.
                        </p>
                      ) : null}
                    </section>
                    <section className="next-section">
                      <SectionHeading
                        title="Next session"
                        action={
                          <span className="tiny muted">
                            ONE SESSION AT A TIME
                          </span>
                        }
                      />
                      {next ? (
                        <button
                          className={`next-workout ${next.sport}`}
                          onClick={() =>
                            setDialog({ kind: "session", session: next })
                          }
                        >
                          <div className="row-between">
                            <SportBadge sport={next.sport} />
                            <ArrowUpRight size={19} />
                          </div>
                          <p className="next-date">
                            {prettyDate(next.date, {
                              weekday: "long",
                              month: "short",
                              day: "numeric",
                            })}
                          </p>
                          <h3>{next.title}</h3>
                          <p className="next-details">
                            {next.durationMin !== undefined
                              ? minutes(next.durationMin)
                              : "Duration not set"}
                            {next.distanceKm !== undefined
                              ? ` · ${distanceLabel(next.distanceKm, next.sport)}`
                              : ""}
                          </p>
                          <span className="workout-footer">
                            View workout <ArrowRight size={15} />
                          </span>
                        </button>
                      ) : (
                        <div className="next-empty">
                          <Flag size={25} />
                          <h3>No upcoming sessions</h3>
                          <p>{state.enrollments.length?"No remaining planned sessions were found in your calendar.":"Add a plan to schedule your next session."}</p>
                          <button
                            className="text-button"
                            onClick={() => navigate("library")}
                          >
                            Explore plans <ArrowRight size={15} />
                          </button>
                        </div>
                      )}
                    </section>
                  </div>
                  <div className="dashboard-bottom">
                    <section className="checkin-card">
                      <div className="round-icon">
                        <Leaf size={22} />
                      </div>
                      <div>
                        <h3>
                          {todayCheck
                            ? "Today’s check-in"
                            : "How do you feel today?"}
                        </h3>
                        <p>
                          {todayCheck
                            ? `Fatigue ${todayCheck.fatigue}/5 · Stress ${todayCheck.stress}/5 · Soreness ${todayCheck.soreness}/5`
                            : "Record your fatigue, stress and soreness. Sleep and other details are optional."}
                        </p>
                      </div>
                      <button
                        className="button secondary"
                        onClick={() => setDialog({ kind: "checkin" })}
                      >
                        {todayCheck ? "Edit check-in" : "Check in"}
                        <ArrowRight size={15} />
                      </button>
                      <button
                        className="text-button"
                        onClick={() => navigate("recovery")}
                      >
                        View recovery <ArrowRight size={15} />
                      </button>
                    </section>
                    <section className="week-stat">
                      <span className="eyebrow">RECORDED THIS WEEK</span>
                      <div>
                        <strong>
                          {minutes(
                            recorded.reduce((sum, w) => sum + w.durationMin, 0),
                          )}
                        </strong>
                        <span>{recorded.length} {recorded.length === 1 ? "activity" : "activities"}</span>
                      </div>
                      <button
                        className="text-button"
                        onClick={() => navigate("progress")}
                      >
                        See your progress <ArrowRight size={14} />
                      </button>
                    </section>
                  </div>
                  {latestWorkout&&latestWorkout.date!==today&&<section className="panel report-latest">
                    <div><span className="eyebrow">POST-WORKOUT REVIEW</span><h3>{sportNames[latestWorkout.sport]} · {prettyDate(latestWorkout.date)}</h3>
                      <p>{minutes(latestWorkout.durationMin)}{latestWorkout.distanceKm===undefined?"":" · "+distanceLabel(latestWorkout.distanceKm,latestWorkout.sport)}. Review your latest dated activity.</p></div>
                    <button type="button" className="button primary" onClick={()=>setDialog({kind:"report",workoutId:latestWorkout.id})}>View workout report <ArrowRight size={16}/></button>
                  </section>}
                  <div className="page-footnote">
                    <span>YOUR PLAN CAN CHANGE.</span>
                    <span>
                      Open a session to change its date or status.
                    </span>
                  </div>
                </>
              ) : null}
              {page === "plan" ? (
                <>
                  <div
                    className="workspace-tabs"
                    role="group"
                    aria-label="Plan workspace"
                  >
                    {(
                      [
                        ["calendar", "Calendar"],
                        ["availability", "Fit my week"],
                        ["athlete", "Athlete toolkit"],
                        ["journal", "Coaching journal"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        className={`button ${planWorkspace === id ? "primary" : "secondary"}`}
                        key={id}
                        aria-pressed={planWorkspace === id}
                        onClick={() => { if (confirmLeavePage()) setPlanWorkspace(id); }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {planWorkspace === "availability" ? (
                    <PlanningHub
                      initialView={planningView}
                      adaptiveSessionId={adaptiveTarget?.id}
                      adaptiveIntent={adaptiveTarget?.intent}
                      onAdaptiveDecision={(option,decision,day)=>{
                        const next=decideAdaptiveOption(state,option,decision,day);
                        update(current=>{if(current===state)return next;try{return decideAdaptiveOption(current,option,decision,day);}catch{return current;}});
                      }}
                      onViewChange={setPlanningView}
                      selectedWeek={week}
                      onWeekChange={setWeek}
                      state={state}
                      schedule={schedule}
                      onChange={(next) => update(() => next)}
                      onOpenSession={(session) =>
                        setDialog({ kind: "session", session })
                      }
                    />
                  ) : null}
                  {planWorkspace === "athlete" ? (
                    <AthleteHub
                      key={toolkitSection+":"+(toolkitSessionId??"")}
                      initialTab={toolkitSection}
                      onBeforeNavigate={confirmLeavePage}
                      onTabChange={tab => { setToolkitSection(tab); setToolkitSessionId(undefined); }}
                      sessionId={toolkitSessionId}
                      onAthleteChange={(expected,next)=>update(current=>current.athlete===expected?{...current,athlete:next}:current)}
                      state={state}
                      schedule={schedule}
                      onChange={(next) => update(() => next)}
                    />
                  ) : null}
                  {planWorkspace === "journal" ? <CoachingJournalPanel state={state} today={today} recommendations={coachingRecommendations} onRuleReview={(recommendation,input)=>{
                    const next=decideCoachingRule(state,baseSchedule,today,recommendation,input.disposition,input.note);
                    if(next!==state){const record=next.coaching!.decisions[0];update(current=>current===state?next:appendReviewedRule(current,record));}setNotice("Coaching review recorded. No schedule changes made.");
                  }} onRuleAction={(r:CoachingRecommendation)=>{
                    if(r.action==="workout"&&r.workoutId){setDialog({kind:"report",workoutId:r.workoutId});return;}
                    if(r.action==="checkin"){setDialog({kind:"checkin",date:today});return;}
                    if(r.action==="recovery"){navigate("recovery");return;}
                    if(r.action==="progress"){setProgressWorkspace("overview");navigate("progress");return;}
                    if(r.action==="planning"&&confirmLeavePage()){
                      const target=baseSchedule.find(s=>s.id===r.sessionId);
                      setAdaptiveTarget(target?{id:target.id,intent:r.ruleId==="symptoms"?"hold":r.ruleId==="recovery"?"recovery":"move"}:undefined);
                      if(target)setWeek(getWeekStart(target.date,weekStartsOn));
                      setPlanningView("adjust");setPlanWorkspace("availability");
                    }
                  }} onChange={next=>update(()=>next)} onReport={workoutId=>setDialog({kind:"report",workoutId})} onPlanHistory={()=>{if(confirmLeavePage()){setPlanningView("adjust");setPlanWorkspace("availability");}}}/> : null}
                  {planWorkspace === "calendar" ? (
                    <>
                      <div className="page-heading">
                        <div>
                          <p className="eyebrow">
                            YOUR TRAINING CALENDAR
                          </p>
                          <h1>My plan</h1>
                          <p>
                            See your sessions, change training days, and adjust the week ahead.
                          </p>
                        </div>
                        <button
                          className="button primary"
                          onClick={() => navigate("library")}
                        >
                          <Plus size={17} /> Add a plan
                        </button>
                      </div>
                      <section className="panel calendar-panel">
                        <WeekCalendar
                          week={week}
                          weekStartsOn={weekStartsOn}
                          onWeekStartChange={value => update(current => ({ ...current, profile: { ...current.profile, weekStartsOn: value } }))}
                          focusDate={calendarFocus} linkedSessionIds={linkedSessionIds} onLink={openSessionLink} onMove={openQuickMove}
                          sessions={weekSessions}
                          onChange={setWeek}
                          onSession={(s) =>
                            setDialog({ kind: "session", session: s })
                          }
                          expanded
                        />
                        <div className="budget-row">
                          <div>
                            <Clock3 size={17} />
                            <strong>
                              {minutes(plannedMinutes)} scheduled
                            </strong>
                            <span>/ {minutes(budget)} budget</span>
                          </div>
                          {plannedMinutes > budget ? (
                            <span className="warning-text">Over budget</span>
                          ) : null}
                        </div>
                        {unknownMinutes ? (
                          <p className="muted tiny">
                            {unknownMinutes} {unknownMinutes === 1 ? "session has" : "sessions have"} no duration and {unknownMinutes === 1 ? "is" : "are"} excluded from this total. Open a session to add an estimated duration.
                          </p>
                        ) : null}
                      </section>
                      {(state.athlete?.strength ?? []).some(
                        (s) => s.date >= week && s.date <= addDays(week, 6),
                      ) ? (
                        <section className="panel athlete-hub">
                          <h2>Strength this week</h2>
                          {(state.athlete?.strength ?? [])
                            .filter(
                              (s) =>
                                s.date >= week && s.date <= addDays(week, 6),
                            )
                            .map((s) => (
                              <p key={s.id}>
                                {prettyDate(s.date)} · {strengthBookingTitle(s)}
                                · {s.durationMin} min booked · {strengthBookingStatus(s)}
                              </p>
                            ))}
                          <button
                            className="button secondary"
                            onClick={() => {
                              setToolkitSection("strength");
                              setToolkitSessionId(undefined);
                              setPlanWorkspace("athlete");
                            }}
                          >
                            View strength sessions
                          </button>
                        </section>
                      ) : null}
                      <SectionHeading
                        title="Your plans"
                        subtitle="Manage the plans in your calendar."
                      />
                      {!state.enrollments.length ? (
                        <Empty
                          title="You haven’t added a plan yet"
                          action={
                            <button
                              className="button primary"
                              onClick={() => navigate("library")}
                            >
                              Find a plan <ArrowRight size={16} />
                            </button>
                          }
                        >
                          Choose a published programme for your sport, then
                          choose the days that work for you.
                        </Empty>
                      ) : (
                        <div className="enrolled-list">
                          {state.enrollments.map((e) => {
                            const p = allPlans.find((p) => p.id === e.planId);
                            if (!p) return null;
                            const ss = schedule.filter(
                              (s) => s.enrollmentId === e.id,
                            );
                            const done = ss.filter(
                              (s) => s.status === "done",
                            ).length;
                            const currentLesson =
                              p.progression === "skills"
                                ? (ss.find((s) => s.status !== "done") ??
                                  ss.at(-1))
                                : undefined;
                            return (
                              <article className="enrolled-plan" key={e.id}>
                                <SportBadge sport={p.sport} />
                                <div>
                                  <h3>{p.title}</h3>
                                  <p>
                                    {p.provider} · Started{" "}
                                    {prettyDate(e.startDate)}
                                    {p.progression === "skills"
                                      ? " · At your pace"
                                      : e.trainingDays.length
                                        ? ` · Original days: ${e.trainingDays.map((d) => dayNames[d]).join(", ")}`
                                        : " · Source calendar"}
                                  </p>
                                  <span className="tiny muted">
                                    {done} of{" "}
                                    {p.progression === "skills"
                                      ? p.sessions.length
                                      : ss.length}{" "}
                                    {p.progression === "skills"
                                      ? "skills reviewed with your instructor"
                                      : "sessions completed"}{" "}

                                    {ss.some((s) => s.modified)
                                      ? ` · ${ss.filter((s) => s.modified).length} adjusted`
                                      : ""}
                                  </span>
                                </div>
                                {currentLesson ? (
                                  <button
                                    className="button secondary"
                                    onClick={() =>
                                      setDialog({
                                        kind: "session",
                                        session: currentLesson,
                                      })
                                    }
                                  >
                                    {done === p.sessions.length
                                      ? "Review course"
                                      : "Open current lesson"}
                                    <ArrowRight size={16} />
                                  </button>
                                ) : (
                                  <button
                                    className="button secondary"
                                    onClick={() =>
                                      setDialog({
                                        kind: "weekdays",
                                        plan: p,
                                        enrollment: e,
                                      })
                                    }
                                  >
                                    <Settings2 size={16} /> Change weekly days
                                  </button>
                                )}
                                {p.progression !== "skills" && p.mode === "embedded" ? (
                                  <div className="plan-continuation-actions">
                                    <button className="text-button" onClick={() => setDialog({ kind: "continue", plan: p, enrollment: e })}>Continue from a specific workout</button>
                                    {e.continueFrom ? <button className="text-button" onClick={() => setDialog({ kind: "review-health", enrollment: e })}>Review earlier Health activities</button> : null}
                                    {e.continueFrom ? <p className="tiny muted">Continuing from {prettyDate(e.continueFrom.date)} · {ss.filter(item => item.beforeContinuation && item.status === "planned").length} earlier sessions to review</p> : null}
                                  </div>
                                ) : null}
                                <details>
                                  <summary>Optional reference</summary>
                                  <SourceLink href={p.sourceUrl} />
                                </details>
                                <button
                                  className="icon-button"
                                  aria-label={`Remove ${p.title} from calendar`}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Remove ${p.title} from your calendar? Recorded activities will stay.`,
                                      )
                                    ) {
                                      update((s) => ({
                                        ...s,
                                        enrollments: s.enrollments.filter(
                                          (x) => x.id !== e.id,
                                        ),
                                      }));
                                      setNotice(
                                        "Plan removed. Recorded activities kept.",
                                      );
                                    }
                                  }}
                                >
                                  <Trash2 size={17} />
                                </button>
                              </article>
                            );
                          })}
                        </div>
                      )}
                      <div className="info-strip">
                        <CircleHelp size={19} />
                        <p>
                          Move, shorten or skip sessions as needed. Marking a
                          session done updates your calendar. Choose{" "}
                          <strong>Log activity</strong> to record its duration,
                          distance or effort.
                        </p>
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}
              {page === "library" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">A GOOD PLACE TO BEGIN</p>
                      <h1>Plan library</h1>
                      <p>
                        Choose a built-in plan. Every scheduled workout is here
                        in the app.
                      </p>
                    </div>
                  </div>
                  <SportFilters
                    value={librarySport}
                    onChange={(sport) => {
                      setLibrarySport(sport);
                      setLibraryMulti(false);
                    }}
                    multi={libraryMulti}
                    onMulti={() => {
                      setLibraryMulti(true);
                      setLibrarySport("all");
                    }}
                    label="Filter plans by sport"
                  />
                  {librarySport === "swim" ? (
                    <div className="info-strip">
                      <CircleHelp size={19} />
                      <p>
                        Cannot swim a length yet? The learn-to-swim course
                        starts with water confidence and supported skills, with
                        a qualified instructor in the water. Once you can swim
                        25 m safely, Swimathon 400 m builds swimming fitness.
                      </p>
                    </div>
                  ) : librarySport === "bike" ? (
                    <div className="info-strip">
                      <CircleHelp size={19} />
                      <p>
                        The indoor plans below are made for a trainer. Choose by
                        weekly time and starting ability; some include hard
                        intervals. Warm-ups, sets, recoveries and cool-downs are
                        available in each workout. Trainkit does not control
                        your trainer.
                      </p>
                    </div>
                  ) : null}
                  <label className="search-field library-search">
                    <span className="sr-only">Search built-in plans</span>
                    <input
                      type="search"
                      placeholder="Search plans, coaches or distances…"
                      value={planSearch}
                      onChange={(e) => setPlanSearch(e.target.value)}
                    />
                  </label>
                  <p className="tiny muted">
                    {libraryPlans.length} ready-to-use{" "}
                    {libraryPlans.length === 1 ? "plan" : "plans"}. Choose one
                    to preview its workouts and start.
                  </p>
                  <div className="plan-grid">
                    {libraryPlans.map((p) => (
                      <PlanCard
                        key={p.id}
                        plan={p}
                        onAdd={() => setDialog({ kind: "enroll", plan: p })}
                      />
                    ))}
                  </div>
                  {!libraryPlans.length ? (
                    <p className="empty">
                      No built-in plans match. Try another coach or clear the
                      search.
                    </p>
                  ) : null}
                </>
              ) : null}
              {page === "recovery" ? (
                <Recovery
                  state={state}
                  schedule={baseSchedule}
                  onOpenStrength={id=>{if(confirmLeavePage()){setToolkitSection("strength");setToolkitSessionId(id);setPlanWorkspace("athlete");navigate("plan");}}}
                  onOpenEndurance={e=>{if(e.kind==="recorded")setDialog({kind:"report",workoutId:e.id});else{const s=baseSchedule.find(x=>x.id===e.id);if(s)setDialog({kind:"session",session:s});}}}
                  onViewProgress={()=>navigate("progress")}
                  onSaveObservation={context=>{update(st=>recordRecoveryObservation(st,context));setNotice("Recovery observation saved in Coaching journal.");}}
                  today={today}
                  onCheckIn={(date) => setDialog({ kind: "checkin", date })}
                  onDeleteCheckIn={(date) => {
                    if (
                      window.confirm(
                        `Delete your recovery check-in for ${prettyDate(date)}? This cannot be undone without a backup.`,
                      )
                    ) {
                      update((s) => ({
                        ...s,
                        checkIns: s.checkIns.filter((c) => c.date !== date),
                      }));
                      setNotice("Recovery check-in deleted.");
                    }
                  }}
                  onViewPlan={() => navigate("plan")}
                  onViewData={() => navigate("data")}
                  onLogActivity={() => setDialog({ kind: "log" })}
                />
              ) : null}
              {page === "progress" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">THE WORK YOU PUT IN</p>
                      <h1>Progress</h1>
                      <p>
                        Your training time, trends and recorded activities.
                      </p>
                    </div>

                  </div>
                  <div className="workspace-tabs" role="group" aria-label="Progress workspace">
                    <button type="button" className={`button ${progressWorkspace==="overview"?"primary":"secondary"}`} aria-pressed={progressWorkspace==="overview"} onClick={()=>{if(confirmLeavePage())setProgressWorkspace("overview");}}>Overview</button>
                    <button type="button" className={`button ${progressWorkspace==="fitness"?"primary":"secondary"}`} aria-pressed={progressWorkspace==="fitness"} onClick={()=>{if(confirmLeavePage())setProgressWorkspace("fitness");}}>Fitness</button>
                  </div>
                  {progressWorkspace==="fitness"?<FitnessProgressPanel state={state} schedule={schedule} today={today} onReport={workoutId=>setDialog({kind:"report",workoutId})}/>:<>
                  <SportFilters value={sportFilter} onChange={setSportFilter} />
                  <Progress
                    activityTools={<>
                  <details className="advanced-section">
                    <summary>Workout details & plan matches</summary>
                  <InsightsHub
                    state={state}
                    sportFilter={sportFilter}
                    schedule={schedule}
                    onChange={(next) => update(() => next)}
                    onReport={w=>setDialog({kind:"report",workoutId:w.id})}
                  />
                  </details>
                    </>}
                    state={analysisState}
                    sport={sportFilter}
                    onRecovery={() => navigate("recovery")}
                    onEdit={(w) => setDialog({ kind: "edit", workout: w })}
                    onReport={w=>setDialog({kind:"report",workoutId:w.id})}
                    onDelete={(w) => {
                      if (
                        window.confirm(
                          `Delete this ${sportNames[w.sport].toLowerCase()} activity from ${prettyDate(w.date)}?`,
                        )
                      ) {
                        update((s) => ({
                          ...s,
                          workouts: s.workouts.filter((x) => x.id !== w.id),
                        }));
                        setNotice("Activity deleted.");
                      }
                    }}
                  /></>}

                </>
              ) : null}
              {page === "data" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">YOUR RECORDS. YOUR CONTROL.</p>
                      <h1>Connections & data</h1>
                      <p>
                        Manage Apple Health, calendars and your backups.
                      </p>
                    </div>

                  </div>
                  <ConnectionsHub
                    state={state}
                    onChange={(next) => update(() => next)}
                    disabled={!!demo}
                    coachingSync={coachingSync}
                    coachingDelivery={coachingDelivery}
                    initialSection={connectionSection}
                  />
                  <details className="advanced-section">
                    <summary>Import files, download backups & delete data</summary>
                  <div className="data-grid">
                    <section className="panel import-panel">
                      <span className="data-icon">
                        <Database size={28} />
                      </span>
                      <h2>Import an Apple Health file</h2>
                      <p>
                        Import an export file to see your running, cycling,
                        swimming, daily resting heart rate, sleep and HRV SDNN
                        alongside your manual logs.
                      </p>
                      <div className="snapshot-label">
                        FILE IMPORT · UPLOAD A NEW FILE TO UPDATE
                      </div>
                      <ol className="import-steps">
                        <li>
                          <span>1</span>Open Health on your iPhone and tap your
                          profile picture.
                        </li>
                        <li>
                          <span>2</span>Choose Export All Health Data, then save
                          the export to Files.
                        </li>
                        <li>
                          <span>3</span>Select the ZIP, or its extracted
                          export.xml, below.
                        </li>
                      </ol>
                      {demo ? (
                        <p className="alert">
                          Exit the demo to import personal health records.
                        </p>
                      ) : (
                        <label
                          className={`button primary file-button ${importProgress !== null ? "disabled" : ""}`}
                        >
                          <FileUp size={17} />
                          {importProgress !== null
                            ? "Processing on this device…"
                            : "Choose Health export"}
                          <input
                            type="file"
                            accept=".zip,.xml,application/zip,text/xml"
                            disabled={importProgress !== null}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleImport(f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </label>
                      )}
                      {importProgress !== null ? (
                        <div className="import-progress" role="status">
                          <progress max={100} value={importProgress} />
                          <span>
                            {Math.round(importProgress)}% · Processing locally
                          </span>
                          <button
                            className="text-button"
                            onClick={() => importAbort.current?.abort()}
                          >
                            Cancel import
                          </button>
                        </div>
                      ) : null}
                      {importMessage ? (
                        <p className="import-result" role="status">
                          {importMessage}
                        </p>
                      ) : null}
                      {state.lastImport ? (
                        <div className="last-import">
                          <Check size={17} />
                          <div>
                            <strong>
                              Last imported{" "}
                              {new Date(
                                state.lastImport.importedAt,
                              ).toLocaleDateString()}
                            </strong>
                            <p>
                              {state.lastImport.workouts} supported workouts
                              found. Import a new export whenever you want to
                              refresh.
                            </p>
                            {state.lastImport.warnings.length ? (
                              <details>
                                <summary>
                                  {state.lastImport.warnings.length} import
                                  note(s)
                                </summary>
                                <ul>
                                  {state.lastImport.warnings.map((w, i) => (
                                    <li key={i}>{w}</li>
                                  ))}
                                </ul>
                              </details>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      <p className="tiny muted">
                        Your file is processed locally. The raw export is not
                        retained. Only supported activity records and daily
                        resting heart rate, sleep totals and HRV SDNN are saved.
                        Export time-zone offsets are used to preserve the
                        recorded day.
                      </p>
                      <SourceLink href="https://support.apple.com/en-by/guide/iphone/iph5ede58c3d/ios">
                        Apple export instructions
                      </SourceLink>
                    </section>
                    <div className="data-side">
                      <WorkoutFileImport state={state} disabled={!!demo || importProgress !== null} onChange={next => update(() => next)} />
                      <section className="panel">
                        <h3>Import your own schedule</h3>
                        <p>
                          Optionally import a CSV schedule you already own.
                          Built-in plans are ready to start in the Plan library.
                        </p>
                        <button
                          className="button secondary"
                          onClick={() => setDialog({ kind: "personal" })}
                        >
                          <FileUp size={16} /> Add custom schedule
                        </button>
                      </section>
                      <section className="panel">
                        <ShieldCheck size={24} className="green" />
                        <h3>Where your data is stored</h3>
                        <p>
                          Plans, manual logs and imported files are saved on this device.
                          Connected Apple Health records sync to your Trainkit account.
                          Device transfer uploads an encrypted backup when you choose to.
                        </p>
                        <p className="tiny muted">
                          Browser storage can be cleared or evicted. A different
                          browser or device has its own separate records. Keep
                          regular backups.
                        </p>
                      </section>
                      <section className="panel">
                        <h3>Download or restore a backup</h3>
                        <p>
                          {state.workouts.length} recorded {state.workouts.length === 1 ? "activity" : "activities"} ·{" "}
                          {state.enrollments.length} {state.enrollments.length === 1 ? "plan" : "plans"} ·{" "}
                          {state.checkIns.length} {state.checkIns.length === 1 ? "check-in" : "check-ins"}
                        </p>
                        <button
                          className="button secondary full"
                          onClick={() =>
                            download(
                              JSON.stringify(withoutCoachingSync(compactCloudTracks(state)), null, 2),
                              `trainkit-${demo ? "demo-" : ""}${today}.json`,
                            )
                          }
                        >
                          <Download size={16} /> Download JSON backup
                        </button>
                        <label
                          className={`button secondary full file-button ${demo ? "disabled" : ""}`}
                        >
                          <FileUp size={16} /> Restore backup
                          <input
                            type="file"
                            accept=".json,application/json"
                            disabled={!!demo}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (
                                f &&
                                window.confirm(
                                  "Replace your personal training data with this backup? Download a current backup first if you want to keep it.",
                                )
                              )
                                void uploadBackup(f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </label>
                        <p className="tiny muted">
                          A backup contains training summaries, unsynced original tracks and references to acknowledged cloud recordings. Cloud recordings remain in your account; this is not an independent archive of the full cloud history.
                          Store it somewhere private. Restoring replaces this
                          device’s personal records.
                        </p>
                      </section>
                      {!demo ? <LegacyRecovery /> : null}
                      {!demo && window.location.hostname === "trainkit.dev" ? (
                        <section className="panel">
                          <h3>Used the earlier Trainkit address?</h3>
                          <p>Your old browser records stay at the original address. Open recovery in this browser to download a backup, then review it before restoring it to this account.</p>
                          <a className="button secondary" href="https://trainkit-gamma.vercel.app/?recover-device=1" target="_blank" rel="noopener noreferrer">Recover earlier device data <ArrowUpRight size={16} /></a>
                        </section>
                      ) : null}
                      <section className="panel danger-panel">
                        <h3>Delete data from this device</h3>
                        <p>
                          Delete imported Health records, or clear all training data from this device.
                        </p>
                        <button
                          className="text-button"
                          disabled={!!demo}
                          onClick={async () => {
                            if (
                              window.confirm(
                                "Delete imported Health workouts, resting heart rate, sleep and HRV? Manual logs, recovery check-ins and plans will stay.",
                              )
                            ) {
                              try {
                              await pauseHealthCloud();
                              if (!accountIsCurrent()) return;
                              setReal((s) => ({
                                ...s,
                                workouts: s.workouts.filter(
                                  (w) => w.source !== "apple-health",
                                ),
                                dailyMetrics: [],
                                recoveryMetrics: [],
                                lastImport: undefined,
                                connections: {
                                      ...(s.connections ?? defaultConnections()),
                                      healthEnabled: false,
                                      healthCloudPaused: true,
                                      healthStatus: "idle",
                                      healthMessage:
                                        "Health import deleted. Automatic refresh stopped; enable it again when wanted.",
                                    },
                              }));
                              setNotice("Imported Health records deleted from this device. Cloud records remain until deleted in Apple Health sync.");
                              } catch { setError("Health sync could not be stopped. Try again before deleting local records."); }
                            }
                          }}
                        >
                          Delete Health import
                        </button>
                        <button
                          className="text-button danger"
                          disabled={!!demo}
                          onClick={() => setDialog({ kind: "delete" })}
                        >
                          Delete all personal data <Trash2 size={14} />
                        </button>
                      </section>
                    </div>
                  </div>
                  </details>

                </>
              ) : null}
            </>
          )}
        </main>
        <nav className="bottom-nav" aria-label="Mobile navigation">
          {navItems.filter(n => n.id !== "library" && n.id !== "data").map((n) => (
            <button
              key={n.id}
              className={page === n.id ? "active" : ""}
              aria-current={page === n.id ? "page" : undefined}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={21} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
      </div>
      {notice ? (
        <div className="toast" role="status">
          <Check size={18} />
          {notice}
        </div>
      ) : null}
      {dialog?.kind === "log" ? (
        <Modal
          key="log"
          title="Log activity"
          subtitle="Enter the date and duration. Add any other details you want to keep."
          onClose={() => setDialog(null)}
        >
          <LogForm
            sport={dialog.sport}
            session={dialog.session}
            onSave={(w, outcome) => {
              update((s) => dialog.session
                ? recordSessionActivity(s, dialog.session, w, outcome ?? "full")
                : ({ ...s, workouts: mergeWorkouts(s.workouts, [w]) }));
              setDialog({kind:"report",workoutId:w.id});
              setNotice("Activity saved.");
            }}
          />
        </Modal>
      ) : null}
      {dialog?.kind==="report" ? (
        <Modal key={"report:"+dialog.workoutId} title="Workout report" subtitle="Recorded evidence, athlete feedback and current plan context." wide onClose={()=>setDialog(null)}>
          {reportWorkout?<><div className="button-row"><button className="button secondary" type="button" onClick={()=>openWorkoutLink(reportWorkout)}>{state.insights?.matches.some(m=>m.workoutId===reportWorkout.id)?"Manage plan link":"Link to planned workout"}</button></div><WorkoutCloudPanel state={state} workout={reportWorkout} disabled={!!demo} onManage={()=>{setDialog(null);navigate("data");}} onDeleteLocal={id=>update(st=>({...st,workouts:st.workouts.map(w=>w.id===id?{...w,cloudTrack:undefined,...(isCloudBacked(w)?{track:undefined,nativeDetailsDisabled:true}:{})}:w)}))}/><section className="panel"><h3>Fueling and hydration</h3><button className="button secondary" type="button" onClick={()=>{setDialog(null);setToolkitSessionId(reportWorkout.id);setToolkitSection("fuel");setPlanWorkspace("athlete");navigate("plan");}}>Log or review actual intake</button></section><WorkoutReportPanel state={state} schedule={schedule} workoutId={reportWorkout.id} onSaveObservation={report=>{update(st=>recordWorkoutObservation(st,report));setNotice("Workout observation saved in Coaching journal.");}} onOpenJournal={()=>{setDialog(null);setPlanWorkspace("journal");navigate("plan");}} onEdit={()=>setDialog({kind:"edit",workout:reportWorkout})}/></>:<p>This activity is no longer available. Close this report and select another activity.</p>}
        </Modal>
      ):null}
      {dialog?.kind === "edit" ? (
        <Modal
          title="Edit your activity."
          subtitle="Update the activity details or add a label to compare similar workouts."
          onClose={() => setDialog(null)}
        >
          {guard=><><button type="button" className="button secondary" onClick={()=>guard(()=>setDialog({kind:"report",workoutId:dialog.workout.id}))}>View complete workout report <ArrowRight size={16}/></button>
          <NativeWorkoutTrackImport key={dialog.workout.id} state={state} workout={dialog.workout} disabled={!!demo} onChange={next => {
            update(() => next); setDialog({kind:"report",workoutId:dialog.workout.id}); setNotice("Original HealthKit workout samples saved locally.");
          }} />
          <WorkoutFeedbackPanel key={dialog.workout.id} state={state} schedule={schedule} workout={dialog.workout} onSave={(feedback,rpe)=>{
            const id=dialog.workout.id;
            update(st=>saveWorkoutFeedback(st,id,feedback,rpe));
            setDialog({kind:"report",workoutId:id});setNotice("Workout feedback saved.");
          }} />
          <HistoryComparisonPanel key={dialog.workout.id} state={state} workout={dialog.workout} />
          {dialog.workout.track && <TrackQualityPanel track={dialog.workout.track} sport={dialog.workout.sport} />}
          {dialog.workout.track && <TerrainPanel workout={dialog.workout} />}
          {dialog.workout.track && <SegmentPanel state={state} schedule={schedule} workout={dialog.workout} onSave={segmentReview=>{
            const id=dialog.workout.id;
            update(st=>({...st,workouts:st.workouts.map(w=>w.id===id?{...w,segmentReview}:w)}));
            setDialog({kind:"report",workoutId:id});setNotice("Reviewed workout blocks saved.");
          }} />}
          {dialog.workout.track && <div className="info-strip">
            <p>{dialog.workout.track.points.length.toLocaleString()} raw samples are saved with this activity.</p>
            <button className="text-button danger" onClick={() => {
              if (!window.confirm("Remove the local raw recording from this activity? The summary and notes remain. If it is cloud-synced, the cloud copy remains until you delete it in the report.")) return;
              const workoutId = dialog.workout.id;
              update(st => ({ ...st, workouts: st.workouts.map(w => w.id === workoutId ? { ...w, track: undefined, nativeDetailsDisabled: true } : w) }));
              const id=healthTrackId(dialog.workout);if(id)void removeCloudCache(id).catch(()=>{});
              refreshWorkoutCloud();setDialog(null); setNotice("Local raw track removed. Automatic detailed import is disabled for this activity.");
            }}>Remove raw track</button>
          </div>}
          <LogForm
            existing={dialog.workout}
            sport={dialog.workout.sport}
            onSave={(w) => {
              update((s) => ({
                ...s,
                workouts: s.workouts.map((x) => (x.id === w.id ? w : x)),
              }));
              setDialog(null);
              setNotice("Activity updated.");
            }}
          /></>}
        </Modal>
      ) : null}
      {dialog?.kind === "enroll" ? (
        <Modal
          title="Set up your plan"
          subtitle={dialog.plan.title}
          onClose={() => setDialog(null)}
        >
          {guard => <>{dialog.plan.progression !== "skills" && dialog.plan.mode === "embedded" ? (
            <p><button className="button secondary" onClick={() => guard(() => setDialog({ kind: "continue", plan: dialog.plan }))}>Already started? Continue from a workout <ArrowRight size={17} /></button></p>
          ) : null}
          <EnrollmentForm
            plan={dialog.plan}
            state={analysisState}
            customPlans={state.personalPlans}
            onSave={(start, days) => {
              const e = createEnrollment(
                dialog.plan.id,
                start,
                days,
                state.personalPlans,
              );
              update((s) => ({ ...s, enrollments: [...s.enrollments, e] }));
              const firstSession = buildSchedule([e], {}, state.personalPlans)[0];
              setWeek(getWeekStart(firstSession?.date ?? start, weekStartsOn));
              setPlanWorkspace("calendar");
              setDialog(null);
              navigate("plan");
              setNotice(
                dialog.plan.progression === "skills"
                  ? "Your course is ready. Begin with your instructor."
                  : "Your plan has a place in the calendar.",
              );
            }}
          />
          </>}
        </Modal>
      ) : null}
      {dialog?.kind === "continue" ? (
        <Modal title="Continue your plan" subtitle={dialog.plan.title} onClose={() => setDialog(null)} wide>
          {guard => <PlanContinuationForm
            plan={dialog.plan}
            state={state}
            enrollment={dialog.enrollment}
            onCancel={() => guard(() => setDialog(null))}
            onSave={(nextState) => {
              const enrollment = dialog.enrollment
                ? nextState.enrollments.find(item => item.id === dialog.enrollment!.id)
                : nextState.enrollments.at(-1);
              if (!enrollment?.continueFrom) return;
              update(current => ({ ...current, enrollments: nextState.enrollments, overrides: nextState.overrides }));
              setWeek(getWeekStart(enrollment.continueFrom.date, weekStartsOn));
              setPlanWorkspace("calendar");
              navigate("plan");
              setDialog({ kind: "review-health", enrollment });
              setNotice("Your next workout is scheduled. You can review earlier sessions to confirm what you completed.");
            }}
          />}
        </Modal>
      ) : null}
      {dialog?.kind === "review-health" ? (
        <Modal title="Review earlier workouts" subtitle="Compare your planned workouts with Apple Health activities, then confirm what you completed." onClose={() => setDialog(null)} wide>
          <PriorHealthReview
            state={state}
            schedule={schedule}
            enrollment={state.enrollments.find(item => item.id === dialog.enrollment.id) ?? dialog.enrollment}
            onChange={nextState => update(current => ({ ...current, insights: nextState.insights, overrides: nextState.overrides }))}
          />
        </Modal>
      ) : null}
      {dialog?.kind === "weekdays" ? (
        <Modal
          title="Make the days work for you."
          subtitle={dialog.plan.title}
          onClose={() => setDialog(null)}
          wide
        >
          <WeeklyDaysEditor
            schedule={schedule}
            enrollment={dialog.enrollment}
            weekStartsOn={weekStartsOn}
            plan={dialog.plan}
            today={today}
            onSave={(changes) => {
              update((s) => {
                const overrides = { ...s.overrides };
                for (const change of changes)
                  overrides[change.id] = {
                    ...overrides[change.id],
                    date: change.to,
                  };
                return { ...s, overrides };
              });
              if (changes[0]) setWeek(getWeekStart(changes[0].to, weekStartsOn));
              setDialog(null);
              setNotice(
                `Updated ${changes.length} ${changes.length === 1 ? "session" : "sessions"}.`,
              );
            }}
          />
        </Modal>
      ) : null}
      {dialog?.kind==="link-session" ? (
        <Modal key={"link-session:"+dialog.sessionId} title="Link recorded workout" subtitle="Select the actual activity for this planned workout." onClose={()=>setDialog(null)}>
          {guard=><>{sessionActionError&&<p className="alert error" role="alert">{sessionActionError}</p>}{actionSession?<SessionLinkPanel state={state} session={actionSession} today={today} initialWorkoutId={dialog.workoutId} busy={!!pendingSessionAction}
            onSave={input=>queueSessionAction(current=>saveSessionLink(current,currentSessionSchedule(current),input,today),
              current=>current.insights?.matches.some(m=>m.sessionId===input.sessionId&&m.workoutId===input.workoutId&&m.outcome===input.outcome&&!m.origin)===true,
              "Workout linked.",()=>setDialog({kind:"session",session:actionSession}))}
            onRemove={expected=>queueSessionAction(current=>removeSessionLink(current,expected),current=>!current.insights?.matches.some(m=>m.sessionId===expected.sessionId),"Workout unlinked.",()=>setDialog({kind:"session",session:actionSession}))}
            onReport={id=>guard(()=>setDialog({kind:"report",workoutId:id}))}
            onLog={()=>guard(()=>setDialog({kind:"log",sport:actionSession.sport,session:actionSession}))}/>:<p>This session is no longer on your calendar.</p>}</>}
        </Modal>
      ):null}
      {dialog?.kind==="link-workout" ? (
        <Modal key={"link-workout:"+dialog.workoutId} title="Link to planned workout" subtitle="Choose which planned workout this recording belongs to." onClose={()=>setDialog(null)}>
          {sessionActionError&&<p className="alert error" role="alert">{sessionActionError}</p>}
          {linkWorkout?<WorkoutPlanPicker state={state} schedule={baseSchedule} workout={linkWorkout} today={today} busy={!!pendingSessionAction}
            onChoose={s=>openSessionLink(s,linkWorkout.id)}
            onRemove={expected=>queueSessionAction(current=>removeSessionLink(current,expected),current=>!current.insights?.matches.some(m=>m.sessionId===expected.sessionId),"Old plan link removed.",()=>{})}/>:<p>This recording is no longer available.</p>}
        </Modal>
      ):null}
      {dialog?.kind==="move-session" ? (
        <Modal key={"move-session:"+dialog.sessionId} title="Reschedule workout" subtitle="Pick a new day. Review any calendar or training conflicts before saving." onClose={()=>setDialog(null)}>
          {sessionActionError&&<p className="alert error" role="alert">{sessionActionError}</p>}
          {actionSession?<QuickMovePanel state={state} schedule={baseSchedule} session={actionSession} today={today} busy={!!pendingSessionAction}
            onMove={preview=>queueSessionAction(current=>applyQuickMove(current,preview,today),current=>current.overrides[preview.sessionId]?.date===preview.to,
              "Workout moved to "+prettyDate(preview.to,{weekday:"short",month:"short",day:"numeric"})+".",()=>{
                setWeek(getWeekStart(preview.to,weekStartsOn));setCalendarFocus(previous=>({date:preview.to,nonce:(previous?.nonce??0)+1}));setDialog(null);
              })}/>:<p>This session is no longer on your calendar.</p>}
        </Modal>
      ):null}
      {dialog?.kind === "session" && editSession ? (
        <Modal key={"session:"+editSession.id}
          title={editSession.title}
          subtitle={`${sportNames[editSession.sport]} · ${prettyDate(editSession.date, { weekday: "long", month: "long", day: "numeric" })}`}
          onClose={() => setDialog(null)}
        >
          {guard => <SessionForm
            session={editSession}
            completion={sessionCompletion}
            onLink={editSession.status!=="skipped"||sessionCompletion?.match?()=>guard(()=>openSessionLink(editSession)):undefined}
            onReschedule={canQuickMove(state,editSession)?()=>guard(()=>openQuickMove(editSession)):undefined}
            onReport={sessionCompletion?.workout ? ()=>guard(()=>setDialog({kind:"report",workoutId:sessionCompletion.workout!.id})) : undefined}
            plan={allPlans.find((p) =>
              state.enrollments.some(
                (e) =>
                  e.id === dialog.session.enrollmentId && e.planId === p.id,
              ),
            )}
            onSave={(value) => {
              setOverride(editSession, value);
              setDialog(null);
              setNotice("Session updated.");
            }}
            onLog={() => guard(() => setDialog({ kind: "log", sport: editSession.sport, session: editSession }))}
            onFuel={() => guard(() => {
              setToolkitSessionId(dialog.session.id); setToolkitSection("fuel"); setPlanWorkspace("athlete");
              setDialog(null); navigate("plan");
            })}
            onChoosePlan={() => guard(() => {
              setDialog(null);
              setLibrarySport(dialog.session.sport);
              setLibraryMulti(false);
              setPlanSearch("");
              navigate("library");
            })}
          />}
        </Modal>
      ) : null}
      {dialog?.kind === "profile" ? (
        <Modal
          title="Profile & settings"
          subtitle="Choose how much time you have for training each week."
          onClose={() => setDialog(null)}
        >
          {guard => <><div className="settings-links">
            <button className="button secondary" onClick={() => guard(() => { setDialog(null); navigate("data"); })}>Connections & data <ArrowRight size={16} /></button>
            <button className="button secondary" onClick={() => guard(() => { setDialog(null); navigate("library"); })}>Plan library <ArrowRight size={16} /></button>
            <p className="tiny muted">Signed in as {accountEmail}</p>
            <button className="text-button" onClick={() => guard(onSignOut)}><LogOut size={16} /> Sign out</button>
          </div>
          <ProfileForm
            state={state}
            onSave={(profile) => {
              update((s) => ({ ...s, profile }));
              setDialog(null);
              setNotice("Your preferences are saved.");
            }}
          />
          </>}
        </Modal>
      ) : null}
      {dialog?.kind === "checkin" ? (
        <Modal
          title="Daily recovery check-in"
          subtitle="Rate your fatigue, stress and soreness. Everything else is optional."
          onClose={() => setDialog(null)}
        >
          <RecoveryCheckinForm
            date={dialog.date ?? today}
            today={today}
            entries={state.checkIns}
            existing={state.checkIns.find(
              (c) => c.date === (dialog.date ?? today),
            )}
            onSave={(c) => {
              update((s) => ({
                ...s,
                checkIns: [
                  ...s.checkIns.filter((entry) => entry.date !== c.date),
                  c,
                ].sort((a, b) => a.date.localeCompare(b.date)),
              }));
              setDialog(null);
              setNotice("Check-in saved.");
            }}
          />
        </Modal>
      ) : null}
      {dialog?.kind === "personal" ? (
        <Modal
          title="Import your own schedule"
          subtitle="For a plan you own or have permission to use."
          onClose={() => setDialog(null)}
        >
          <PersonalPlanForm
            onSave={(p) => {
              update((s) => ({
                ...s,
                personalPlans: [...(s.personalPlans ?? []), p],
              }));
              setDialog({ kind: "enroll", plan: p });
            }}
          />
        </Modal>
      ) : null}
      {dialog?.kind === "delete" ? (
        <Modal
          title="Delete your personal training data?"
          subtitle="This removes your records, local recovery points and saved pairing code from this device. Coaching sync is paused. Delete cloud coaching, Health records and encrypted cloud versions separately in Your data if you also want to remove remote copies."
          onClose={() => setDialog(null)}
        >
          <p>Download a JSON backup first if you would like to keep a copy.</p>
          <div className="form-actions">
            <button
              className="button secondary"
              onClick={() => setDialog(null)}
            >
              Keep my data
            </button>
            <button
              className="button danger-button"
              onClick={async () => {
                try {
                coachingSync.stop();
                await pauseHealthCloud();
                if (!accountIsCurrent()) return;
                stopNativeDetails();
                await clearSnapshots();
                  await removeCloudCache();
                if (!accountIsCurrent()) return;
                await clearSyncPairing();
                if (!accountIsCurrent()) return;
                setReal({ ...initialState(), connections: { healthEnabled: false, healthStatus: "idle", healthCloudPaused: true } });
                setPersistenceReady(true);
                setDialog(null);
                setNotice("Personal training data deleted from this device. Remote copies remain until separately deleted.");
                } catch { setError("Could not stop sync and clear this device. Retry while signed in."); }
              }}
            >
              <Trash2 size={16} /> Delete all data
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        <h2>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}
function WeekCalendar({
  week,
  sessions,
  onChange,
  onSession,
  onLink,onMove,linkedSessionIds,focusDate,
  expanded = false,
  weekStartsOn = 1,
  onWeekStartChange,
}: {
  week: string;
  weekStartsOn?: 0 | 1;
  onWeekStartChange?: (value: 0 | 1) => void;
  sessions: ScheduledSession[];
  onChange: (d: string) => void;
  onSession: (s: ScheduledSession) => void;
  onLink?: (s:ScheduledSession)=>void;
  onMove?: (s:ScheduledSession)=>void;
  linkedSessionIds?:Set<string>;
  focusDate?:{date:string;nonce:number};
  expanded?: boolean;
}) {
  const today = dateKey(new Date());
  const [selectedDate, setSelectedDate] = useState(focusDate?.date??today);
  useEffect(()=>{if(focusDate)setSelectedDate(focusDate.date);},[focusDate]);
  const activeDate = selectedDate >= week && selectedDate <= addDays(week, 6) ? selectedDate : week;
  const daySessions = sessions.filter(session => session.date === activeDate);
  return (
    <div className={`week-calendar ${expanded ? "expanded" : ""}`}>
      <div className="calendar-toolbar">
        <strong>
          {prettyDate(week)} — {prettyDate(addDays(week, 6))}
        </strong>
        {onWeekStartChange ? <label className="calendar-week-start">Week starts
          <select aria-label="Week starts" value={weekStartsOn} onChange={event => onWeekStartChange(Number(event.target.value) === 0 ? 0 : 1)}>
            <option value={0}>Sunday</option><option value={1}>Monday</option>
          </select>
        </label> : null}
        <div>
          <button
            className="text-button"
            onClick={() => onChange(getWeekStart(today, weekStartsOn))}
          >
            This week
          </button>
          <button
            className="icon-button"
            aria-label="Previous week"
            onClick={() => onChange(addDays(week, -7))}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="icon-button"
            aria-label="Next week"
            onClick={() => onChange(addDays(week, 7))}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="mobile-week">
        <div className="week-day-selector" role="group" aria-label="Choose a day">
          {Array.from({ length: 7 }, (_, i) => {
            const date = addDays(week, i);
            const count = sessions.filter(session => session.date === date).length;
            return <button key={date} aria-pressed={activeDate === date} aria-label={`${prettyDate(date, { weekday: "long", month: "short", day: "numeric" })}, ${count} ${count === 1 ? "session" : "sessions"}`} onClick={() => setSelectedDate(date)}>
              <span>{dayNames[new Date(`${date}T12:00:00`).getDay()]}</span><strong>{Number(date.slice(-2))}</strong><span aria-hidden="true">{count ? "•" : "·"}</span>
            </button>;
          })}
        </div>
        <div className="day-agenda">
          <h3>{prettyDate(activeDate, { weekday: "long", month: "short", day: "numeric" })}</h3>
          {daySessions.length ? daySessions.map(session => <div className="agenda-session-wrap" key={session.id}><button className={`agenda-session ${session.sport}`} onClick={() => onSession(session)}>
            <SportIcon sport={session.sport} /><span><strong>{session.title}</strong><small>{session.durationMin !== undefined ? minutes(session.durationMin) : "Duration not specified"} · {session.beforeContinuation && session.status === "planned" ? "Unconfirmed history" : session.status === "done" ? "Completed" : session.status === "skipped" ? "Skipped" : "Planned"}</small></span><ChevronRight size={18} />
          </button>{(onLink||onMove)&&<div className="agenda-quick-actions">{onLink&&(session.status!=="skipped"||linkedSessionIds?.has(session.id))&&<button type="button" className="text-button" onClick={()=>onLink(session)}>{linkedSessionIds?.has(session.id)?"Manage link":"Link workout"}</button>}{onMove&&session.status==="planned"&&!session.beforeContinuation&&!linkedSessionIds?.has(session.id)&&<button type="button" className="text-button" onClick={()=>onMove(session)}>Reschedule</button>}</div>}</div>) : <p className="muted">No sessions scheduled for this day.</p>}
        </div>
      </div>
      <div className="calendar-grid">
        {Array.from({ length: 7 }, (_, i) => {
          const date = addDays(week, i);
          const ss = sessions.filter((s) => s.date === date);
          return (
            <div
              className={`calendar-day ${date === today ? "is-today" : ""}`}
              key={date}
            >
              <div className="day-title">
                <span>{dayNames[new Date(`${date}T12:00:00`).getDay()]}</span>
                <strong>{Number(date.slice(-2))}</strong>
              </div>
              <div className="day-sessions">
                {ss.length ? (
                  ss.map((s) => (
                    <button
                      key={s.id}
                      className={`calendar-session ${s.sport} ${s.status}${s.beforeContinuation && s.status === "planned" ? " unconfirmed-history" : ""}`}
                      onClick={() => onSession(s)}
                      aria-label={`${s.title}, ${prettyDate(date)}, ${s.beforeContinuation && s.status === "planned" ? "unconfirmed history" : s.status}`}
                    >
                      <SportIcon sport={s.sport} size={17} />
                      <span>
                        {expanded
                          ? s.title
                          : sportNames[s.sport]
                              .replace("ning", "")
                              .replace("Cycling", "Ride")
                              .replace("Swimming", "Swim")}
                      </span>
                      <small>
                        {s.status === "done"
                          ? "Done"
                          : s.beforeContinuation && s.status === "planned"
                            ? "Unconfirmed history"
                          : s.status === "skipped"
                            ? s.progression === "skills"
                              ? "Paused"
                              : "Skipped"
                            : s.durationMin !== undefined
                              ? `${Math.round(s.durationMin)}m`
                              : s.distanceKm !== undefined
                                ? distanceLabel(s.distanceKm, s.sport, true)
                                : s.progression === "skills"
                                  ? "Lesson"
                                  : "View"}
                      </small>
                      {s.modified ? (
                        <span
                          className="modified-dot"
                          title="Adjusted by you"
                        />
                      ) : null}
                    </button>
                  ))
                ) : (
                  <span className="rest-day">
                    {expanded ? "Open day" : "—"}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
function PlanCard({
  plan: p,
  onAdd,
}: {
  plan: PlanDefinition;
  onAdd: () => void;
}) {
  const weeklyMinutes = Array.from({ length: p.weeks }, (_, i) =>
    p.sessions
      .filter((s) => s.week === i + 1)
      .reduce((total, s) => total + (s.durationMin ?? 0), 0),
  );
  const hasKnownTime =
    p.sessions.length > 0 &&
    p.sessions.every((s) => s.durationMin !== undefined);
  const shortestWeek = Math.min(...weeklyMinutes);
  const longestWeek = Math.max(...weeklyMinutes);
  return (
    <article className={`plan-card ${p.sport}`}>
      <div className="plan-card-art">
        <SportIcon sport={p.sport} size={50} />
        <span>
          {p.sport === "run" ? "01" : p.sport === "bike" ? "02" : "03"}
        </span>
        <svg viewBox="0 0 260 130" aria-hidden="true">
          <path
            d="M-20 135Q50 10 120 85T280 20M-20 155Q50 30 120 105T280 40M-20 175Q50 50 120 125T280 60"
            fill="none"
            stroke="currentColor"
          />
        </svg>
      </div>
      <div className="plan-card-body">
        <div className="row-between">
          {p.multiSport ? (
            <span className="sport-badge">Swim · Bike · Run</span>
          ) : (
            <SportBadge sport={p.sport} />
          )}
          <span className="guide-label">
            {p.mode === "guide"
              ? "LEGACY REFERENCE"
              : p.progression === "skills"
                ? "IN-APP LESSONS"
                : "IN-APP WORKOUTS"}
          </span>
        </div>
        <p className="plan-provider">{p.provider}</p>
        <h3>{p.title}</h3>
        <p>{p.summary}</p>
        <div className="plan-facts">
          <span>
            <CalendarDays size={14} />
            {p.progression === "skills"
              ? `${p.sessions.length} skill lessons`
              : `${p.weeks} ${p.weeks === 1 ? "week" : "weeks"} · ${p.sessions.length} sessions`}
          </span>
          <span>
            <Clock3 size={14} />
            {p.progression === "skills"
              ? "At your pace"
              : p.id === "bc-sofa50"
                ? "3–4 / week"
                : p.multiSport
                  ? "3–9 sport entries / week"
                  : `${p.sessionsPerWeek} / week`}
          </span>
          {hasKnownTime ? (
            <span>
              {minutes(shortestWeek)}
              {shortestWeek !== longestWeek ? `–${minutes(longestWeek)}` : ""} /
              week
            </span>
          ) : null}
        </div>
        <details>
          <summary>Before you start</summary>
          <p className="tiny muted">
            Plan version: {planContentId(p)}. This identifies Trainkit’s
            workout content, not a publisher edition. Source corrections and
            adaptations are listed below.
          </p>
          <p>{p.prerequisite}</p>
          <p>{p.sourceNote}</p>
          {p.attribution ? <p className="tiny">{p.attribution}</p> : null}
          <SourceLink href={p.sourceUrl} />
        </details>
        <div className="plan-card-actions">
          <button className="button primary" onClick={onAdd}>
            Preview & start <Plus size={16} />
          </button>
        </div>
      </div>
    </article>
  );
}
function SportFilters({
  value,
  onChange,
  includeAll = true,
  label = "Filter activities by sport",
  multi = false,
  onMulti,
}: {
  value: Sport | "all";
  onChange: (s: Sport | "all") => void;
  includeAll?: boolean;
  label?: string;
  multi?: boolean;
  onMulti?: () => void;
}) {
  return (
    <div className="sport-filters" role="group" aria-label={label}>
      {(["all", "run", "bike", "swim"] as const)
        .filter((s) => includeAll || s !== "all")
        .map((s) => (
          <button type="button"
            key={s}
            className={value === s && !multi ? "active" : ""}
            onClick={() => onChange(s)}
            aria-pressed={value === s && !multi}
          >
            {s !== "all" ? <SportIcon sport={s} size={17} /> : null}
            {s === "all" ? "All" : sportNames[s]}
          </button>
        ))}
      {onMulti ? (
        <button type="button"
          className={multi ? "active" : ""}
          aria-pressed={multi}
          onClick={onMulti}
        >
          Triathlon
        </button>
      ) : null}
    </div>
  );
}
function Progress({
  state,
  sport,
  onEdit,
  onReport,
  onDelete,
  onRecovery,
  activityTools,
}: {
  activityTools: ReactNode;
  state: AppState;
  sport: Sport | "all";
  onEdit: (w: Workout) => void;
  onReport: (w: Workout) => void;
  onDelete: (w: Workout) => void;
  onRecovery: () => void;
}) {
  const today = dateKey(new Date());
  const [sourceFilter, setSourceFilter] = useState("all");
  const sources = [...new Set(state.workouts.map((w) => w.sourceName))].sort();
  const filtered = state.workouts.filter(
    (w) => sourceFilter === "all" || w.sourceName === sourceFilter,
  );
  const series = weeklySeries(filtered, sport, 8, today, state.profile.weekStartsOn ?? 1);
  const workouts = filtered
    .filter((w) => sport === "all" || w.sport === sport)
    .sort((a, b) => b.date.localeCompare(a.date));
  const max = Math.max(60, ...series.map((p) => p.minutes));
  const total = series.reduce((sum, p) => sum + p.minutes, 0);
  const pair = sport === "all" ? null : compareBenchmarks(filtered, sport);
  return (
    <>
      <label className="source-filter">
        Activity source
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="all">All sources</option>
          {sources.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="progress-summary">
        <div>
          <span className="eyebrow">LAST 8 WEEKS · RECORDED TIME</span>
          <h2>{minutes(total)}</h2>
          <p>
            {series.reduce((n, p) => n + p.sessions, 0)} recorded {series.reduce((n, p) => n + p.sessions, 0) === 1 ? "activity" : "activities"}{" "}
            in the last 8 weeks
          </p>
        </div>
        <span className="chart-note">
          Total time from recorded activities.
        </span>
      </div>
      <section className="panel chart-panel">
        <SectionHeading
          title="Weekly training time"
          subtitle={`Weekly recorded minutes · weeks start ${state.profile.weekStartsOn === 0 ? "Sunday" : "Monday"}`}
        />
        <div
          className="bar-chart"
          role="img"
          aria-label={series
            .map(
              (p) => `${prettyDate(p.week)}: ${Math.round(p.minutes)} minutes`,
            )
            .join("; ")}
        >
          {series.map((p) => (
            <div className="bar-column" key={p.week}>
              <span className="bar-value">
                {p.minutes ? Math.round(p.minutes) : "—"}
              </span>
              <div className="bar-well">
                <span
                  style={{
                    height: `${Math.max(p.minutes ? 2 : 0, (p.minutes / max) * 100)}%`,
                  }}
                />
              </div>
              <span className="bar-label">{prettyDate(p.week)}</span>
            </div>
          ))}
        </div>
        {!workouts.length ? (
          <p className="chart-empty">
            Log an activity or connect Apple Health to see your training time here.
          </p>
        ) : null}
      </section>
      {activityTools}
      <ActivityTrend workouts={filtered} sport={sport} />
      <div className="progress-columns">
        <section className="panel">
          <SectionHeading
            title="Compare similar workouts"
            subtitle="Compare two activities with the same benchmark label."
          />
          {sport === "all" ? (
            <p className="muted">
              Select a sport above to compare activities with the same label.
              Running, cycling and swimming results stay separate.
            </p>
          ) : pair ? (
            <div className="benchmark-pair">
              <span className="benchmark-label">
                <Flag size={16} />
                {pair.current.benchmark}
              </span>
              {[pair.previous, pair.current].map((w, i) => (
                <div className="benchmark-row" key={w.id}>
                  <div>
                    <strong>{i ? "Latest" : "Previous"}</strong>
                    <span>{prettyDate(w.date)}</span>
                  </div>
                  <div>
                    <strong>{minutes(w.durationMin)}</strong>
                    <span>
                      {w.distanceKm !== undefined
                        ? `${distanceLabel(w.distanceKm, w.sport)} · ${formatPace(w.durationMin, w.distanceKm, w.sport)}`
                        : "Distance not recorded"}
                    </span>
                  </div>
                </div>
              ))}
              <p className="tiny muted">
                Time difference:{" "}
                {(pair.current.durationMin - pair.previous.durationMin).toFixed(
                  1,
                )}{" "}
                min. Check the distance, effort and conditions before comparing.
                A time difference alone does not show a change in fitness.
              </p>
              {pair.current.notes ? (
                <p className="context-note">
                  Latest context: {pair.current.notes}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="benchmark-empty">
              <Flag size={26} />
              <h3>Add a benchmark label</h3>
              <p>
                Add the same benchmark label to two activities in this sport to
                compare your recorded results. Keep route, distance, equipment
                and effort consistent.
              </p>
            </div>
          )}
        </section>
        <section className="panel">
          <SectionHeading
            title="Recovery trends"
            subtitle="Sleep, heart trends and daily observations"
          />
          <p>
            Explore sleep, resting heart rate and HRV by source alongside how
            you feel and your recent training load.
          </p>
          <button className="button secondary" onClick={onRecovery}>
            Open recovery <ArrowRight size={16} />
          </button>
        </section>
      </div>
      <SectionHeading
        title="Your recorded activity"
        subtitle="Activities you logged or imported. Marking a plan session done does not add an activity here."
      />
      <p className="tiny muted" style={{ marginBottom: 12 }}>
        Source names are shown on imported activities. Overlapping records from
        different devices can describe the same workout; totals may include
        those overlaps.
      </p>
      {!workouts.length ? (
        <Empty title="Every beginning deserves a record.">
          Log an activity or import your Apple Health history. No numbers are
          filled in for you.
        </Empty>
      ) : (
        <div className="activity-list">
          {workouts.slice(0, 50).map((w) => (
            <article className="activity-row" key={w.id}>
              <span className={`activity-sport ${w.sport}`}>
                <SportIcon sport={w.sport} />
              </span>
              <div className="activity-title">
                <strong>
                  {sportNames[w.sport]}
                  {w.benchmark ? ` · ${w.benchmark}` : ""}
                </strong>
                <span>
                  {prettyDate(w.date)} ·{" "}
                  {w.source === "apple-health"
                    ? `Apple Health · ${w.sourceName}`
                    : w.source === "demo"
                      ? "Demo activity"
                      : w.source === "file" ? w.sourceName : "Manual log"}
                </span>
                {w.notes ? <p>{w.notes}</p> : null}
                {w.track && <span>{w.track.points.length.toLocaleString()} recorded samples · {w.track.format.toUpperCase()} track</span>}
              </div>
              <div className="activity-number">
                <strong>{minutes(w.durationMin)}</strong>
                <span>
                  {w.distanceKm !== undefined
                    ? distanceLabel(w.distanceKm, w.sport)
                    : "Distance not recorded"}
                </span>
              </div>
              <div className="activity-extra">
                {w.distanceKm !== undefined ? (
                  <span>
                    {formatPace(w.durationMin, w.distanceKm, w.sport)}
                  </span>
                ) : null}
                {w.rpe !== undefined ? <span>Effort {w.rpe}/10</span> : null}
              </div>
              <div className="activity-actions">
                <button className="icon-button" type="button" aria-label={`View workout report for ${sportNames[w.sport]} on ${prettyDate(w.date)}`} title="Workout report" onClick={()=>onReport(w)}><ChartNoAxesColumnIncreasing size={17}/></button>
                <button
                  className="icon-button"
                  aria-label={`Edit ${sportNames[w.sport]} activity on ${prettyDate(w.date)}`}
                  onClick={() => onEdit(w)}
                >
                  <Settings2 size={15} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Delete ${sportNames[w.sport]} activity on ${prettyDate(w.date)}`}
                  onClick={() => onDelete(w)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {workouts.length > 50 ? (
        <p className="muted tiny">
          Showing the 50 most recent activities. Your JSON backup includes all workout summaries and local unsynced recordings; acknowledged cloud details are referenced separately.
        </p>
      ) : null}
    </>
  );
}
function LogForm({
  sport: initial,
  onSave,
  existing,
  session,
}: {
  sport?: Sport;
  session?: ScheduledSession;
  onSave: (w: Workout, outcome?: "full" | "partial") => void;
  existing?: Workout;
}) {
  const today = dateKey(new Date());
  const [sport, setSport] = useState<Sport>(initial ?? "run");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const distance = String(f.get("distance") ?? "");
    const rpe = String(f.get("rpe") ?? "");
    onSave({
      ...existing,
      id: existing?.id ?? crypto.randomUUID(),
      sport,
      date: String(f.get("date")),
      durationMin: Number(f.get("duration")),
      distanceKm: distance
        ? Number(distance) / (sport === "swim" ? 1000 : 1)
        : undefined,
      rpe: rpe ? Number(rpe) : undefined,
      intent: f.get("intent") as Workout["intent"],
      source: existing?.source ?? "manual",
      sourceName: existing?.sourceName ?? "Manual log",
      startDate: existing?.startDate,
      avgHeartRate: existing?.avgHeartRate,
      benchmark: String(f.get("benchmark") ?? "").trim() || undefined,
      notes: String(f.get("notes") ?? "").trim() || undefined,
    }, f.get("completion") === "partial" ? "partial" : "full");
  }
  return (
    <form onSubmit={submit} className="form">
      {session && <p className="info-strip">For {session.title}. Saving links this activity to the planned session.</p>}
      <SportFilters
        includeAll={false}
        value={sport}
        onChange={(s) => {
          if (s !== "all") setSport(s);
        }}
      />
      <div className="form-grid">
        <label>
          Date
          <input
            name="date"
            type="date"
            defaultValue={existing?.date ?? (session && session.date <= today ? session.date : today)}
            required
            max={today}
          />
        </label>
        <label>
          Duration · minutes
          <input
            name="duration"
            defaultValue={existing?.durationMin}
            type="number"
            min="0.1"
            max="10080"
            step="0.1"
            placeholder="e.g. 30"
            required
          />
        </label>
      </div>
      {session && <label>Completion<select name="completion"><option value="full">Completed the full workout</option><option value="partial">Completed part of the workout</option></select></label>}
      <details className="advanced-section"><summary>More details</summary>
        <label>
          Distance · {sport === "swim" ? "metres" : "kilometres"}{" "}
          <span className="optional">optional</span>
          <input
            key={sport}
            defaultValue={
              existing?.distanceKm !== undefined
                ? existing.distanceKm * (sport === "swim" ? 1000 : 1)
                : undefined
            }
            name="distance"
            type="number"
            min="0.001"
            max={sport === "swim" ? "100000" : "1000"}
            step="any"
            placeholder={sport === "swim" ? "e.g. 750" : "e.g. 5"}
          />
        </label>
        <label>
          Effort for the whole activity · 0–10 <span className="optional">optional</span>
          <input
            name="rpe"
            defaultValue={existing?.rpe}
            type="number"
            min="0"
            max="10"
            step="1"
            placeholder="0 = rest, 10 = maximal"
          />
        </label>

      <label>
        Intended effort
        <select name="intent" defaultValue={existing?.intent ?? "unspecified"}>
          <option value="unspecified">Not specified</option>
          <option value="easy">Easy</option>
          <option value="moderate">Moderate</option>
          <option value="hard">Hard</option>
        </select>
      </label>
      <label>
        Benchmark label <span className="optional">optional</span>
        <input
          name="benchmark"
          defaultValue={existing?.benchmark}
          maxLength={120}
          placeholder={
            sport === "run"
              ? "e.g. Park loop · 5 km"
              : sport === "bike"
                ? "e.g. Indoor 20 min · same trainer"
                : "e.g. 400 m front crawl · 25 m pool"
          }
        />
        <small>
          Use the same label for workouts you want to compare, such as a regular route or test. Keep the distance and test method consistent.
        </small>
      </label>
      <label>
        Notes & conditions <span className="optional">optional</span>
        <textarea
          name="notes"
          defaultValue={existing?.notes}
          rows={3}
          maxLength={2000}
          placeholder={
            sport === "swim"
              ? "Stroke, pool length, rest, aids, effort and conditions…"
              : sport === "bike"
                ? "Route, elevation, indoor setup, power device, weather and how you felt…"
                : "Route, elevation, weather, elapsed vs moving time and how you felt…"
          }
        />
      </label>
      </details>
      <div className="form-actions">
        <button className="button primary" type="submit">
          Save activity <Check size={17} />
        </button>
      </div>
    </form>
  );
}
function DayPicker({
  days,
  onChange,
  weekStartsOn = 1,
}: {
  days: number[];
  weekStartsOn?: 0 | 1;
  onChange: (days: number[]) => void;
}) {
  return (
    <div className="day-picker" role="group" aria-label="Training days">
      {orderedWeekdays(weekStartsOn).map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={days.includes(d)}
          className={days.includes(d) ? "selected" : ""}
          onClick={() =>
            onChange(
              days.includes(d) ? days.filter((n) => n !== d) : [...days, d],
            )
          }
        >
          {dayNames[d]}
        </button>
      ))}
    </div>
  );
}
function EnrollmentForm({
  plan,
  state,
  customPlans,
  onSave,
}: {
  plan: PlanDefinition;
  state: AppState;
  customPlans?: PlanDefinition[];
  onSave: (date: string, days: number[]) => void;
}) {
  const today = dateKey(new Date());
  const fixed = plan.calendarMode === "fixed";
  const skills = plan.progression === "skills";
  const defaultTarget = () => {
    const end = addDays(today, plan.goalDayOffset ?? (plan.totalDays ?? 1) - 1);
    return addDays(end, (7 - new Date(`${end}T12:00:00`).getDay()) % 7);
  };
  const [anchor, setAnchor] = useState<"start" | "race" | "final">(
    fixed ? "race" : "start",
  );
  const [days, setDays] = useState<number[]>(
    plan.calendarMode === "fixed"
      ? []
      : plan.id === "nhs-c25k"
        ? [1, 3, 5]
        : plan.id === "bc-sofa50"
          ? [2, 4, 6, 0]
          : plan.sessionsPerWeek === 2
            ? [2, 5]
            : plan.sessionsPerWeek === 3
              ? [2, 4, 0]
              : [1, 2, 3, 4, 5, 6, 0].slice(0, plan.sessionsPerWeek),
  );
  const [start, setStart] = useState(fixed ? defaultTarget : today);
  const [previewWeek, setPreviewWeek] = useState(1);
  const [error, setError] = useState("");
  let calculatedStart: string | undefined;
  try {
    calculatedStart = planStartDate(plan, start, anchor);
  } catch {
    // The date field can be temporarily empty while it is being edited.
  }
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        let firstDay: string;
        try {
          firstDay = planStartDate(plan, start, anchor);
        } catch (error) {
          setError(
            error instanceof Error
              ? error.message
              : "Choose a valid plan date.",
          );
          return;
        }
        const err = validateEnrollment(plan.id, firstDay, days, customPlans);
        if (err) {
          setError(err);
          return;
        }
        onSave(firstDay, days);
      }}
    >
      {plan.multiSport ? (
        <span className="sport-badge">Swim · Bike · Run</span>
      ) : (
        <SportBadge sport={plan.sport} />
      )}
      <p className="muted">{plan.summary}</p>
      <p className="info-strip">{plan.prerequisite}</p>
      <details className="advanced-section"><summary>Compare with my recent training</summary><PlanFit state={state} plan={plan} /></details>
      {skills ? <SwimLessonContext /> : null}
      <details className="plan-workout-preview">
        <summary>
          {skills ? "Preview every lesson" : "Preview every workout"}
        </summary>
        <label>
          {skills ? "Preview skill" : "Preview week"}
          <select
            value={previewWeek}
            onChange={(e) => setPreviewWeek(Number(e.target.value))}
          >
            {Array.from({ length: plan.weeks }, (_, i) => (
              <option key={i} value={i + 1}>
                {skills ? "Skill" : "Week"} {i + 1}
              </option>
            ))}
          </select>
        </label>
        {plan.sessions
          .filter((s) => s.week === previewWeek)
          .map((s) => (
            <article key={s.id}>
              <h3>{s.title}</h3>
              <p className="workout-prescription">{s.detail}</p>
            </article>
          ))}
        {fixed ? (
          <p className="tiny muted">
            Unlisted days have no scheduled workout. Original gaps remain in
            place.
          </p>
        ) : null}
      </details>
      {fixed ? (
        <label>
          Schedule by
          <select
            value={anchor}
            onChange={(e) => {
              const next = e.target.value as "start" | "race" | "final";
              const firstDay = calculatedStart ?? today;
              setAnchor(next);
              setStart(
                next === "start"
                  ? firstDay
                  : addDays(
                      firstDay,
                      next === "race"
                        ? (plan.goalDayOffset ?? plan.totalDays! - 1)
                        : plan.totalDays! - 1,
                    ),
              );
            }}
          >
            <option value="race">
              {plan.goalDayOffset !== undefined
                ? "Goal race date"
                : "Final programme date"}
            </option>
            <option value="start">Start date</option>
            <option value="final">
              Final day, including post-race recovery
            </option>
          </select>
        </label>
      ) : null}
      <label>
        {anchor === "start"
          ? "Plan start date"
          : anchor === "race" && plan.goalDayOffset !== undefined
            ? "Goal race date"
            : "Final programme date"}
        <input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          required
        />
      </label>
      {fixed && calculatedStart ? (
        <p className="tiny muted">
          Your plan begins{" "}
          {prettyDate(calculatedStart, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}{" "}
          and keeps all {plan.totalDays} days in the original schedule, including any recovery days after the event.
        </p>
      ) : null}
      {plan.calendarMode !== "fixed" ? (
        <fieldset>
          <legend>
            {skills ? "First lesson weekday" : "Days that work for you"}
          </legend>
          <DayPicker
            weekStartsOn={state.profile.weekStartsOn ?? 1}
            days={days}
            onChange={
              skills
                ? (next) => {
                    const selected = next.find((day) => !days.includes(day));
                    setDays(selected === undefined ? [] : [selected]);
                  }
                : setDays
            }
          />
          <p className="tiny muted">
            {skills
              ? "Choose one weekday for your first booking. Only your current skill goes on the calendar. After instructor-reviewed completion, the next skill is provisionally booked a week later; move that date to fit your lessons. There is no nine-week deadline."
              : plan.id === "nhs-c25k"
                ? "Choose three separated days, with a rest day between runs."
                : plan.id === "bc-sofa50"
                  ? "Choose four days: most weeks have three rides; the final week has four."
                  : plan.id === "se-fitness"
                    ? "Choose two days. Trainkit places the 20 source sessions across your calendar; the publisher does not prescribe a 10-week programme."
                    : customPlans?.some((p) => p.id === plan.id)
                      ? `Choose at least ${plan.sessionsPerWeek} days for your imported schedule.`
                      : `Choose ${plan.sessionsPerWeek} days. Weekday placement is your calendar arrangement; keep recovery between demanding sessions.`}
          </p>
        </fieldset>
      ) : (
        <p className="tiny muted">
          This plan keeps its original sequence and rest days. Weekly days
          remain adjustable after starting.
        </p>
      )}
      <div className="info-strip">
        <CircleHelp size={19} />
        <p>
          {skills
            ? "Keep practising a skill until you and your instructor are ready to move on. Attending a lesson or reaching its date never advances the course automatically."
            : "Calendar placement is your choice. Moving or shortening sessions is your adaptation of the plan schedule."}
        </p>
      </div>
      <p className="tiny muted">{plan.prerequisite}</p>
      <details>
        <summary>About the original plan</summary>
        <p className="tiny muted">
          Plan version: {planContentId(plan)} · source corrections and
          calendar adaptations are documented here.
        </p>
        <p>{plan.sourceNote}</p>
        <SourceLink href={plan.sourceUrl} />
      </details>
      {error ? (
        <p className="alert error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-actions">
        <button className="button primary" type="submit">
          {skills ? "Start course" : "Start plan"} <ArrowRight size={17} />
        </button>
      </div>
    </form>
  );
}
function SwimLessonContext() {
  return (
    <div className="info-strip course-context">
      <CircleHelp size={19} />
      <p>
        Practise with a qualified adult swim instructor in the water, in a
        supervised pool where you can stand. Never practise alone. Breathe
        whenever needed; stop and stand if uncomfortable. No hyperventilation,
        prolonged breath holds or underwater distance challenges.
      </p>
    </div>
  );
}
function SessionForm({
  session: s,
  plan,
  completion,
  onReport,onLink,onReschedule,
  onSave,
  onLog,
  onFuel,
  onChoosePlan,
}: {
  session: ScheduledSession;
  plan?: PlanDefinition;
  completion?: SessionCompletion;
  onReport?: ()=>void;
  onLink?:()=>void;
  onReschedule?:()=>void;
  onSave: (value: AppState["overrides"][string]) => void;
  onLog: () => void;
  onFuel: () => void;
  onChoosePlan: () => void;
}) {
  const [duration, setDuration] = useState(
    s.durationMin === undefined ? "" : String(s.durationMin),
  );
  const [status, setStatus] = useState(s.status);
  const skills = plan?.progression === "skills";
  const guideOnly = plan?.mode === "guide" && !s.substitutionSource;
  const displayedSource = s.substitutionSource
    ? plans.find((p) => p.id === s.substitutionSource?.planId)
    : plan;
  const [instructorReady, setInstructorReady] = useState(s.status === "done");
  const [error, setError] = useState("");
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (duration && Number(duration) <= 0) {
          setError("Enter a time block greater than zero.");
          return;
        }
        if (skills && status === "done" && !instructorReady) {
          setError(
            "Confirm that your instructor agrees you are ready before advancing.",
          );
          return;
        }
        onSave({
          ...(status!==s.status?{status}:{}),
          ...(duration&&Number(duration)!==s.durationMin?{durationMin:Number(duration)}:{}),
        });
      }}
    >
      <div className="row-between">
        <SportBadge sport={s.sport} />
        <span className="session-week">
          {displayedSource?.provider ?? plan?.provider} ·{" "}
          {skills
            ? `Skill ${s.week} of ${plan.sessions.length}`
            : s.substitutionSource
              ? "Selected source workout"
              : `Source week ${s.week}`}
        </span>
      </div>
      {skills ? <SwimLessonContext /> : null}
      {s.beforeContinuation && s.status === "planned" ? <p className="info-strip">This workout comes before the point where you resumed the plan. Review your Apple Health activities or update its status to record what you completed.</p> : null}
      {completion?.match&&<div className="info-strip"><strong>{completionLabel(completion)}</strong>
        {completion.workout&&<p>{completion.workout.date} · {minutes(completion.workout.durationMin)}{completion.workout.distanceKm===undefined?"":" · "+distanceLabel(completion.workout.distanceKm,completion.workout.sport)}</p>}
        {completion.detail&&<p className="tiny">{completion.detail}</p>}</div>}
      <div className="session-primary-actions">
        {onReport&&<button className="button primary" type="button" onClick={onReport}>View analysis <ArrowRight size={16}/></button>}
        {onLink&&<button className={completion?.match?"button secondary":"button primary"} type="button" onClick={onLink}>{completion?.match?"Manage link":"Link recorded workout"}</button>}
        {!completion?.match&&<button className="button secondary" type="button" onClick={onLog}><Plus size={17}/> Log manually</button>}
        {onReschedule&&<button className="button secondary" type="button" onClick={onReschedule}><CalendarDays size={16}/> Reschedule</button>}
      </div>
      <div className="session-guidance">
        <h3>
          {guideOnly
            ? "Older reference calendar"
            : skills
              ? "Your lesson"
              : "Your workout"}
        </h3>
        {guideOnly ? (
          <div>
            <p>
              This older calendar does not include complete workout steps. The
              library now offers plans with instructions inside Trainkit. Your
              existing dates, time blocks and completion records are kept.
            </p>
            <button
              className="button secondary"
              type="button"
              onClick={onChoosePlan}
            >
              Choose a complete plan <ArrowRight size={16} />
            </button>
          </div>
        ) : null}
        {!guideOnly ? <p className="workout-prescription">{s.detail}</p> : null}
        {s.distanceKm !== undefined ? (
          <p>
            <strong>
              {guideOnly ? "Saved distance reference" : "Published distance"}:{" "}
              {distanceLabel(s.distanceKm, s.sport)}
            </strong>
          </p>
        ) : null}
        <details>
          <summary>Original plan & credits</summary>
          <SourceLink href={s.sourceUrl} />
          {displayedSource?.attribution ? (
            <p className="tiny muted">{displayedSource.attribution}</p>
          ) : null}
        </details>
      </div>
      <button className="text-button" type="button" onClick={onFuel}>Plan fueling for this session <ArrowRight size={16} /></button>
      <details className="advanced-section"><summary>Adjust time block or calendar status</summary>
      <p className="tiny muted">Scheduled for {prettyDate(s.date,{weekday:"long",month:"long",day:"numeric"})}. {onReschedule?"Use Reschedule above to move it.":"Linked or completed sessions must be reviewed before moving."}</p>
      <div className="form-grid">
        <label>
          Your time block · minutes
          <input
            type="number"
            value={duration}
            min="1"
            max="10080"
            step="0.5"
            placeholder="Unknown — add your estimate"
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
      </div>
      {s.substitutionSource ? (
        <p className="alert">
          This is your selected source substitution. Changing its time block
          here returns to the original plan workout with your new calendar
          block. To choose another complete workout, use Fit my week.
        </p>
      ) : null}
      <p className="tiny muted">
        {skills
          ? "Move the date to repeat or rebook this skill. It stays your current lesson until you and your instructor are ready to advance. A time block reserves calendar time; it is not a required practice duration."
          : "Changing the time block is your calendar adaptation. It does not change the publisher’s workout guidance."}
      </p>
      <fieldset>
        <legend>{skills ? "Lesson progress" : completion?.match ? "Saved calendar status" : "Calendar status"}</legend>
        <div className={`status-picker${skills ? " skill-status-picker" : ""}`}>
          {(["planned", "done", "skipped"] as const).map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={status === st}
              className={status === st ? "selected" : ""}
              onClick={() => setStatus(st)}
            >
              {st === "done" ? <Check size={15} /> : null}
              {skills
                ? st === "planned"
                  ? "Keep practising"
                  : st === "done"
                    ? "Ready to advance"
                    : "Pause lesson"
                : st === "planned"
                  ? "Planned"
                  : st === "done"
                    ? "Done"
                    : "Skipped"}
            </button>
          ))}
        </div>
      </fieldset>
      {skills && status === "done" ? (
        <label className="course-confirmation">
          <input
            type="checkbox"
            checked={instructorReady}
            onChange={(e) => setInstructorReady(e.target.checked)}
          />
          My swimming instructor agrees I am comfortable with this skill and
          ready to move on.
        </label>
      ) : null}
      {error ? (
        <p className="alert error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-actions">
        <button className="button primary" type="submit">{skills ? "Save lesson progress" : "Save calendar changes"} <Check size={16} /></button>
      </div>
      </details>
      <p className="tiny muted">
        Linking a full workout counts as completed. A partial workout or substitution remains separate. Swimming skills lessons require your instructor’s review.
      </p>
    </form>
  );
}
function ProfileForm({
  state,
  onSave,
}: {
  state: AppState;
  onSave: (p: AppState["profile"]) => void;
}) {
  const [days, setDays] = useState(state.profile.daysAvailable);
  const [error, setError] = useState("");
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const budget = Number(data.get("budgetHours")) * 60 + Number(data.get("budgetMinutes"));
        if (budget < 15 || budget > 10080) { setError("Choose a weekly budget between 15 minutes and 168 hours."); return; }
        onSave({
          name: String(data.get("name")).trim(),
          weeklyBudgetMin: budget,
          daysAvailable: days,
          weekStartsOn: Number(data.get("weekStartsOn")) === 0 ? 0 : 1,
        });
      }}
    >
      <label>
        What should we call you? <span className="optional">optional</span>
        <input
          name="name"
          defaultValue={state.profile.name}
          placeholder="Your first name"
          maxLength={50}
        />
      </label>
      <fieldset><legend>Weekly training budget</legend><div className="form-grid">
        <label>Hours<input name="budgetHours" type="number" min="0" max="168" step="1" defaultValue={Math.floor(state.profile.weeklyBudgetMin / 60)} required /></label>
        <label>Minutes<input name="budgetMinutes" type="number" min="0" max="59" step="1" defaultValue={state.profile.weeklyBudgetMin % 60} required /></label>
      </div><small>Your overall weekly limit. Set each day’s time in My plan → Fit my week → Availability.</small></fieldset>
      <label>
        Start of your week
        <select name="weekStartsOn" defaultValue={state.profile.weekStartsOn ?? 1}>
          <option value={0}>Sunday</option>
          <option value={1}>Monday</option>
        </select>
        <small>Used for calendars, weekly totals and reviews. Your scheduled workout dates stay the same.</small>
      </label>
      <fieldset>
        <legend>Days generally available</legend>
        <DayPicker days={days} onChange={setDays} weekStartsOn={state.profile.weekStartsOn ?? 1} />
        <p className="tiny muted">
          A preference for your planning. Each plan’s training days are
          selected separately when you add it.
        </p>
      </fieldset>
      {error && <p className="alert error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="button primary">
          Save preferences <Check size={16} />
        </button>
      </div>
    </form>
  );
}
function PersonalPlanForm({ onSave }: { onSave: (p: PlanDefinition) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const file = f.get("file") as File;
        if (!file?.size) {
          setError("Choose a CSV file with your schedule.");
          return;
        }
        setBusy(true);
        try {
          const p = parsePersonalPlanCsv(
            await file.text(),
            String(f.get("title")),
            String(f.get("source")) || undefined,
          );
          onSave(p);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>
        Use one row per workout. Your private schedule stays on this device.
        Imported content is user-provided and is not verified or endorsed by the
        original publisher.
      </p>
      <button
        className="text-button"
        type="button"
        onClick={() =>
          download(
            personalPlanTemplate,
            "trainkit-schedule-template.csv",
            "text/csv",
          )
        }
      >
        <ArrowDownToLine size={16} /> Download CSV template
      </button>
      <label>
        Schedule title
        <input
          name="title"
          required
          maxLength={120}
          placeholder="e.g. My marathon plan"
        />
      </label>
      <label>
        Original source URL <span className="optional">optional</span>
        <input name="source" type="url" placeholder="https://…" />
      </label>
      <label>
        Schedule CSV
        <input type="file" name="file" accept=".csv,text/csv" required />
      </label>
      <p className="tiny muted">
        Follow the template columns exactly. Do not upload or share copyrighted
        workouts without permission. You will choose your calendar start date
        next.
      </p>
      {error ? (
        <p className="alert error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Reading schedule…" : "Import & schedule"}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}
export default App;
