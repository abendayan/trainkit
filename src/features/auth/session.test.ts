import { afterEach, describe, expect, it } from "vitest";
import { accountStorageKey, configureAccountScope } from "../../lib/accountScope";
import { captureRequestSession, setRequestSession } from "./session";

afterEach(() => setRequestSession(null));

describe("verified request sessions", () => {
  it("locks account storage and requests without a verified session", () => {
    setRequestSession(null);
    expect(() => captureRequestSession()).toThrow("Sign in");
    expect(() => accountStorageKey("state")).toThrow("Sign in");
  });

  it("binds requests and storage to the verified provider user ID", async () => {
    setRequestSession({ userId: "user_123", sessionId: "session_1", getToken: async () => "token" });
    const request = captureRequestSession();
    expect(accountStorageKey("state")).toContain("user_123");
    expect(await request.authorization()).toBe("Bearer token");
    expect(request.userId).toBe("user_123");
    expect(request.sessionId).toBe("session_1");
  });

  it("rejects a token that completes after an account switch", async () => {
    let resolveToken!: (token: string) => void;
    setRequestSession({ userId: "one", sessionId: "s1", getToken: () => new Promise((resolve) => { resolveToken = resolve; }) });
    const request = captureRequestSession();
    const authorization = request.authorization();
    setRequestSession({ userId: "two", sessionId: "s2", getToken: async () => "two-token" });
    resolveToken("one-token");
    await expect(authorization).rejects.toThrow("account changed");
    expect(() => request.assertCurrent()).toThrow("account changed");
  });

  it("invalidates work on logout and same-user session replacement", () => {
    const session = { userId: "one", sessionId: "s1", getToken: async () => "token" };
    setRequestSession(session);
    const request = captureRequestSession();
    setRequestSession(null);
    setRequestSession(session);
    expect(() => request.assertCurrent()).toThrow("account changed");
  });

  it("rejects requests if account storage scope was independently changed", async () => {
    setRequestSession({ userId: "one", sessionId: "s1", getToken: async () => "token" });
    const request = captureRequestSession();
    configureAccountScope("two");
    await expect(request.authorization()).rejects.toThrow("account changed");
  });

  it("rejects an expired provider token", async () => {
    setRequestSession({ userId: "one", sessionId: "s1", getToken: async () => null });
    await expect(captureRequestSession().authorization()).rejects.toThrow("session expired");
  });
});
