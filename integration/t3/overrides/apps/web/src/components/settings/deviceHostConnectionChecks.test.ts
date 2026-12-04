import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";
import { type DeviceHostSummary } from "@t3tools/contracts/single-server";
import {
  checkDeviceHostConnections,
  parseDeviceHostDraft,
  deviceHostConnectionKey,
  type DeviceHostCheck,
} from "./deviceHostConnectionChecks";

const host = { kind: "ssh" as const, id: "mac", label: "Mac mini", target: "user@mac" };
const summary: DeviceHostSummary = {
  id: "mac",
  label: "Mac mini",
  kind: "ssh",
  platforms: [{ platform: "ios", available: true }],
  hubInstalled: false,
  agentDeviceInstalled: false,
};

describe("device host connection checks", () => {
  it.each(["connected", "local", "failed", "disconnected"] as const)(
    "reports pending then %s without probing offline",
    async (state) => {
      const results: DeviceHostCheck[] = [];
      const gate = Promise.withResolvers<DeviceHostSummary>();
      const calls: unknown[] = [];
      const run = checkDeviceHostConnections(
        state !== "disconnected",
        host,
        (input) => {
          calls.push(input);
          return gate.promise;
        },
        (result) => results.push(result),
      );
      expect(results[0]).toEqual({ status: "pending" });
      if (state === "disconnected") {
        expect(calls).toEqual([]);
      } else {
        expect(calls).toEqual([host]);
        expect(results).toHaveLength(1);
        if (state === "failed") gate.reject(new Error("SSH key rejected"));
        else gate.resolve(state === "local" ? { ...summary, id: "local", kind: "local" } : summary);
      }
      await run;
      expect(results[1]).toEqual(
        state === "connected"
          ? { status: "connected", platforms: summary.platforms }
          : state === "local"
            ? { status: "local" }
            : {
                status: "failed",
                error: state === "failed" ? "SSH key rejected" : "Environment disconnected",
              },
      );
      expect(JSON.stringify(results)).not.toContain("at ");
    },
  );

  it("does not reuse results after editing a destination or SSH options", () => {
    const key = deviceHostConnectionKey(host);
    for (const changed of [
      { ...host, target: "other" },
      { ...host, port: 2222 },
      { ...host, identityFile: "~/.ssh/other" },
    ]) {
      expect(deviceHostConnectionKey(changed)).not.toBe(key);
    }
    expect(deviceHostConnectionKey({ ...host, id: "another-host-id", label: "Renamed" })).toBe(key);
  });
  it("validates SSH targets and normalizes optional identity files through the host contract", () => {
    for (const target of ["-invalid", "user@bad host", "  "]) {
      expect(parseDeviceHostDraft({ ...host, target })._tag).toBe("None");
    }
    for (const port of [0, 65536, 1.5]) {
      expect(parseDeviceHostDraft({ ...host, port })._tag).toBe("None");
    }
    expect(parseDeviceHostDraft({ ...host, target: " user@mac ", identityFile: "  " })).toEqual(
      Option.some(host),
    );
    expect(parseDeviceHostDraft({ ...host, identityFile: " ~/.ssh/device " })).toEqual(
      Option.some({ ...host, identityFile: "~/.ssh/device" }),
    );
  });
});
