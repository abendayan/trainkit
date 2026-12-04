import { configureAccountScope, getAccountScopeEpoch } from "../../lib/accountScope";

export type RequestSession = {
  userId: string;
  sessionId: string;
  getToken: () => Promise<string | null>;
};

let current: RequestSession | null = null;
let epoch = 0;

/** Only a server-verified account may enable account storage and cloud requests. */
export function setRequestSession(session: RequestSession | null): void {
  if (session && (!session.userId.trim() || !session.sessionId.trim()))
    throw new Error("A verified account and session are required.");
  current = session ? { ...session } : null;
  epoch++;
  configureAccountScope(session?.userId ?? null);
}

/** Capture synchronously before starting or queuing account-owned work. */
export function captureRequestSession() {
  if (!current) throw new Error("Sign in to use your account.");
  const captured = current;
  const capturedEpoch = epoch;
  const scopeEpoch = getAccountScopeEpoch();
  const assertCurrent = () => {
    if (current !== captured || epoch !== capturedEpoch || getAccountScopeEpoch() !== scopeEpoch)
      throw new Error("Your account changed. Try again from your current account.");
  };
  return {
    userId: captured.userId,
    sessionId: captured.sessionId,
    epoch: capturedEpoch,
    assertCurrent,
    async authorization(): Promise<string> {
      assertCurrent();
      const token = await captured.getToken();
      assertCurrent();
      if (!token) throw new Error("Your session expired. Sign in again.");
      return `Bearer ${token}`;
    },
  };
}
