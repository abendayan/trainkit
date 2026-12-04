import type { HealthImport } from "../types";

/** Process a user-selected Health export in a dedicated, disposable worker. */
export function importHealthFile(
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<HealthImport> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Import cancelled", "AbortError"));
      return;
    }
    const worker = new Worker(new URL("./import.worker.ts", import.meta.url), {
      type: "module",
    });
    const cleanup = () => {
      signal?.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Import cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = (
      event: MessageEvent<{
        progress?: number;
        result?: HealthImport;
        error?: string;
      }>,
    ) => {
      if (event.data.progress != null) onProgress?.(event.data.progress);
      if (event.data.result) {
        cleanup();
        resolve(event.data.result);
      } else if (event.data.error) {
        cleanup();
        reject(new Error(event.data.error));
      }
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("The import worker could not process this file."));
    };
    worker.postMessage({ file });
  });
}
