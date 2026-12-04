import { afterEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { setRequestSession, captureRequestSession } from "../auth/session";
import { uploadCloudVersion, listCloudVersions } from "./cloud";
import { initialState } from "../../lib/storage";

vi.stubGlobal("crypto", webcrypto);
const account = (userId: string, getToken = async () => `token-${userId}`) =>
  ({ userId, sessionId: `session-${userId}`, getToken });
afterEach(() => { setRequestSession(null); vi.unstubAllGlobals(); });

describe("account-owned cloud requests", () => {
  it("sends a session bearer separately from the private pairing code", async () => {
    const fetcher = vi.fn(async (_url: string, _options?: RequestInit) => new Response(JSON.stringify({ versions: [] })));
    vi.stubGlobal("fetch", fetcher);
    setRequestSession(account("A"));
    await listCloudVersions("a".repeat(64));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ headers: {
      Authorization: "Bearer token-A", "X-Trainkit-Pairing": "a".repeat(64),
    } });
  });

  it("cannot use a different account's token when encryption finishes", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    setRequestSession(account("A"));
    const upload = uploadCloudVersion("a".repeat(64), initialState(), "synthetic-test-passphrase");
    setRequestSession(account("B"));
    await expect(upload).rejects.toThrow(/account changed/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects token resolution after logout or account change", async () => {
    let resolve!: (token: string) => void;
    setRequestSession(account("A", () => new Promise<string>(done => { resolve = done; })));
    const token = captureRequestSession().authorization();
    setRequestSession(null);
    resolve("old-account-token");
    await expect(token).rejects.toThrow(/account changed/);
    expect(() => captureRequestSession()).toThrow(/Sign in/);
  });
});
