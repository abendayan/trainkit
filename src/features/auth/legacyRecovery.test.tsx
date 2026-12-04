import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { get, set, del } from "idb-keyval";
import { initialState, parseBackup } from "../../lib/storage";
import { configureAccountScope } from "../../lib/accountScope";
import LegacyRecovery from "./LegacyRecovery";
import { readLegacyDeviceBackup } from "./previousDeviceBackup";

vi.mock("idb-keyval", () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  configureAccountScope("signed-in-account");
});

describe("explicit legacy device recovery", () => {
  it("shows no device data and reads no storage when rendered or unconfirmed", async () => {
    const markup = renderToStaticMarkup(<LegacyRecovery />);
    expect(markup).toContain("I used Trainkit on this device before accounts");
    expect(markup).toContain("Download previous device backup");
    expect(markup).toMatch(/<button[^>]*disabled/);
    expect(get).not.toHaveBeenCalled();
    await expect(readLegacyDeviceBackup(false)).rejects.toThrow(/Confirm/);
    expect(get).not.toHaveBeenCalled();
  });

  it("exports only validated legacy state after explicit confirmation without any mutation", async () => {
    const legacy = initialState();
    legacy.profile.name = "Previous device owner";
    const before = structuredClone(legacy);
    vi.mocked(get).mockResolvedValue(legacy);
    const backup = await readLegacyDeviceBackup(true);
    expect(parseBackup(backup)).toEqual(before);
    expect(get).toHaveBeenCalledExactlyOnceWith("trainkit-state-v1");
    expect(legacy).toEqual(before);
    expect(set).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("gives actionable errors for absent, invalid or inaccessible legacy data", async () => {
    vi.mocked(get).mockResolvedValueOnce(undefined);
    await expect(readLegacyDeviceBackup(true)).rejects.toThrow(/original browser and device/);
    vi.mocked(get).mockResolvedValueOnce({ profile: { name: "Broken" } });
    await expect(readLegacyDeviceBackup(true)).rejects.toThrow(/keep this browser’s stored data/);
    vi.mocked(get).mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(readLegacyDeviceBackup(true)).rejects.toThrow(/Enable browser storage/);
    expect(set).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });
});
