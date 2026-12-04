import { afterEach, describe, expect, it, vi } from "vitest";
import handler from "../../api/expl.js";
import type { IncomingMessage, ServerResponse } from "node:http";

async function request(url: string, method = "GET") {
  let status = 200,
    body = "";
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (key: string, value: string) => {
      headers[key] = value;
    },
    writeHead: (code: number, values: Record<string, string> = {}) => {
      status = code;
      Object.assign(headers, values);
    },
    end: (value = "") => {
      body = value;
    },
  };
  await handler(
    { url, method } as IncomingMessage,
    res as unknown as ServerResponse,
  );
  return { status, body, headers };
}
afterEach(() => vi.unstubAllGlobals());
describe("EXPL public source proxy", () => {
  it("rejects arbitrary URLs and traversal without contacting a source", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(
      (await request("/api/expl?file=https%3A%2F%2Fother.test%2Fdata.json"))
        .status,
    ).toBe(400);
    expect((await request("/api/expl?file=..%2Fprivate.json")).status).toBe(
      400,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("accepts only GET", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await request("/api/expl", "POST")).status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fetches only fixed-host public JSON and returns cacheable source data", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"plans":[]}'));
    vi.stubGlobal("fetch", fetch);
    const result = await request("/api/expl?file=plans.json");
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ plans: [] });
    expect(fetch.mock.calls[0][0]).toBe(
      "https://www.expl.space/resources/plans.json",
    );
    expect(fetch.mock.calls[0][1]).not.toHaveProperty("body");
  });
  it("accepts the UTF-8 BOM present in the published base-training plan", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response('\uFEFF{"workouts":[]}')),
    );
    const result = await request("/api/expl?file=basetraining_pfitz_60.json");
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ workouts: [] });
  });
  it("returns an actionable error for unavailable or non-JSON source data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html>Unavailable</html>")),
    );
    const result = await request("/api/expl");
    expect(result.status).toBe(502);
    expect(JSON.parse(result.body).error).toMatch(/CSV/);
  });
});
