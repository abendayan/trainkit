// This proxy only retrieves publicly accessible plan JSON from the requested
// source. It never accepts health records, arbitrary URLs or credentials.
/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export default async function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("Method not allowed");
    return;
  }
  const file =
    new URL(req.url || "/", "https://trainkit.local").searchParams.get(
      "file",
    ) || "plans.json";
  if (
    !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,159}\.json$/.test(file) ||
    file.includes("..")
  ) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: "Choose a valid plan from the EXPL.SPACE catalog.",
      }),
    );
    return;
  }
  try {
    const upstream = await fetch(`https://www.expl.space/resources/${file}`, {
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
      headers: { Accept: "application/json" },
    });
    if (!upstream.ok || !upstream.body) throw new Error("Source unavailable");
    const reader = upstream.body.getReader();
    /** @type {Uint8Array[]} */
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 2_000_000) {
          await reader.cancel();
          throw new Error("Source too large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const data = JSON.parse(
      Buffer.concat(chunks)
        .toString("utf8")
        .replace(/^\uFEFF/, ""),
    );
    if (!data || typeof data !== "object")
      throw new Error("Invalid source JSON");
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
    });
    res.end(JSON.stringify(data));
  } catch {
    res.writeHead(502, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        error:
          "EXPL.SPACE could not be reached. Try again later or import your own CSV schedule.",
      }),
    );
  }
}
