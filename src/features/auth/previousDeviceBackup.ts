import { get } from "idb-keyval";
import { parseBackup } from "../../lib/storage";

/** Read only after an explicit ownership confirmation; never assign legacy data. */
export async function readLegacyDeviceBackup(confirmedOwnership: boolean): Promise<string> {
  if (!confirmedOwnership)
    throw new Error("Confirm that you used Trainkit on this device before downloading its previous data.");
  let value: unknown;
  try {
    value = await get("trainkit-state-v1");
  } catch {
    throw new Error("Previous device data could not be read. Enable browser storage and retry in the original browser on the original device.");
  }
  if (value === undefined)
    throw new Error("No previous Trainkit data was found in this browser. Try the original browser and device, or restore an existing backup file in Your data.");
  try {
    return JSON.stringify(parseBackup(JSON.stringify(value)), null, 2);
  } catch {
    throw new Error("Previous device data could not be validated. Use an existing backup file instead, and keep this browser’s stored data for recovery.");
  }
}
