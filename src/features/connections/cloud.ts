import { get, set, del } from "idb-keyval";
import type { AppState } from "../../types";
import { decryptBackup, encryptBackup } from "./backup";
import { nativeHealthAvailable } from "./bridge";
import { accountStorageKey } from "../../lib/accountScope";
import { captureRequestSession } from "../auth/session";
const PAIRING_KEY = "trainkit-private-sync-pairing-v1";
export const validPairing = (value: string) => /^[a-f0-9]{64}$/.test(value);
export const createSyncPairing = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export async function getSyncPairing(): Promise<string | undefined> {
  const storageKey = accountStorageKey(PAIRING_KEY);
  const value: unknown = await get(storageKey);
  return typeof value === "string" && validPairing(value) ? value : undefined;
}
export async function saveSyncPairing(value: string): Promise<void> {
  const storageKey = accountStorageKey(PAIRING_KEY);
  if (!validPairing(value))
    throw new Error(
      "Pairing code must contain exactly 64 lowercase hexadecimal characters.",
    );
  await set(storageKey, value);
}
export async function clearSyncPairing(): Promise<void> {
  const storageKey = accountStorageKey(PAIRING_KEY);
  await del(storageKey);
}
export interface CloudVersion {
  id: string;
  uploadedAt: string;
  size: number;
}
async function request(
  session: ReturnType<typeof captureRequestSession>,
  pairing: string,
  method: string,
  id?: string,
  body?: string,
): Promise<Response> {
  if (!validPairing(pairing))
    throw new Error(
      "Enter the pairing code from your other device, or create a new one.",
    );
  const native = nativeHealthAvailable();
  session.assertCurrent();
  const authorization = await session.authorization();
  session.assertCurrent();
  const base = native
    ? "https://trainkit-gamma.vercel.app/api/sync"
    : "/api/sync";
  let response: Response;
  try {
    response = await fetch(base + (id ? `?id=${encodeURIComponent(id)}` : ""), {
      method,
      headers: {
        Authorization: authorization,
        "X-Trainkit-Pairing": pairing,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
      cache: "no-store",
      credentials: native ? "omit" : "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error(
      "Private transfer could not reach the server. Check your connection and sign in again, then retry. Your local data is unchanged.",
    );
  }
  session.assertCurrent();
  if (!response.ok) {
    const message =
      response.status === 503
        ? "Encrypted cloud transfer is not configured on this deployment."
        : response.status === 401 || response.status === 403
          ? "Cloud access was rejected. Sign in with your verified email and check the pairing code."
          : response.status === 404
            ? "That encrypted version is no longer available."
            : response.status === 413
              ? "This backup exceeds the 3 MB cloud limit. Use an encrypted file export instead."
              : `Cloud transfer failed (${response.status}). Retry later.`;
    throw new Error(message);
  }
  return response;
}
export async function listCloudVersions(
  pairing: string,
): Promise<CloudVersion[]> {
  const session = captureRequestSession();
  const response = await request(session, pairing, "GET");
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      "The cloud returned an unexpected response. Deployment protection may be blocking access.",
    );
  }
  session.assertCurrent();
  if (
    !data ||
    typeof data !== "object" ||
    !("versions" in data) ||
    !Array.isArray(data.versions)
  )
    throw new Error("Invalid cloud version list.");
  return data.versions
    .filter(
      (v): v is CloudVersion =>
        !!v &&
        typeof v === "object" &&
        typeof v.id === "string" &&
        /^[a-f0-9-]{36}$/i.test(v.id) &&
        typeof v.uploadedAt === "string" &&
        Number.isFinite(Date.parse(v.uploadedAt)) &&
        typeof v.size === "number" &&
        v.size >= 0 &&
        v.size <= 3 * 1024 * 1024,
    )
    .slice(0, 100);
}
export async function uploadCloudVersion(
  pairing: string,
  state: AppState,
  passphrase: string,
): Promise<void> {
  const session = captureRequestSession();
  const text = await encryptBackup(state, passphrase);
  session.assertCurrent();
  if (new TextEncoder().encode(text).length > 3 * 1024 * 1024)
    throw new Error(
      "This backup exceeds the 3 MB cloud limit. Use an encrypted file export instead.",
    );
  await request(session, pairing, "PUT", undefined, text);
}
export async function readCloudVersion(
  pairing: string,
  id: string,
  passphrase: string,
): Promise<AppState> {
  const session = captureRequestSession();
  if (!/^[a-f0-9-]{36}$/i.test(id))
    throw new Error("Invalid encrypted version.");
  const response = await request(session, pairing, "GET", id);
  const size = Number(response.headers.get("Content-Length"));
  if (size > 3 * 1024 * 1024) throw new Error("Cloud backup is too large.");
  const text = await response.text();
  session.assertCurrent();
  if (text.length > 3 * 1024 * 1024)
    throw new Error("Cloud backup is too large.");
  const state = await decryptBackup(text, passphrase);
  session.assertCurrent();
  return state;
}
export async function deleteCloudVersions(pairing: string): Promise<void> {
  const session = captureRequestSession();
  await request(session, pairing, "DELETE");
}
