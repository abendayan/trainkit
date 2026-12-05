import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createSyncHandler, encryptedEnvelope } from "../../api/sync.js";
import { AppAuthError, authorizedParties, createSessionVerifier, createAuthSessionHandler } from "../../api/auth-session.js";

const MAX = 3 * 1024 * 1024;
const code = "a".repeat(64);
const otherCode = "b".repeat(64);
const scope = (pairing = code, userId = "user_a") =>
  `sync/accounts/${createHash("sha256").update(userId).digest("hex")}/${createHash("sha256").update(pairing).digest("hex")}/`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = () => ({
  format: "trainkit-encrypted",
  version: 1,
  kdf: "PBKDF2-SHA256",
  iterations: 310000,
  salt: Buffer.alloc(16, 1).toString("base64"),
  iv: Buffer.alloc(12, 2).toString("base64"),
  ciphertext: Buffer.alloc(32, 3).toString("base64"),
});
type Entry = { text: string; uploadedAt: Date };
function fakeStore(pageSize = 1000) {
  const entries = new Map<string, Entry>();
  const store = {
    put: vi.fn(async (pathname: string, text: string, _options: unknown) => {
      entries.set(pathname, {
        text,
        uploadedAt: new Date("2026-12-04T15:00:00Z"),
      });
      return {};
    }),
    get: vi.fn(async (pathname: string, _options: unknown): Promise<any> => {
      const entry = entries.get(pathname);
      return entry
        ? {
            statusCode: 200,
            blob: { size: Buffer.byteLength(entry.text), pathname },
            stream: new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(entry.text));
                controller.close();
              },
            }),
          }
        : null;
    }),
    list: vi.fn(
      async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
        const all = [...entries].filter(([path]) => path.startsWith(prefix));
        const start = Number(cursor ?? 0);
        const page = all.slice(start, start + pageSize);
        return {
          blobs: page.map(([pathname, entry]) => ({
            pathname,
            size: Buffer.byteLength(entry.text),
            uploadedAt: entry.uploadedAt,
          })),
          hasMore: start + page.length < all.length,
          cursor:
            start + page.length < all.length
              ? String(start + page.length)
              : undefined,
        };
      },
    ),
    del: vi.fn(async (paths: string | string[]) => {
      for (const path of typeof paths === "string" ? [paths] : paths)
        entries.delete(path);
    }),
  };
  const handler = createSyncHandler(
    store as unknown as Parameters<typeof createSyncHandler>[0],
    async (req) => {
      if (req.headers.authorization === "Bearer session-unverified")
        throw new AppAuthError(403, "Verify your primary email address before using Trainkit.");
      const userId = req.headers.authorization === "Bearer session-a" ? "user_a" :
        req.headers.authorization === "Bearer session-b" ? "user_b" : undefined;
      if (!userId) throw new AppAuthError(401, "Sign in to your Trainkit account.");
      return { userId, email: `${userId}@example.com` };
    },
  );
  async function request(
    method = "GET",
    options: {
      pairing?: string | null;
      session?: string | null;
      path?: string;
      body?: unknown;
      chunks?: Uint8Array[];
      headers?: Record<string, string>;
    } = {},
  ) {
    const req = {
      method,
      url: options.path ?? "/api/sync",
      body: options.body,
      headers: {
        host: "trainkit.dev",
        ...(options.session === null ? {} : { authorization: `Bearer ${options.session ?? "session-a"}` }),
        ...(options.pairing === null
          ? {}
          : { "x-trainkit-pairing": options.pairing ?? code }),
        ...options.headers,
      },
      async *[Symbol.asyncIterator]() {
        for (const chunk of options.chunks ?? []) yield chunk;
      },
    };
    const headers = new Map<string, unknown>();
    let sent = false,
      status = 0;
    const chunks: Buffer[] = [];
    const res = {
      setHeader(key: string, value: unknown) {
        headers.set(key.toLowerCase(), value);
      },
      writeHead(value: number, values?: Record<string, unknown>) {
        if (sent) throw new Error("Headers already sent");
        sent = true;
        status = value;
        for (const [key, v] of Object.entries(values ?? {}))
          headers.set(key.toLowerCase(), v);
      },
      write(value: Buffer) {
        chunks.push(value);
        return true;
      },
      end(value?: Buffer | string) {
        if (value !== undefined) chunks.push(Buffer.from(value));
      },
    };
    await handler(
      req as unknown as IncomingMessage,
      res as unknown as ServerResponse,
    );
    const text = Buffer.concat(chunks).toString("utf8");
    return { status, headers, text, json: () => JSON.parse(text) };
  }
  return { entries, store, request };
}
beforeEach(() => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-only-token");
  vi.stubEnv("BLOB_STORE_ID", "");
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => vi.unstubAllEnvs());

