import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { ClerkFailed, ClerkLoaded, ClerkLoading, ClerkProvider, SignIn, SignUp, useAuth, useClerk } from "@clerk/react";
import { ArrowRight, CalendarDays, ChartNoAxesColumnIncreasing, Leaf, LoaderCircle, LogOut, ShieldCheck } from "lucide-react";
import App from "../../App";
import { BrandMark } from "../../components/Primitives";
import { setRequestSession } from "./session";
import { readNativeSession, verifyNativeAccount } from "./nativeSession";
import { nativeCall, nativeHealthAvailable } from "../connections/bridge";
import "./auth.css";

type VerifiedAccount = { id: string; email: string; sessionId: string };

function Brand() {
  return <a className="auth-brand" href="/" aria-label="Trainkit home"><BrandMark/>trainkit</a>;
}

function AccountFrame({ children }: { children: ReactNode }) {
  return <main className="auth-page">
    <div className="auth-intro">
      <Brand />
      <div className="auth-story">
        <span className="auth-eyebrow">PLAN · TRAIN · PROGRESS</span>
        <h1>Every session.<br />One direction.</h1>
        <p>Bring your endurance, strength, recovery and training insights together. Build a plan that fits your life and follow your progress.</p>
        <div className="auth-benefits">
          <span><CalendarDays size={20} /> A plan that fits your week</span>
          <span><ChartNoAxesColumnIncreasing size={20} /> Activities and progress</span>
          <span><Leaf size={20} /> Sleep and recovery trends</span>
        </div>
      </div>
      <p className="auth-intro-foot">Running · Cycling · Swimming · Strength</p>
    </div>
    <div className="auth-content">{children}<p className="auth-privacy"><ShieldCheck size={16} /> Your records are kept separate from other accounts on this device.</p></div>
  </main>;
}

function StatusCard({ title, children, busy = false }: { title: string; children: ReactNode; busy?: boolean }) {
  return <div className="auth-status" role={busy ? "status" : undefined}>
    {busy ? <LoaderCircle className="auth-spinner" size={28} /> : <ShieldCheck size={28} />}
    <h2>{title}</h2>{children}
  </div>;
}

function ConnectingAccount() {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setTimedOut(true), 20000);
    return () => window.clearTimeout(timeout);
  }, []);

  return <AccountFrame><StatusCard title={timedOut ? "Secure sign-in could not connect." : "Connecting to your account…"} busy={!timedOut}>
    {timedOut ? <>
      <p>Secure sign-in is taking longer than expected. Check your connection or try again shortly.</p>
      <p>Your training space stays locked until secure sign-in is available.</p>
      <button className="button primary" onClick={() => window.location.reload()}>Reload sign-in</button>
    </> : <p>Loading secure email sign-in.</p>}
  </StatusCard></AccountFrame>;
}

function AuthScreens() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const switchMode = (next: typeof mode) => {
    // Clerk owns the hash for the current flow, including verification steps.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setMode(next);
  };
  const appearance = {
    variables: { colorPrimary: "#064b43", colorText: "#153832", colorBackground: "#ffffff", borderRadius: "12px", fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" },
    elements: { rootBox: "auth-clerk-root", cardBox: "auth-clerk-card-box", card: "auth-clerk-card", footerAction: "auth-clerk-footer-action" },
  };
  return <AccountFrame><section className="auth-form-panel" aria-label="Your Trainkit account">
    <div className="auth-mobile-brand"><Brand /></div>
    <span className="auth-eyebrow">YOUR TRAINING STARTS HERE</span>
    <h2>{mode === "sign-in" ? "Welcome to Trainkit" : "Create your Trainkit account"}</h2>
    <p className="auth-form-description">{mode === "sign-in" ? "Sign in with your email to continue." : "Enter your email to create an account. We’ll ask you to verify it."}</p>
    <div className="auth-tabs" aria-label="Account access">
      <button aria-pressed={mode === "sign-in"} onClick={() => switchMode("sign-in")}>Sign in</button>
      <button aria-pressed={mode === "sign-up"} onClick={() => switchMode("sign-up")}>Create account <ArrowRight size={15} /></button>
    </div>
    {mode === "sign-in" ? <SignIn routing="hash" appearance={appearance} forceRedirectUrl="/" /> : <SignUp routing="hash" appearance={appearance} forceRedirectUrl="/" />}
    <p className="auth-existing-note">New accounts start empty. To use an earlier Trainkit backup, sign in and open Your data to review and restore it. Earlier browser records are kept separately.</p>
  </section></AccountFrame>;
}

