import { describe, expect, it, vi } from "vite-plus/test";
import { managedPolicyDeniedMessage } from "@t3tools/contracts";

import {
  clearBrowserProfileData,
  importFailureReason,
  importPolicyRefusal,
} from "./IntegrationsSettings";

describe("clearBrowserProfileData", () => {
  it("rejects an unavailable browser before invoking clear", async () => {
    const clear = vi.fn();
    await expect(
      clearBrowserProfileData("profile-a", { available: false, clear }),
    ).rejects.toThrow();
    expect(clear).not.toHaveBeenCalled();
  });
  it("awaits clearing exactly the requested profile", async () => {
    const gate = Promise.withResolvers<void>();
    const clear = vi.fn(() => gate.promise);
    let completed = false;
    const run = clearBrowserProfileData("profile-b", { available: true, clear }).then(() => {
      completed = true;
    });
    expect(clear).toHaveBeenCalledExactlyOnceWith("profile-b");
    expect(completed).toBe(false);
    gate.resolve();
    await run;
    expect(completed).toBe(true);
  });
  it("propagates a failed clear rather than reporting success", async () => {
    const failure = new Error("server failed");
    await expect(
      clearBrowserProfileData("profile-a", {
        available: true,
        clear: vi.fn().mockRejectedValue(failure),
      }),
    ).rejects.toBe(failure);
  });
});

// Mirrors `BrowserImportFailedError.message`, which IPC flattens to a string
// before the renderer sees it.
const failure = (reason: string) => ({
  message: `Importing cookies from safari failed: ${reason}.`,
});

describe("importFailureReason", () => {
  it("recovers the reason token from the flattened message", () => {
    expect(importFailureReason(failure("needsFullDiskAccess"))).toBe("needsFullDiskAccess");
    expect(importFailureReason(failure("browserRunning"))).toBe("browserRunning");
    expect(importFailureReason(failure("readFailed"))).toBe("readFailed");
    expect(importFailureReason(failure("keychainUnavailable"))).toBe("keychainUnavailable");
    expect(importFailureReason(failure("profileNotSaved"))).toBe("profileNotSaved");
    expect(importFailureReason(failure("profileLimitReached"))).toBe("profileLimitReached");
  });
});

describe("importPolicyRefusal", () => {
  it("recovers a managed policy's refusal from the IPC-wrapped message", () => {
    const denied = managedPolicyDeniedMessage("Example Corp", "importing browser cookies");
    expect(
      importPolicyRefusal({
        message: `Error invoking remote method 'desktop:preview-import-cookies': BrowserImportPolicyError: ${denied}`,
      }),
    ).toBe(denied);
    const unreadable =
      "The managed policy at C:\\Program Files\\T3Code\\policy.json could not be read, so importing browser cookies is not allowed.";
    expect(importPolicyRefusal({ message: `Error: ${unreadable}` })).toBe(unreadable);
  });

  it("leaves other failures to their reason token", () => {
    expect(importPolicyRefusal(failure("readFailed"))).toBeUndefined();
  });
});