describe("sync authentication and origins", () => {
  it("requires a verified app session independently of the pairing secret", async () => {
    const { request, store } = fakeStore();
    for (const session of [null, "forged", code, "expired"])
      expect((await request("PUT", { session, body: envelope() })).status).toBe(401);
    expect((await request("PUT", { session: "session-unverified", body: envelope() })).status).toBe(403);
    expect(store.put).not.toHaveBeenCalled();
    expect(store.list).not.toHaveBeenCalled();
  });
  it("requires a 256-bit lowercase pairing code before touching storage", async () => {
    const { request, store } = fakeStore();
    for (const pairing of [
      null,
      "short",
      "A".repeat(64),
      "a".repeat(63),
      `${code}/../`,
    ])
      expect((await request("GET", { pairing })).status).toBe(401);
    expect(store.list).not.toHaveBeenCalled();
  });
  it("allows same-origin and the fixed native origin, rejects other origins", async () => {
    const { request, store } = fakeStore();
    expect(
      (
        await request("GET", {
          headers: { origin: "https://trainkit.dev" },
        })
      ).headers.get("access-control-allow-origin"),
    ).toBe("https://trainkit.dev");
    const preflight = await request("OPTIONS", {
      pairing: null,
      headers: { origin: "http://127.0.0.1:43127" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toBe(
      "Authorization, Content-Type, X-Trainkit-Pairing",
    );
    for (const origin of [
      "https://attacker.example",
      "http://127.0.0.1:43128",
      "http://localhost:43127",
      "null",
      "http://trainkit.dev",
    ])
      expect(
        (await request("PUT", { headers: { origin }, body: envelope() }))
          .status,
      ).toBe(403);
    expect(store.put).not.toHaveBeenCalled();
  });
  it("rejects methods and unconfigured deployments with useful status codes", async () => {
    const { request, store } = fakeStore();
    expect((await request("POST")).status).toBe(405);
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    expect((await request()).status).toBe(503);
    expect(store.list).not.toHaveBeenCalled();
    vi.stubEnv("BLOB_STORE_ID", "store_oidc");
    expect((await request()).status).toBe(200);
  });
});

describe("sync namespace isolation and deletion", () => {
  it("isolates two verified accounts using the same pairing code", async () => {
    const { request, entries, store } = fakeStore();
    const snapshotId = (await request("PUT", { body: envelope() })).json().id;
    expect((await request("GET", { session: "session-b" })).json()).toEqual({ versions: [] });
    expect((await request("GET", { session: "session-b", path: `/api/sync?id=${snapshotId}` })).status).toBe(404);
    expect((await request("DELETE", { session: "session-b" })).json()).toEqual({ deleted: 0 });
    expect(entries.has(`${scope()}${snapshotId}.json`)).toBe(true);
    expect((await request("PUT", { session: "session-b", body: envelope() })).status).toBe(201);
    expect((await request("GET")).json().versions).toHaveLength(1);
    expect((await request("DELETE")).json()).toEqual({ deleted: 1 });
    expect([...entries.keys()][0]).toMatch(new RegExp(`^${scope(code, "user_b")}`));
    expect(store.put.mock.calls[0][0]).not.toContain("user_a");
  });
  it("does not expose old pairing-only collections to an authenticated account", async () => {
    const { request, entries } = fakeStore();
    const oldPath = `sync/${createHash("sha256").update(code).digest("hex")}/${id(1)}.json`;
    entries.set(oldPath, { text: JSON.stringify(envelope()), uploadedAt: new Date() });
    expect((await request()).json()).toEqual({ versions: [] });
    expect((await request("GET", { path: `/api/sync?id=${id(1)}` })).status).toBe(404);
    expect((await request("DELETE")).json()).toEqual({ deleted: 0 });
    expect(entries.has(oldPath)).toBe(true);
  });
  it("hashes pairing codes, creates immutable paths, and prevents cross-code reads/list/deletion", async () => {
    const { request, entries, store } = fakeStore();
    const uploaded = await request("PUT", { body: envelope() });
    expect(uploaded.status).toBe(201);
    const snapshotId = uploaded.json().id;
    expect([...entries.keys()]).toEqual([`${scope()}${snapshotId}.json`]);
    expect([...entries.keys()][0]).not.toContain(code);
    expect(store.put.mock.calls[0][2]).toMatchObject({
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    expect((await request("GET", { pairing: otherCode })).json()).toEqual({
      versions: [],
    });
    expect(
      (
        await request("GET", {
          pairing: otherCode,
          path: `/api/sync?id=${snapshotId}`,
        })
      ).status,
    ).toBe(404);
    expect((await request("DELETE", { pairing: otherCode })).json()).toEqual({
      deleted: 0,
    });
    expect(entries.size).toBe(1);
    expect(
      (await request("GET", { path: `/api/sync?id=${snapshotId}` })).json(),
    ).toEqual(envelope());
    expect((await request("DELETE")).json()).toEqual({ deleted: 1 });
    expect(entries.size).toBe(0);
  });
  it("rejects malformed paths and identifier-bearing delete requests before mutation", async () => {
    const { request, entries, store } = fakeStore();
    entries.set(`${scope()}${id(1)}.json`, {
      text: JSON.stringify(envelope()),
      uploadedAt: new Date(),
    });
    for (const path of [
      "/api/sync?id=../other",
      "/api/sync?id=",
      `/api/sync?id=${id(1)}&id=${id(2)}`,
      "http://[",
    ])
      expect((await request("GET", { path })).status).toBe(400);
    expect(
      (await request("DELETE", { path: `/api/sync?id=${id(1)}` })).status,
    ).toBe(400);
    expect(entries.size).toBe(1);
    expect(store.del).not.toHaveBeenCalled();
  });
  it("follows list pagination for all-version deletion without touching another namespace", async () => {
    const { request, entries } = fakeStore(2);
    for (let n = 1; n <= 5; n++)
      entries.set(`${scope()}${id(n)}.json`, {
        text: JSON.stringify(envelope()),
        uploadedAt: new Date(),
      });
    entries.set(`${scope(otherCode)}${id(1)}.json`, {
      text: JSON.stringify(envelope()),
      uploadedAt: new Date(),
    });
    expect((await request("DELETE")).json()).toEqual({ deleted: 5 });
    expect([...entries.keys()]).toEqual([`${scope(otherCode)}${id(1)}.json`]);
  });
});

describe("ciphertext envelope and transfer limits", () => {
  it("requires canonical base64 with the actual salt, IV and authentication-tag lengths", () => {
    expect(encryptedEnvelope(envelope())).toBe(true);
    for (const value of [
      { ...envelope(), salt: "A".repeat(24) },
      { ...envelope(), iv: `${"A".repeat(15)}=` },
      { ...envelope(), ciphertext: "A".repeat(25) },
      { ...envelope(), ciphertext: Buffer.alloc(16).toString("base64") },
      { ...envelope(), plaintext: "health" },
      { ...envelope(), iterations: 1 },
    ])
      expect(encryptedEnvelope(value)).toBe(false);
  });
  it("rejects plaintext, malformed JSON, object/string/stream oversize before upload", async () => {
    const { request, store } = fakeStore();
    for (const body of [
      "",
      "{",
      { profile: { name: "Private health" } },
      { ...envelope(), extra: "data" },
    ])
      expect((await request("PUT", { body })).status).toBe(400);
    expect((await request("PUT", { body: "x".repeat(MAX + 1) })).status).toBe(
      413,
    );
    expect(
      (
        await request("PUT", {
          chunks: [new Uint8Array(MAX), new Uint8Array(1)],
        })
      ).status,
    ).toBe(413);
    expect(
      (
        await request("PUT", {
          body: envelope(),
          headers: { "content-length": String(MAX + 1) },
        })
      ).status,
    ).toBe(413);
    expect(store.put).not.toHaveBeenCalled();
  });
  it("accepts chunked encrypted JSON and refuses overwriting an existing version", async () => {
    const { request, entries } = fakeStore();
    const bytes = new TextEncoder().encode(JSON.stringify(envelope()));
    expect(
      (await request("PUT", { chunks: [bytes.slice(0, 30), bytes.slice(30)] }))
        .status,
    ).toBe(201);
    expect(
      (
        await request("PUT", {
          path: `/api/sync?id=${id(1)}`,
          body: envelope(),
        })
      ).status,
    ).toBe(400);
    expect(entries.size).toBe(1);
  });
  it("bounds the actual download stream and returns a clean error before response headers on failure", async () => {
    const { request, store } = fakeStore();
    store.get.mockResolvedValue({
      statusCode: 200,
      blob: { size: 1 },
      stream: new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(MAX + 1));
          c.close();
        },
      }),
    });
    expect(
      (await request("GET", { path: `/api/sync?id=${id(1)}` })).status,
    ).toBe(413);
    store.get.mockResolvedValue({
      statusCode: 200,
      blob: { size: 1 },
      stream: new ReadableStream({
        pull() {
          throw new Error("Storage failed mid-read");
        },
      }),
    });
    const failed = await request("GET", { path: `/api/sync?id=${id(1)}` });
    expect(failed.status).toBe(502);
    expect(failed.headers.get("cache-control")).toBe("no-store");
    expect(failed.text).not.toContain("Storage failed");
  });
});

describe("immutable version retention", () => {
  it("keeps simultaneous immutable uploads distinct and visible", async () => {
    const { request, entries } = fakeStore();
    const [a, b] = await Promise.all([
      request("PUT", { body: envelope() }),
      request("PUT", { body: envelope() }),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.json().id).not.toBe(b.json().id);
    expect(entries.size).toBe(2);
    expect((await request()).json().versions).toHaveLength(2);
  });
  it("finds the actual newest 20 across pages and prunes old uploads after a new immutable version", async () => {
    const { request, entries } = fakeStore(3);
    for (let n = 1; n <= 25; n++)
      entries.set(`${scope()}${id(n)}.json`, {
        text: JSON.stringify(envelope()),
        uploadedAt: new Date(`2026-12-04T14:${String(n).padStart(2, "0")}:00Z`),
      });
    const listed = (await request()).json().versions;
    expect(listed).toHaveLength(20);
    expect(listed[0].id).toBe(id(25));
    expect((await request("PUT", { body: envelope() })).status).toBe(201);
    expect(entries.size).toBe(20);
    expect(entries.has(`${scope()}${id(6)}.json`)).toBe(false);
    expect(entries.has(`${scope()}${id(7)}.json`)).toBe(true);
  });
  it("does not delete any previous version when upload fails", async () => {
    const { request, entries, store } = fakeStore();
    entries.set(`${scope()}${id(1)}.json`, {
      text: JSON.stringify(envelope()),
      uploadedAt: new Date(),
    });
    store.put.mockRejectedValue(new Error("Unavailable"));
    expect((await request("PUT", { body: envelope() })).status).toBe(502);
    expect(store.del).not.toHaveBeenCalled();
    expect(entries.size).toBe(1);
  });
});

describe("private storage failure boundaries", () => {
  it("rejects invalid stored content without returning its plaintext", async () => {
    const { request, entries } = fakeStore();
    entries.set(`${scope()}${id(1)}.json`, {
      text: JSON.stringify({ privateHealth: "must never be returned" }),
      uploadedAt: new Date(),
    });
    const result = await request("GET", { path: `/api/sync?id=${id(1)}` });
    expect(result.status).toBe(502);
    expect(result.text).not.toContain("must never be returned");
  });
  it("filters unexpected namespace paths even when a store returns unrelated entries", async () => {
    const { request, store } = fakeStore();
    const metadata = { size: 20, uploadedAt: new Date() };
    store.list.mockResolvedValue({
      blobs: [
        { ...metadata, pathname: `${scope(otherCode)}${id(1)}.json` },
        { ...metadata, pathname: `${scope()}nested/${id(2)}.json` },
        { ...metadata, pathname: `${scope()}${id(3)}.json` },
      ],
      hasMore: false,
      cursor: undefined,
    });
    expect(
      (await request()).json().versions.map((v: { id: string }) => v.id),
    ).toEqual([id(3)]);
    await request("DELETE");
    expect(store.del).toHaveBeenCalledExactlyOnceWith([
      `${scope()}${id(3)}.json`,
    ]);
  });
  it("fails cleanly on a repeated pagination cursor without deleting partial results", async () => {
    const { request, store } = fakeStore();
    store.list.mockResolvedValue({ blobs: [], hasMore: true, cursor: "stuck" });
    const result = await request("DELETE");
    expect(result.status).toBe(502);
    expect(store.del).not.toHaveBeenCalled();
    expect(result.text).not.toContain("cursor");
  });
});


describe("Clerk session and verified email boundary", () => {
  function clerkVerifier() {
    vi.stubEnv("CLERK_SECRET_KEY", "server-only-test-key");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "public-test-key");
    const state = {
      isAuthenticated: true,
      tokenType: "session_token",
      toAuth: () => ({ userId: "user_a", sessionId: "sess_a", sessionClaims: { azp: "https://trainkit.dev" } }),
    };
    const user = {
      id: "user_a", primaryEmailAddressId: "email_a",
      emailAddresses: [{ id: "email_a", emailAddress: "athlete@example.com", verification: { status: "verified" } }],
    };
    const authenticateRequest = vi.fn(async (_request: Request, _options: unknown) => state);
    const getUser = vi.fn(async (_userId: string) => user);
    const client = { authenticateRequest, users: { getUser } };
    const makeClient = vi.fn(() => client);
    const verify = createSessionVerifier(makeClient as unknown as Parameters<typeof createSessionVerifier>[0]);
    const req = (authorization: string | undefined = "Bearer valid-session", extraHeaders: Record<string, string> = {}) =>
      ({ headers: { authorization, ...extraHeaders } }) as unknown as IncomingMessage;
    return { verify, req, state, user, authenticateRequest, getUser, makeClient };
  }
  it("requires both server-configured Clerk keys before invoking Clerk", async () => {
    const { verify, req, makeClient } = clerkVerifier();
    for (const key of ["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]) {
      const old = process.env[key]!;
      vi.stubEnv(key, "");
      await expect(verify(req())).rejects.toMatchObject({ status: 503 });
      vi.stubEnv(key, old);
    }
    expect(makeClient).not.toHaveBeenCalled();
  });
  it("requires an explicit bearer token and never accepts a cookie-only session", async () => {
    const { verify, req, authenticateRequest, getUser } = clerkVerifier();
    for (const token of [undefined, "", "Basic valid-session", "Bearer ", "Bearer one two"])
      await expect(verify({ headers: { authorization: token, cookie: "__session=cookie-only" } } as unknown as IncomingMessage)).rejects.toMatchObject({ status: 401 });
    expect(authenticateRequest).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalled();
  });
  it("verifies only session tokens, explicit authorized parties, and server-fetched primary email", async () => {
    const { verify, req, authenticateRequest, getUser } = clerkVerifier();
    await expect(verify(req("Bearer valid-session", { origin: "https://trainkit.dev", cookie: "secret-cookie", "x-user-id": "user_b" })))
      .resolves.toEqual({ userId: "user_a", email: "athlete@example.com" });
    const [request, options] = authenticateRequest.mock.calls[0];
    expect(request.headers.get("Authorization")).toBe("Bearer valid-session");
    expect(request.headers.get("Cookie")).toBeNull();
    expect(options).toEqual({ acceptsToken: "session_token", authorizedParties: ["https://trainkit.dev", "https://trainkit-gamma.vercel.app"] });
    expect(getUser).toHaveBeenCalledExactlyOnceWith("user_a");
  });
  it("rejects forged/expired/rejected tokens without querying user or storage", async () => {
    const { verify, req, state, authenticateRequest, getUser } = clerkVerifier();
    authenticateRequest.mockRejectedValueOnce(new Error("secret provider failure"));
    await expect(verify(req("Bearer forged"))).rejects.toMatchObject({ status: 401 });
    state.isAuthenticated = false;
    await expect(verify(req("Bearer expired"))).rejects.toMatchObject({ status: 401 });
    state.isAuthenticated = true;
    state.tokenType = "api_key";
    await expect(verify(req("Bearer machine"))).rejects.toMatchObject({ status: 401 });
    expect(getUser).not.toHaveBeenCalled();
  });
  it("rejects absent or foreign authorized-party claims before user lookup", async () => {
    const { verify, req, state, getUser } = clerkVerifier();
    for (const azp of ["", "https://attacker.example", "https://trainkit.dev.attacker.example"]) {
      state.toAuth = () => ({ userId: "user_a", sessionId: "sess_a", sessionClaims: { azp } });
      await expect(verify(req())).rejects.toMatchObject({ status: 401 });
    }
    expect(getUser).not.toHaveBeenCalled();
  });
  it("accepts SDK-verified native sessions without azp only without Origin or on the exact bundled loopback origin", async () => {
    const { verify, req, state, authenticateRequest, getUser } = clerkVerifier();
    state.toAuth = () => ({ userId: "user_a", sessionId: "sess_a", sessionClaims: {} }) as ReturnType<typeof state.toAuth>;
    await expect(verify(req())).resolves.toMatchObject({ userId: "user_a" });
    await expect(verify(req("Bearer valid-session", { origin: "http://127.0.0.1:43127" }))).resolves.toMatchObject({ userId: "user_a" });
    expect(authenticateRequest.mock.calls.slice(0,2).every(([, options]) => JSON.stringify(options) === JSON.stringify({ acceptsToken: "session_token" }))).toBe(true);
    getUser.mockClear();
    for (const origin of ["https://trainkit.dev", "https://attacker.example", "http://127.0.0.1:43128", "null", ""]) {
      await expect(verify(req("Bearer valid-session", { origin, "x-trainkit-native": "true" }))).rejects.toMatchObject({ status: 401 });
    }
    state.isAuthenticated = false;
    await expect(verify(req("Bearer forged-native", { origin: "http://127.0.0.1:43127" }))).rejects.toMatchObject({ status: 401 });
    expect(getUser).not.toHaveBeenCalled();
  });
  it("does not substitute a verified secondary email for an unverified primary", async () => {
    const { verify, req, user } = clerkVerifier();
    user.emailAddresses[0].verification.status = "unverified";
    user.emailAddresses.push({ id: "secondary", emailAddress: "verified@example.com", verification: { status: "verified" } });
    await expect(verify(req())).rejects.toMatchObject({ status: 403 });
    user.primaryEmailAddressId = "missing";
    await expect(verify(req())).rejects.toMatchObject({ status: 403 });
  });
  it("fails closed when provider lookup fails or returns a different user", async () => {
    const { verify, req, getUser, user } = clerkVerifier();
    getUser.mockRejectedValueOnce(new Error("provider unavailable and secret details"));
    await expect(verify(req())).rejects.toMatchObject({ status: 503 });
    user.id = "user_b";
    await expect(verify(req())).rejects.toMatchObject({ status: 401 });
  });
  it("uses exact server deployment origins and permits localhost only in development", () => {
    vi.stubEnv("VERCEL_URL", "trainkit-git-feature-team.vercel.app");
    vi.stubEnv("VERCEL_BRANCH_URL", "trainkit-feature-team.vercel.app");
    expect(authorizedParties()).toContain("https://trainkit-git-feature-team.vercel.app");
    expect(authorizedParties()).not.toContain("http://localhost:5173");
    expect(authorizedParties().some((origin) => origin.includes("*"))).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(authorizedParties()).toContain("http://localhost:5173");
    vi.stubEnv("VERCEL_URL", "attacker.example/path");
    expect(authorizedParties()).not.toContain("https://attacker.example");
  });
});

describe("account-session response", () => {
  async function requestAccount(authenticate: Parameters<typeof createAuthSessionHandler>[0], method = "GET", origin?: string) {
    let status = 0, text = "";
    const headers = new Map<string, unknown>();
    const res = {
      setHeader: (key: string, value: unknown) => headers.set(key.toLowerCase(), value),
      writeHead: (value: number) => { status = value; },
      end: (value?: string) => { text = value ?? ""; },
    };
    await createAuthSessionHandler(authenticate)(
      { method, headers: { origin } } as unknown as IncomingMessage,
      res as unknown as ServerResponse,
    );
    return { status, text, headers };
  }
  it("returns only the verified account id and email with no-store", async () => {
    const result = await requestAccount(async () => ({ userId: "user_a", email: "athlete@example.com" }));
    expect(result.status).toBe(200);
    expect(JSON.parse(result.text)).toEqual({ user: { id: "user_a", email: "athlete@example.com" } });
    expect(result.headers.get("cache-control")).toBe("no-store");
  });
  it("preserves expected auth statuses and never exposes unexpected provider errors", async () => {
    for (const status of [401, 403, 503])
      expect((await requestAccount(async () => { throw new AppAuthError(status, "Safe message"); })).status).toBe(status);
    const failed = await requestAccount(async () => { throw new Error("secret-provider-details"); });
    expect(failed.status).toBe(503);
    expect(failed.text).not.toContain("secret-provider-details");
  });
  it("rejects foreign origins and unsupported methods before authentication", async () => {
    const authenticate = vi.fn(async () => ({ userId: "user_a", email: "athlete@example.com" }));
    expect((await requestAccount(authenticate, "GET", "https://attacker.example")).status).toBe(403);
    expect((await requestAccount(authenticate, "POST")).status).toBe(405);
    expect((await requestAccount(authenticate, "OPTIONS", "https://trainkit.dev")).status).toBe(204);
    expect(authenticate).not.toHaveBeenCalled();
  });
});
