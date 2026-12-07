import { createClerkClient } from "@clerk/backend";

export class AppAuthError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Exact origins only: deployment values come from trusted server configuration. */
export function authorizedParties() {
  const origins = new Set([
    "https://trainkit.dev",
    "https://trainkit-gamma.vercel.app",
  ]);
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
    if (!host) continue;
    try {
      const url = new URL(`https://${host}`);
      if (url.host === host && !url.username && !url.password)
        origins.add(url.origin);
    } catch { /* Ignore malformed deployment configuration. */ }
  }
  if (process.env.NODE_ENV !== "production")
    origins.add("http://localhost:5173");
  return [...origins];
}

/** Native preflight is allowed, but a valid app session is still mandatory.
 * @param {unknown} origin
 */
export function permittedOrigin(origin) {
  return typeof origin === "string" && (
    authorizedParties().includes(origin) || origin === "http://127.0.0.1:43127"
  );
}

/** @typedef {{userId:string,email:string,sessionId?:string}} VerifiedAccount */
/** Injectable Clerk client factory keeps security checks deterministic in tests.
 * @param {typeof createClerkClient} makeClient
 * @param {boolean} includeSession
 */
export function createSessionVerifier(makeClient = createClerkClient, includeSession = false) {
  /** @param {import('node:http').IncomingMessage} req @returns {Promise<VerifiedAccount>} */
  return async function verifySession(req) {
    const secretKey = process.env.CLERK_SECRET_KEY;
    const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    if (!secretKey || !publishableKey)
      throw new AppAuthError(503, "Account sign-in is not configured on this deployment.");
    const authorization = req.headers.authorization;
    if (typeof authorization !== "string" || !/^Bearer \S+$/.test(authorization))
      throw new AppAuthError(401, "Sign in to your Trainkit account.");
    const parties = authorizedParties();
    const nativeRequest = req.headers.origin === undefined || req.headers.origin === "http://127.0.0.1:43127";
    let client, requestState;
    try {
      client = makeClient({ secretKey, publishableKey });
      // Forward only the bearer token: cookies can never substitute for this API contract.
      requestState = await client.authenticateRequest(
        new Request("https://trainkit.dev/api/auth-session", {
          headers: { Authorization: authorization },
        }),
        // Native SDK sessions can omit azp because they have no Origin. The SDK
        // still verifies signature/issuer/expiry; inspect its VERIFIED claims below.
        { acceptsToken: "session_token", ...(nativeRequest ? {} : { authorizedParties: parties }) },
      );
    } catch {
      throw new AppAuthError(401, "Your account session is invalid or expired. Sign in again.");
    }
    if (!requestState.isAuthenticated || requestState.tokenType !== "session_token")
      throw new AppAuthError(401, "Your account session is invalid or expired. Sign in again.");
    const auth = requestState.toAuth();
    const azp = auth.sessionClaims?.azp;
    const validParty = typeof azp === "string" ? parties.includes(azp) :
      azp === undefined && nativeRequest;
    if (!auth.userId || !auth.sessionId || !validParty)
      throw new AppAuthError(401, "Your account session is invalid or expired. Sign in again.");
    let user;
    try {
      user = await client.users.getUser(auth.userId);
    } catch {
      throw new AppAuthError(503, "Account verification is temporarily unavailable. Retry shortly.");
    }
    if (user.id !== auth.userId)
      throw new AppAuthError(401, "Your account session is invalid or expired. Sign in again.");
    const email = user.emailAddresses.find((entry) => entry.id === user.primaryEmailAddressId);
    if (!email || email.verification?.status !== "verified")
      throw new AppAuthError(403, "Verify your primary email address before using Trainkit.");
    return { userId: user.id, email: email.emailAddress, ...(includeSession?{sessionId:auth.sessionId}:{}) };
  };
}

export const verifyAppSession = createSessionVerifier();
export const verifyPushSession = createSessionVerifier(createClerkClient,true);

/** @param {(req:import('node:http').IncomingMessage)=>Promise<VerifiedAccount>} authenticate */
export function createAuthSessionHandler(authenticate = verifyAppSession) {
  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Origin");
    /** @param {number} status @param {unknown} value */
    const json = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(value));
    };
    const origin = req.headers.origin;
    if (origin && !permittedOrigin(origin))
      return json(403, { error: "Origin is not permitted." });
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization");
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET, OPTIONS");
      return json(405, { error: "Method not allowed." });
    }
    try {
      const account = await authenticate(req);
      return json(200, { user: { id: account.userId, email: account.email } });
    } catch (error) {
      return json(error instanceof AppAuthError ? error.status : 503, {
        error: error instanceof AppAuthError ? error.message : "Account verification is temporarily unavailable. Retry shortly.",
      });
    }
  };
}

export default createAuthSessionHandler();
