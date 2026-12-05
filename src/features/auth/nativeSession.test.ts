import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../connections/bridge", () => ({ nativeCall: vi.fn() }));
import { nativeCall } from "../connections/bridge";
import { verifyNativeAccount } from "./nativeSession";
const session = { userId: "user_a", sessionId: "session_a", token: "native-token" };
beforeEach(() => { vi.mocked(nativeCall).mockReset(); vi.mocked(nativeCall).mockResolvedValue(session); });
afterEach(() => vi.unstubAllGlobals());
describe("native account verification", () => {
  it("requires server-verified email and binds future tokens to the same native identity", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: { id: "user_a", email: "a@example.com" } })));
    vi.stubGlobal("fetch", fetcher);
    const account = await verifyNativeAccount(new AbortController().signal);
    expect(account?.id).toBe("user_a");
    expect(fetcher.mock.calls[0][0]).toBe("https://trainkit.dev/api/auth-session");
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: "omit", headers: { Authorization: "Bearer native-token" } });
    vi.mocked(nativeCall).mockResolvedValue({ ...session, userId: "user_b" });
    await expect(account!.getToken()).rejects.toThrow("account changed");
  });
  it("rejects an identity change while server verification is in flight", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      vi.mocked(nativeCall).mockResolvedValue({ ...session, sessionId: "replacement" });
      return new Response(JSON.stringify({ user: { id: "user_a", email: "a@example.com" } }));
    }));
    await expect(verifyNativeAccount(new AbortController().signal)).rejects.toThrow("account changed");
  });
  it("does not unlock for mismatched users, unverified emails or absent native sessions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: { id: "other", email: "a@example.com" } }))));
    await expect(verifyNativeAccount(new AbortController().signal)).rejects.toThrow("could not be verified");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })));
    await expect(verifyNativeAccount(new AbortController().signal)).rejects.toThrow("Verify your primary email");
    vi.mocked(nativeCall).mockResolvedValue(null);
    expect(await verifyNativeAccount(new AbortController().signal)).toBeNull();
  });
});
