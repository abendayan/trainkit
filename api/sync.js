import { createHash, randomUUID } from "node:crypto";
import { put, get, list, del } from "@vercel/blob";
import { AppAuthError, permittedOrigin, verifyAppSession } from "./auth-session.js";

const MAX = 3 * 1024 * 1024;
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
/** @param {unknown} value @param {number} min @param {number} max */
function canonicalBase64(value, min, max) {
  if (
    typeof value !== "string" ||
    value.length > MAX ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    return false;
  const bytes = Buffer.from(value, "base64");
  return (
    bytes.length >= min &&
    bytes.length <= max &&
    bytes.toString("base64") === value
  );
}
/** @param {unknown} value */
export function encryptedEnvelope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = /** @type {Record<string, unknown>} */ (value);
  return (
    Object.keys(v).sort().join(",") ===
      "ciphertext,format,iterations,iv,kdf,salt,version" &&
    v.format === "trainkit-encrypted" &&
    v.version === 1 &&
    v.kdf === "PBKDF2-SHA256" &&
    v.iterations === 310000 &&
    canonicalBase64(v.salt, 16, 16) &&
    canonicalBase64(v.iv, 12, 12) &&
    canonicalBase64(v.ciphertext, 17, MAX)
  );
}
/** @param {import('node:http').IncomingMessage & {body?: unknown}} req */
async function bodyText(req) {
  if (req.body !== undefined) {
    const text =
      typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(text) > MAX) throw new Error("size");
    return text;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > MAX) throw new Error("size");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}
/** Injectable transport for deterministic tenant-isolation tests.
 * @param {{put:typeof put,get:typeof get,list:typeof list,del:typeof del}} store
 * @param {typeof verifyAppSession} authenticate
 */
