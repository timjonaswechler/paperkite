import { ProviderInstanceId, ServerSettings } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { secretProviderUses } from "./SecretsSettings.logic";

const personal = (reference: string) => ({ provider: "personal", reference });
const work = { provider: "work", reference: "op://Work/token" };

const decodeServerSettings = Schema.decodeSync(ServerSettings);
const settings = decodeServerSettings({
  providerInstances: {
    antigravity_work: {
      driver: "antigravity",
      displayName: "Antigravity Work",
      environment: [
        { name: "API_TOKEN", value: "", secret: personal("op://a/env") },
        { name: "OTHER_TOKEN", value: "", secret: work },
      ],
    },
    codex_plain: {
      driver: "codex",
      environment: [{ name: "CODEX_TOKEN", value: "", secret: personal("op://c/env") }],
    },
  },
  sourceControlHosts: {
    github: { tokens: { "github.com": personal("op://gh"), "ghe.acme.test": work } },
  },
  usageLimitSources: {
    hub: { kind: "cliproxy", url: "https://hub.test", managementKey: personal("op://hub") },
  },
  easDeviceHosts: [
    { kind: "eas", id: "eas", label: "Expo Simulators", accessToken: personal("op://expo") },
  ],
  simlockDeviceHosts: [
    {
      kind: "simlock",
      id: "pool",
      label: "Simlock Pool",
      gatewayUrl: "https://simlock.test",
      agentToken: personal("op://simlock"),
    },
  ],
  cloudSpeechCredentials: { openai: personal("op://voice"), xai: "" },
});

it.each([
  [
    "personal",
    [
      "Antigravity Work · API_TOKEN",
      "Codex · CODEX_TOKEN",

      "https://hub.test · Management Key",
      "Expo Simulators · Access Token",
      "Simlock Pool · Agent Token",
      "Voice · OpenAI",
    ],
  ],
  ["work", ["Antigravity Work · OTHER_TOKEN"]],
  ["unused", []],
])("lists what reads from secret provider %s", (providerId, uses) => {
  expect(secretProviderUses(settings, providerId).map((use) => use.label)).toEqual(uses);
});

it("keeps stored native secret decoding intact while removed hosting credentials stay outside product inventory", () => {
  expect(
    settings.providerInstances[ProviderInstanceId.make("antigravity_work")]?.environment?.[0]
      ?.value,
  ).toEqual(personal("op://a/env"));
  expect(
    settings.providerInstances[ProviderInstanceId.make("antigravity_work")]?.environment?.[0]
      ?.sensitive,
  ).toBe(true);
  expect(secretProviderUses(settings, "personal").map((use) => use.id)).toEqual([
    "provider:antigravity_work:env:API_TOKEN",
    "provider:codex_plain:env:CODEX_TOKEN",
    "usage-limit:hub:managementKey:",
    "eas:eas:accessToken:",
    "simlock:pool:agentToken:",
    "voice:openai",
  ]);
  expect(
    secretProviderUses(settings, "work").some((use) => use.id.startsWith("source-control:")),
  ).toBe(false);
});
it("lists text-generator references and ignores ordinary plaintext credentials", () => {
  const generators = decodeServerSettings({
    textGenerators: {
      referenced: {
        kind: "openaiCompatible",
        label: "Writing",
        baseUrl: "https://generator.test/v1",
        apiKey: personal("op://writing"),
      },
      plain: {
        kind: "openaiCompatible",
        label: "Plain",
        baseUrl: "https://plain.test/v1",
        apiKey: "test-only-plain-value",
      },
    },
  });
  expect(secretProviderUses(generators, "personal")).toEqual([
    { id: "text-generator:referenced:apiKey:", label: "Writing · Api Key" },
  ]);
});
