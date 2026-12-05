import { nativeCall } from "../connections/bridge";

export interface NativeSession {
  userId: string;
  sessionId: string;
  token: string;
}

export async function readNativeSession(): Promise<NativeSession | null> {
  const value = await nativeCall<unknown>("getNativeSession");
  if (value === null) return null;
  if (!value || typeof value !== "object") throw new Error("Native sign-in returned an invalid session.");
  const session = value as Record<string, unknown>;
  for (const key of ["userId", "sessionId", "token"] as const) {
    if (typeof session[key] !== "string" || !session[key].trim() || session[key].length > (key === "token" ? 16000 : 300))
      throw new Error("Native sign-in returned an invalid session.");
  }
  return session as unknown as NativeSession;
}

/** Bind every future token to the native session verified by the server. */
export async function verifyNativeAccount(signal: AbortSignal) {
  const native = await readNativeSession();
  if (!native) return null;
  const getToken = async () => {
    const current = await readNativeSession();
    if (!current || current.userId !== native.userId || current.sessionId !== native.sessionId)
      throw new Error("Your account changed. Sign in again.");
    return current.token;
  };
  const response = await fetch("https://trainkit.dev/api/auth-session", {
    headers: { Authorization: `Bearer ${await getToken()}` },
    credentials: "omit", cache: "no-store", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  });
  if (!response.ok) throw new Error(response.status === 403
    ? "Verify your primary email address before opening your training space."
    : "Connect to the internet so we can verify your account. Your training space stays locked.");
  const data: unknown = await response.json();
  const user = (data as { user?: { id?: unknown; email?: unknown } })?.user;
  if (user?.id !== native.userId || typeof user.email !== "string" || !user.email.trim())
    throw new Error("Your account could not be verified.");
  await getToken();
  if (signal.aborted) throw new DOMException("Account check cancelled.", "AbortError");
  return { id: native.userId, email: user.email, sessionId: native.sessionId, getToken };
}
