import { describe, expect, it } from "vite-plus/test";

import { SecretProviderId } from "@t3tools/contracts/single-server";

import {
  newSimlockDeviceHost,
  planSimlockDeviceHostSave,
  simlockDeviceHostProblem,
  updateSimlockDeviceHosts,
} from "./simlockDeviceHostsSettings.logic";

const host = {
  ...newSimlockDeviceHost("simlock"),
  gatewayUrl: "https://gateway.example.ts.net:4700",
  agentToken: "agent",
};

describe("Simlock device host settings", () => {
  it("names what keeps a draft from saving", () => {
    expect(simlockDeviceHostProblem(host)).toBeNull();
    expect(simlockDeviceHostProblem({ ...host, label: " " })).toBe("Give the host a label.");
    expect(simlockDeviceHostProblem({ ...host, gatewayUrl: "gateway:4700" })).toMatch(/origin/);
    expect(
      simlockDeviceHostProblem({ ...host, gatewayUrl: "https://gateway.example/api" }),
    ).toMatch(/origin/);
    expect(simlockDeviceHostProblem({ ...host, maxLeases: 21 })).toMatch(/ranges/);
    expect(simlockDeviceHostProblem({ ...host, maxLeaseMinutes: 4 })).toMatch(/ranges/);
  });

  it("adds, replaces, and removes one host", () => {
    const other = { ...host, id: "other", label: "Other" };
    const added = updateSimlockDeviceHosts([other], host, false);
    expect(added.map((candidate) => candidate.id)).toEqual(["other", "simlock"]);
    const renamed = updateSimlockDeviceHosts(added, { ...host, label: "Renamed" }, false);
    expect(renamed.map((candidate) => candidate.label)).toEqual(["Other", "Renamed"]);
    expect(updateSimlockDeviceHosts(renamed, host, true)).toEqual([other]);
  });

  it("preserves saved redaction and other hosts, trims replacements and clears explicitly", () => {
    const other = { ...host, id: "other", agentToken: "other-token" };
    const hosts = [other, { ...host, agentToken: "<redacted>" }];
    const draft = { ...host, label: "Pool", agentToken: "" };
    expect(planSimlockDeviceHostSave(hosts, draft, { kind: "saved" })).toEqual({
      hosts: [other, { ...draft, agentToken: "<redacted>" }],
    });
    expect(planSimlockDeviceHostSave(hosts, draft, { kind: "new", value: " new-token " })).toEqual({
      hosts: [other, { ...draft, agentToken: "new-token" }],
    });
    const reference = { provider: SecretProviderId.make("synthetic"), reference: "simlock#token" };
    expect(planSimlockDeviceHostSave(hosts, draft, { kind: "new", value: reference })).toEqual({
      hosts: [other, { ...draft, agentToken: reference }],
    });
    expect(planSimlockDeviceHostSave(hosts, draft, { kind: "cleared" })).toEqual({
      hosts: [other, { ...draft, agentToken: "" }],
    });
    expect(planSimlockDeviceHostSave([], draft, { kind: "saved" })).toEqual({
      hosts: [{ ...draft, agentToken: "" }],
    });
    expect(
      planSimlockDeviceHostSave(
        hosts,
        { ...draft, gatewayUrl: "invalid" },
        { kind: "new", value: "new-token" },
      ),
    ).toEqual({ problem: expect.stringMatching(/origin/) });
  });
});