function VerifiedGate() {
  const { isLoaded, isSignedIn, userId, sessionId } = useAuth();
  const clerk = useClerk();
  const [account, setAccount] = useState<VerifiedAccount | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const matches = !!account && isLoaded && isSignedIn && account.id === userId && account.sessionId === sessionId && !signingOut && !revalidating;

  useEffect(() => {
    if (signingOut) return;
    const recheck = () => {
      setRequestSession(null);
      setRevalidating(true);
      setAttempt((value) => value + 1);
    };
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    window.addEventListener("focus", recheck);
    return () => { window.removeEventListener("online", recheck); window.removeEventListener("offline", recheck); window.removeEventListener("focus", recheck); };
  }, [signingOut]);

  useLayoutEffect(() => {
    let active = true;
    const controller = new AbortController();
    setRequestSession(null);
    setAccount(null);
    setError("");
    if (!isLoaded || !isSignedIn || !userId || !sessionId || signingOut) {
      setRevalidating(false);
      return () => { active = false; controller.abort(); };
    }
    const verify = async () => {
      try {
        // Bind the provider session itself: useAuth().getToken follows the active
        // session and could otherwise return a new account's token during a switch.
        const providerSession = clerk.session;
        const assertProviderIdentity = () => {
          if (!providerSession || providerSession.id !== sessionId || clerk.session?.id !== sessionId || clerk.user?.id !== userId)
            throw new Error("Your account changed. Please sign in again.");
        };
        const getAccountToken = async () => {
          assertProviderIdentity();
          const token = await providerSession!.getToken();
          assertProviderIdentity();
          return token;
        };
        const token = await getAccountToken();
        if (!token) throw new Error("Your session expired. Please sign in again.");
        const response = await fetch("/api/auth-session", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        });
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(response.status === 403 ? "Verify your primary email address before opening your training space." : "We could not verify your account. Please try again or sign in again.");
        const verified = data as { user?: { id?: unknown; email?: unknown } };
        if (verified?.user?.id !== userId || typeof verified.user.email !== "string" || !verified.user.email)
          throw new Error("Your account could not be verified. Please sign in again.");
        if (!active) return;
        assertProviderIdentity();
        setRequestSession({ userId, sessionId, getToken: getAccountToken });
        setAccount({ id: userId, email: verified.user.email, sessionId });
        setRevalidating(false);
      } catch (reason) {
        if (!active) return;
        setRequestSession(null);
        setError(reason instanceof Error && !["TypeError", "TimeoutError"].includes(reason.name) ? reason.message : "Connect to the internet so we can verify your account. Your training space stays locked until verification succeeds.");
        setRevalidating(false);
      }
    };
    void verify();
    return () => { active = false; controller.abort(); setRequestSession(null); };
  }, [isLoaded, isSignedIn, userId, sessionId, clerk, attempt, signingOut]);

  const leave = async () => {
    setRequestSession(null);
    setAccount(null);
    setSigningOut(true);
    try { await clerk.signOut(); setSigningOut(false); }
    catch { setError("Sign out could not finish. Check your connection and try again."); }
  };
  if (matches) return <App key={`${account.id}:${account.sessionId}`} accountEmail={account.email} onSignOut={() => void leave()} />;
  if (isLoaded && !isSignedIn && !signingOut) return <AuthScreens />;
  return <AccountFrame><StatusCard title={error ? "Your space is locked." : signingOut ? "Signing out…" : "Opening your training space…"} busy={!error}>
    <p>{error || "Checking your account and email verification…"}</p>
    {error ? <div className="auth-status-actions"><button className="button primary" onClick={() => { if (signingOut) { void leave(); return; } setRevalidating(true); setAttempt((value) => value + 1); }}>Try again</button><button className="button" onClick={() => void leave()}><LogOut size={16} /> Sign out</button></div> : null}
  </StatusCard></AccountFrame>;
}

