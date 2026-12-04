import { parseHealthFile } from "./health-core";
self.onmessage = async (event: MessageEvent<{ file: File }>) => {
  try {
    const result = await parseHealthFile(event.data.file, (progress) =>
      self.postMessage({ progress }),
    );
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Import failed.",
    });
  }
};
