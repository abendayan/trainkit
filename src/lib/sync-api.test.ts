import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createSyncHandler, encryptedEnvelope } from "../../api/sync.js";

const MAX = 3 * 1024 * 1024;
const code = "a".repeat(64);
const otherCode = "b".repeat(64);
const scope = (pairing = code) =>
  `sync/${createHash("sha256").update(pairing).digest("hex")}/`;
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
  );
  async function request(
    method = "GET",
    options: {
      pairing?: string | null;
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
        host: "trainkit.example",
        ...(options.pairing === null
          ? {}
          : { authorization: `Bearer ${options.pairing ?? code}` }),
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
          headers: { origin: "https://trainkit.example" },
        })
      ).headers.get("access-control-allow-origin"),
    ).toBe("https://trainkit.example");
    const preflight = await request("OPTIONS", {
      pairing: null,
      headers: { origin: "http://127.0.0.1:43127" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toBe(
      "Authorization, Content-Type",
    );
    for (const origin of [
      "https://attacker.example",
      "http://127.0.0.1:43128",
      "http://localhost:43127",
      "null",
      "http://trainkit.example",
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