function NativeAccountGate() {
  const [account, setAccount] = useState<VerifiedAccount | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    const recheck = () => {
      if (signingOut) return;
      setRequestSession(null);
      setAccount(null);
      setChecked(false);
      setAttempt(value => value + 1);
    };
    const events = ["trainkit-auth-state", "trainkit-foreground", "online", "offline"];
    for (const event of events) window.addEventListener(event, recheck);
    return () => { for (const event of events) window.removeEventListener(event, recheck); };
  }, [signingOut]);
  useLayoutEffect(() => {
    const controller = new AbortController();
    setRequestSession(null);
    setAccount(null);
    if (signingOut) return () => { controller.abort(); };
    setChecked(false);
    setError("");
    void verifyNativeAccount(controller.signal).then(verified => {
      if (controller.signal.aborted) return;
      if (verified) {
        setRequestSession({ userId: verified.id, sessionId: verified.sessionId, getToken: verified.getToken });
        setAccount(verified);
      }
      setChecked(true);
    }).catch(reason => {
      if (controller.signal.aborted) return;
      setRequestSession(null);
      setError(reason instanceof Error ? reason.message : "Sign-in is unavailable. Try again.");
      setChecked(true);
    });
    return () => { controller.abort(); setRequestSession(null); };
  }, [attempt, signingOut]);
  const signOut = async () => {
    const expected = account ? { userId: account.id, sessionId: account.sessionId } : null;
    setRequestSession(null);
    setAccount(null);
    setSigningOut(true);
    setChecked(false);
    setError("");
    try {
      const identity = expected ?? await readNativeSession();
      if (identity) await nativeCall("nativeSignOut", { userId: identity.userId, sessionId: identity.sessionId });
      setSigningOut(false);
      setAttempt(value => value + 1);
    } catch { setError("Sign out could not finish. Your space stays locked; try signing out again."); setChecked(true); }
  };
  if (account) return <App key={`${account.id}:${account.sessionId}`} accountEmail={account.email} onSignOut={() => void signOut()} />;
  return <AccountFrame><StatusCard title={signingOut ? error ? "Your space is locked." : "Signing out…" : !checked ? "Opening your training space…" : error ? "Your space is locked." : "Welcome to Trainkit."} busy={!checked}>
    <p>{error || (checked ? "Sign in with your email. Your training account works on iPhone and the website." : "Checking your account…")}</p>
    {checked && <div className="auth-status-actions">
      {!signingOut && <button className="button primary" onClick={() => { void nativeCall("presentNativeSignIn").catch(() => setError("Sign-in could not open. Close and reopen Trainkit, then try again.")); }}>Sign in or create account <ArrowRight size={16} /></button>}
      {error && !signingOut && <button className="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>}
      {error && <button className="button" onClick={() => void signOut()}>Sign out</button>}
    </div>}
  </StatusCard></AccountFrame>;
}

export default function AccountGate() {
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  if (nativeHealthAvailable()) return <NativeAccountGate />;
  if (window.__trainkitNative || !/^https?:$/.test(window.location.protocol)) {
    return <AccountFrame><StatusCard title="Account sign-in needs the web app."><p>This native build does not support secure account sign-in yet. Open Trainkit in your browser to access your training account.</p><a className="button primary" href="https://trainkit.dev/">Open Trainkit in Safari <ArrowRight size={16} /></a><p>Your existing device data has been preserved.</p></StatusCard></AccountFrame>;
  }
  if (!publishableKey) return <AccountFrame><StatusCard title="Account setup is needed."><p>Trainkit’s email sign-in is not configured for this deployment. Your training space stays locked until account setup is complete.</p></StatusCard></AccountFrame>;
  return <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
    <ClerkFailed><AccountFrame><StatusCard title="Sign-in is unavailable."><p>We could not reach secure sign-in. Check your connection or try again shortly. Your training space stays locked.</p><button className="button primary" onClick={() => window.location.reload()}>Reload</button></StatusCard></AccountFrame></ClerkFailed>
    <ClerkLoading><ConnectingAccount /></ClerkLoading>
    <ClerkLoaded><VerifiedGate /></ClerkLoaded>
  </ClerkProvider>;
}