export function createSyncHandler(store, authenticate = verifyAppSession) {
  /** All pages must be collected before deleting: deletion can invalidate offset cursors.
   * @param {string} prefix
   */
  async function versions(prefix) {
    /** @type {import('@vercel/blob').ListBlobResultBlob[]} */
    const blobs = [];
    /** @type {string | undefined} */
    let cursor;
    const seen = new Set();
    do {
      const result = await store.list({
        prefix,
        limit: 1000,
        ...(cursor ? { cursor } : {}),
      });
      blobs.push(
        ...result.blobs.filter(
          (blob) =>
            blob.pathname.startsWith(prefix) &&
            blob.pathname.endsWith(".json") &&
            uuid.test(blob.pathname.slice(prefix.length, -5)),
        ),
      );
      if (!result.hasMore) break;
      if (!result.cursor || seen.has(result.cursor))
        throw new Error("Invalid storage cursor");
      cursor = result.cursor;
      seen.add(cursor);
    } while (true);
    return [
      ...new Map(blobs.map((blob) => [blob.pathname, blob])).values(),
    ].sort(
      (a, b) =>
        b.uploadedAt.getTime() - a.uploadedAt.getTime() ||
        a.pathname.localeCompare(b.pathname),
    );
  }
  /** @param {ReadableStream<Uint8Array>} stream */
  async function ciphertextText(stream) {
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > MAX) {
          await reader.cancel().catch(() => {});
          throw new Error("size");
        }
        chunks.push(Buffer.from(chunk.value));
      }
      return Buffer.concat(chunks).toString("utf8");
    } finally {
      reader.releaseLock();
    }
  }
  /** @param {import('node:http').IncomingMessage & {body?:unknown}} req @param {import('node:http').ServerResponse} res */
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Origin");
    /** @param {number} code @param {unknown} value */
    const json = (code, value) => {
      res.writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(value));
    };
    const origin = req.headers.origin;
    if (origin && !permittedOrigin(origin))
      return json(403, { error: "Origin is not permitted." });
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") {
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, PUT, DELETE, OPTIONS",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, X-Trainkit-Pairing",
      );
      res.writeHead(204);
      res.end();
      return;
    }
    if (!["GET", "PUT", "DELETE"].includes(req.method ?? "")) {
      res.setHeader("Allow", "GET, PUT, DELETE, OPTIONS");
      return json(405, { error: "Method not allowed." });
    }
    let account;
    try {
      account = await authenticate(req);
      if (!account || typeof account.userId !== "string" || !account.userId)
        throw new AppAuthError(401, "Sign in to your Trainkit account.");
    } catch (error) {
      return json(error instanceof AppAuthError ? error.status : 503, {
        error: error instanceof AppAuthError ? error.message : "Account verification is temporarily unavailable. Retry shortly.",
      });
    }
    const pairing = req.headers["x-trainkit-pairing"];
    if (typeof pairing !== "string" || !/^[a-f0-9]{64}$/.test(pairing))
      return json(401, { error: "A valid device pairing code is required." });
    if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID)
      return json(503, {
        error: "Private transfer storage is not configured on this deployment.",
      });
    const prefix = `sync/accounts/${createHash("sha256").update(account.userId).digest("hex")}/${createHash("sha256").update(pairing).digest("hex")}/`;
    let id;
    try {
      const url = new URL(req.url ?? "/", "https://trainkit.local");
      id = url.searchParams.get("id");
      if (
        url.searchParams.getAll("id").length > 1 ||
        (id !== null && !uuid.test(id))
      )
        return json(400, { error: "Invalid snapshot identifier." });
    } catch {
      return json(400, { error: "Invalid transfer URL." });
    }
    if (id && req.method !== "GET")
      return json(400, {
        error:
          "Only downloads accept a snapshot identifier. Uploads create new versions; deletion removes all versions for this pairing code.",
      });
    try {
      if (req.method === "GET" && id) {
        const data = await store.get(`${prefix}${id}.json`, {
          access: "private",
          useCache: false,
        });
        if (!data || data.statusCode !== 200)
          return json(404, {
            error: "Snapshot not found for this pairing code.",
          });
        if (data.blob.size > MAX) {
          await data.stream.cancel().catch(() => {});
          return json(413, {
            error: "Snapshot exceeds the supported transfer size.",
          });
        }
        const text = await ciphertextText(data.stream);
        if (!encryptedEnvelope(JSON.parse(text)))
          throw new Error("Invalid saved ciphertext");
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(text),
        });
        res.end(text);
        return;
      }
      if (req.method === "GET") {
        const blobs = await versions(prefix);
        return json(200, {
          versions: blobs.slice(0, 20).map((b) => ({
            id: b.pathname.slice(prefix.length, -5),
            uploadedAt: b.uploadedAt.toISOString(),
            size: b.size,
          })),
        });
      }
      if (req.method === "DELETE") {
        const blobs = await versions(prefix);
        if (blobs.length) await store.del(blobs.map((b) => b.pathname));
        return json(200, { deleted: blobs.length });
      }
      if (Number(req.headers["content-length"] ?? 0) > MAX)
        return json(413, {
          error:
            "Encrypted transfer is limited to 3 MB. Use a file backup for larger records.",
        });
      let text, envelope;
      try {
        text = await bodyText(req);
        envelope = JSON.parse(text);
      } catch (e) {
        return json(e instanceof Error && e.message === "size" ? 413 : 400, {
          error: "Provide a valid encrypted backup up to 3 MB.",
        });
      }
      if (!encryptedEnvelope(envelope))
        return json(400, {
          error:
            "Only a Trainkit encrypted backup is accepted. Plain health data is never accepted.",
        });
      const snapshotId = randomUUID();
      await store.put(`${prefix}${snapshotId}.json`, text, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/json",
      });
      // Retain immutable versions so concurrent devices never overwrite one another.
      // Re-list after upload so retention includes versions uploaded by other devices.
      const blobs = await versions(prefix);
      if (blobs.length > 20)
        await store.del(blobs.slice(20).map((b) => b.pathname));
      return json(201, { id: snapshotId });
    } catch (error) {
      if (error instanceof Error && error.message === "size")
        return json(413, {
          error: "Snapshot exceeds the supported transfer size.",
        });
      return json(502, {
        error:
          "Encrypted device transfer is unavailable. Your local data is unchanged; retry later or use a file backup.",
      });
    }
  };
}
export default createSyncHandler({ put, get, list, del });
