import { describe, expect, it, vi } from "vite-plus/test";
import { makeProviderSettingsSchema, SourceControlProviderKind } from "@t3tools/contracts";
import { UNKNOWN_SOURCE_CONTROL_CLIENT } from "@t3tools/client-runtime/source-control-clients";
import * as Schema from "effect/Schema";

import {
  filterAvailableSettingsSearchItems,
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  movedSettingsPath,
  searchSettings,
  settingsNavGroups,
  SETTINGS_SEARCH_ITEMS,
  sourceControlHostSearchItems,
  sourceControlHostSettingsSearchId,
  type SettingsSearchItem,
} from "./settingsSearch";

const ITEMS: ReadonlyArray<SettingsSearchItem> = [
  {
    id: "word-wrap",
    title: "Word wrap",
    to: "/settings/general",
    searchTerms: ["long lines in code previews"],
  },
  {
    id: "network-access",
    title: "Network access",
    to: "/settings/access",
    searchTerms: ["remote pairing backend"],
  },
  {
    id: "providers",
    title: "Providers",
    to: "/settings/providers",
    searchTerms: ["claude codex agents"],
  },
  {
    id: "provider-updates",
    title: "Update checks",
    to: "/settings/general",
  },
  {
    id: "automatic-updates",
    title: "Automatic updates",
    to: "/settings/general",
  },
];

describe("searchSettings", () => {
  it("omits desktop capture from web navigation and search", () => {
    for (const enabled of [false, true]) {
      expect(settingsNavGroups(enabled).flatMap((group) => group.paths)).not.toContain(
        "/settings/snap-shot",
      );
    }
    expect(SETTINGS_SEARCH_ITEMS.map((item) => item.to)).not.toContain("/settings/snap-shot");
  });

  it("matches titles, sections, and remembered setting details", () => {
    expect(searchSettings("word", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    expect(searchSettings("network", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("authorized", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("claude", ITEMS).map((item) => item.id)).toEqual(["providers"]);
    expect(searchSettings("long lines", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    const spanish = (message: string) => (message === "Word wrap" ? "Ajuste de línea" : message);
    expect(searchSettings("ajuste", ITEMS, spanish).map((item) => item.id)).toEqual(["word-wrap"]);
    const german = (message: string) => (message === "Workspace" ? "Arbeitsbereich" : message);
    for (const [query, translate] of [
      ["Workspace", (message: string) => message],
      ["Arbeitsbereich", german],
    ] as const) {
      expect(
        searchSettings(query, SETTINGS_SEARCH_ITEMS, translate).map((item) => item.id),
      ).toContain("project-overview");
    }
    for (const query of ["fallback", "fallback agent", "fallback model"]) {
      expect(searchSettings(query)[0]).toMatchObject({
        id: "fallback-model",
        to: "/settings/threads",
        scope: "environment-defaults",
      });
    }
  });

  it("shows the Secrets page in nav and search only when the server enables secret providers", () => {
    const availability = {
      hasCloudPublicConfig: false,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    };
    for (const enabled of [false, true]) {
      const navPaths = settingsNavGroups(enabled).flatMap((group) => group.paths);
      const searchPaths = searchSettings(
        "1password",
        filterAvailableSettingsSearchItems({
          ...availability,
          hasSecretProvidersEnvironment: enabled,
        }),
      ).map((item) => item.to);
      expect(navPaths.includes("/settings/secrets")).toBe(enabled);
      expect(searchPaths.includes("/settings/secrets")).toBe(enabled);
    }
  });

  it("finds where subagents and side chats open by any of its names", () => {
    for (const query of ["side panel", "subagent", "side chat", "linked thread", "middle click"]) {
      expect(searchSettings(query).map((item) => item.id)).toContain("side-thread-open-target");
    }
  });

  it("finds the Scheduled tasks page", () => {
    expect(searchSettings("scheduled tasks")[0]).toMatchObject({
      id: "scheduled-tasks",
      to: "/settings/scheduled-tasks",
    });
  });

  it("matches normalized title substrings", () => {
    expect(searchSettings("  WORD   WRAP  ", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    expect(searchSettings("glass").map((item) => item.id)).toEqual(["setting-glass-opacity"]);
    expect(searchSettings("panel animations").map((item) => item.id)).toEqual(["panel-animations"]);
    expect(searchSettings("thè\u{1ab0}mes")[0]?.id).toBe("theme");
    const localeLowerCase = vi.spyOn(String.prototype, "toLocaleLowerCase").mockReturnValue("gıt");
    try {
      expect(searchSettings("GIT")[0]?.id).toBe("git-fetch-interval");
      expect(localeLowerCase).not.toHaveBeenCalled();
    } finally {
      localeLowerCase.mockRestore();
    }
    expect(searchSettings("xyzzy")).toEqual([]);
  });

  it("matches query words across fields and ranks the strongest result first", () => {
    expect(searchSettings("pairing remote", ITEMS).map((item) => item.id)).toEqual([
      "network-access",
    ]);
    expect(
      searchSettings("remote pairing", [
        ...ITEMS,
        {
          id: "matching-title",
          title: "Remote pairing",
          to: "/settings/connections",
        },
      ]).map((item) => item.id),
    ).toEqual(["matching-title", "network-access"]);
  });

  it("hides desktop-only settings from browser search", () => {
    expect(SETTINGS_SEARCH_ITEMS.some((item) => item.id === "quit-confirmation")).toBe(true);
    expect(searchSettings("hold to quit")).toEqual([]);
    expect(searchSettings("wsl")).toEqual([]);
    expect(searchSettings("update track")).toEqual([]);
  });

  it("hides settings whose controls are unavailable", () => {
    const available = filterAvailableSettingsSearchItems({
      hasCloudPublicConfig: false,
      hasEnvironment: false,
      hasProviderSettingsEnvironment: false,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    });

    const gatedIds = new Set<string>([
      "follow-change-request-templates",
      "git-fetch-interval",
      "network-access",
      "publish-agent-activity",
      "provider-health-check-interval",
      "source-control-writer-model",
      "review-guide-model",
      "review-guide-instructions",
      "source-control-writing-style",
      "t3-connect",
      "hold-webhooks-while-offline",
      "tailscale-https",
      "wsl-backend",
      "auto-settle-inactive-threads",
      "auto-settle-merged-threads",
      "days-before-auto-settle",
      "linked-environments",
      "project-grouping",
      "load-balancing",
      "agent-feedback",
    ]);
    expect(available.map((item) => item.id).filter((id) => gatedIds.has(id))).toEqual([]);
  });

  it("keeps excluded linked environments hidden even when the upstream capability is enabled", () => {
    const availability = {
      hasCloudPublicConfig: false,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      localEnvironmentDisabled: true,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    };
    const results = (hasPeerLinkHost: boolean) =>
      searchSettings(
        "linked environments",
        filterAvailableSettingsSearchItems({ ...availability, hasPeerLinkHost }),
      );
    expect(results(false).map((item) => item.id)).not.toContain("linked-environments");
    expect(results(true).map((item) => item.id)).not.toContain("linked-environments");
  });

  it("finds the Welcome page only when its current-server availability flag permits it", () => {
    const availability = {
      hasCloudPublicConfig: true,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    };
    const ids = (canOpenWelcome: boolean) =>
      searchSettings(
        "welcome page",
        filterAvailableSettingsSearchItems({
          ...availability,
          hasPrimaryEnvironment: canOpenWelcome,
        }),
      ).map((item) => item.id);

    expect(ids(false)).not.toContain("welcome-page");
    expect(ids(true)).toContain("welcome-page");
  });

  it("finds keybinding commands by label, command id, and default key", () => {
    expect(searchSettings("toggle sidebar")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("sidebar.toggle")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("mod+b")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("copy thread")[0]).toMatchObject({
      id: "keybinding-thread.copyReference",
      to: "/settings/keybindings",
    });
  });

  it("sends commands without a default binding to the section", () => {
    expect(searchSettings("thread.stop")[0]).toMatchObject({
      id: "keybinding-thread.stop",
      targetId: "keybindings",
    });
    expect(searchSettings("sidebar.toggle")[0]?.targetId).toBeUndefined();
  });

  it("finds rows by the titles shown on their pages", () => {
    for (const [title, id] of [
      ["Delete old browser artifacts", "storage-artifacts"],
      ["Delete old rotated logs", "storage-artifacts"],
      ["Custom search URL", "browser-search-engine"],
      ["Native sessions", "providers"],
      ["CODEX_HOME path", "providers"],
      ["Shadow home path", "providers"],
    ] as const) {
      expect(searchSettings(title)[0]?.id, title).toBe(id);
    }
    for (const title of ["Automatic worktree cleanup", "Delete settled worktrees"]) {
      expect(
        searchSettings(title).map((item) => item.id),
        title,
      ).not.toContain("storage-worktrees");
    }
  });

  it("keeps catalog result ids unique", () => {
    const ids = SETTINGS_SEARCH_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("settings search targets", () => {
  it("requires server scope for the resolved telemetry export destination", () => {
    const result = searchSettings("OpenTelemetry export").find(
      (item) => item.id === "telemetry-export",
    )!;
    const target = getSettingsSearchTargetScope(result.targetId ?? result.id)!;
    expect(isSettingsSearchScopeAvailable(target.scope, "unavailable")).toBe(false);
    expect(isSettingsSearchScopeAvailable(target.scope, "project")).toBe(false);
    expect(isSettingsSearchScopeAvailable(target.scope, "server")).toBe(true);
  });

  it("keeps server-wide settings out of project scopes", () => {
    const updates = getSettingsSearchTargetScope("provider-update-checks")!;
    expect(updates.scope).toBe("environment-defaults");
    expect(isSettingsSearchScopeAvailable(updates.scope, "server")).toBe(true);
    expect(isSettingsSearchScopeAvailable(updates.scope, "unavailable")).toBe(false);
    expect(isSettingsSearchScopeAvailable(updates.scope, "project")).toBe(false);
    const fallback = getSettingsSearchTargetScope("fallback-model")!;
    expect(fallback.scope).toBe("environment-defaults");
    expect(isSettingsSearchScopeAvailable(fallback.scope, "server")).toBe(true);
    expect(isSettingsSearchScopeAvailable(fallback.scope, "unavailable")).toBe(false);
    expect(isSettingsSearchScopeAvailable(fallback.scope, "project")).toBe(false);
    for (const id of ["response-streaming", "speech-project-dictionary"]) {
      expect(getSettingsSearchTargetScope(id)?.scope).toBe("project-defaults");
    }
    for (const scope of ["server", "project"] as const) {
      expect(isSettingsSearchScopeAvailable("project-defaults", scope)).toBe(true);
    }
    expect(isSettingsSearchScopeAvailable("project-defaults", "unavailable")).toBe(false);
    for (const id of ["tool-call-visibility", "boring-sidebar"]) {
      expect(getSettingsSearchTargetScope(id)!.scope).toBeNull();
      expect(isSettingsSearchScopeAvailable(null, "server")).toBe(true);
      expect(isSettingsSearchScopeAvailable(null, "project")).toBe(true);
    }
  });
});

describe("auto-settlement search availability", () => {
  function server({ connected = true, loaded = true } = {}): Parameters<
    typeof getThreadAutoSettlementSearchAvailability
  >[0] {
    return {
      connection: { phase: connected ? "connected" : "offline" },
      serverConfig: loaded ? {} : null,
    };
  }
  const connected = server();
  const offline = server({ connected: false });
  const loading = server({ loaded: false });
  it("keeps actual results discoverable for the connected loaded server", () => {
    const availability = getThreadAutoSettlementSearchAvailability(connected);
    expect(availability).toEqual({ available: true, isTargetAvailable: true });
    const items = filterAvailableSettingsSearchItems({
      hasCloudPublicConfig: false,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: availability.available,
    });
    expect(searchSettings("auto-settle", items).map((item) => item.id)).toEqual([
      "auto-settle-inactive-threads",
      "days-before-auto-settle",
    ]);
    expect(items.some((item) => item.id === "auto-settle-merged-threads")).toBe(false);
  });
  it.each([
    { label: "offline", selected: offline },
    { label: "unloaded", selected: loading },
  ])("does not render the target for the $label server or silently fall back", ({ selected }) => {
    expect(getThreadAutoSettlementSearchAvailability(selected, { kind: "server" })).toEqual({
      available: false,
      isTargetAvailable: false,
    });
  });
  it("permits project inheritance on the current server but not an unavailable target", () => {
    expect(getThreadAutoSettlementSearchAvailability(connected, { kind: "project" })).toEqual({
      available: true,
      isTargetAvailable: true,
    });
    expect(getThreadAutoSettlementSearchAvailability(connected, { kind: "unavailable" })).toEqual({
      available: true,
      isTargetAvailable: false,
    });
  });
});

describe("source control host search items", () => {
  const definition = {
    ...UNKNOWN_SOURCE_CONTROL_CLIENT,
    kind: SourceControlProviderKind.make("example"),
    label: "Example",
    searchKeywords: ["sample"],
    settings: makeProviderSettingsSchema({ apiToken: Schema.String }),
  };

  it("omits host settings even when their schema is supplied", () => {
    const items = sourceControlHostSearchItems([UNKNOWN_SOURCE_CONTROL_CLIENT, definition]);
    expect(items).toEqual([]);
    expect(searchSettings("sample apitoken", items)).toEqual([]);
  });

  it("omits host accounts, tokens and CLI setup", () => {
    const items = sourceControlHostSearchItems([
      {
        ...definition,
        credentials: {
          cliName: "ex",
          cliLabel: "Example CLI",
          loginCommand: "ex login",
          tokenEnvVar: "EX_TOKEN",
          tokenAccess: "access",
          newTokenUrl: (host) => `https://${host}/tokens`,
        },
      },
    ]);
    expect(items).toEqual([]);
    expect(searchSettings("ex switch accounts", items)).toHaveLength(0);
  });

  it("does not find removed built-in hosts", () => {
    expect(searchSettings("codeberg").map((item) => item.id)).not.toContain("source-control");
    expect(searchSettings("src").map((item) => item.id)).not.toContain(
      sourceControlHostSettingsSearchId("tanstack-source"),
    );
    expect(searchSettings("ghes").map((item) => item.id)).not.toContain(
      sourceControlHostSettingsSearchId("github"),
    );
  });
});

describe("movedSettingsPath", () => {
  it("finds both file change settings under appearance", () => {
    const matches = searchSettings("file changes").filter(
      (item) => item.to === "/settings/appearance",
    );
    expect(matches.map((item) => item.id)).toEqual(
      expect.arrayContaining(["diff-layout", "diff-color-scheme"]),
    );
    expect(
      SETTINGS_SEARCH_ITEMS.some((item) =>
        ["hide-whitespace-changes", "default-diff-file-state", "proactive-panels"].includes(
          item.id,
        ),
      ),
    ).toBe(false);
  });

  it("sends old links to the page their row moved to", () => {
    expect(movedSettingsPath("/settings/general", "text-generation-model")).toBe(
      "/settings/threads",
    );
    expect(movedSettingsPath("/settings/connections", "authorized-clients")).toBeNull();
    expect(movedSettingsPath("/settings/source-control", "worktree-branch-naming")).toBeNull();
    for (const hash of ["", "diff-layout", "diff-color-scheme"]) {
      expect(movedSettingsPath("/settings/diffs", hash)).toBe("/settings/appearance");
      expect(movedSettingsPath("/settings/appearance", hash)).toBeNull();
    }
    expect(movedSettingsPath("/settings/connections", "network-access")).toBeNull();
    expect(movedSettingsPath("/settings/storage", "storage-worktrees")).toBe(
      "/settings/maintenance",
    );
    expect(movedSettingsPath("/settings/storage", "")).toBe("/settings/maintenance");
    expect(movedSettingsPath("/settings/integrations", "devices")).toBe("/settings/browser");
    expect(movedSettingsPath("/settings/beta", "")).toBe("/settings/labs");
  });

  it("leaves current pages alone", () => {
    expect(movedSettingsPath("/settings/general", "time-format")).toBeNull();
    expect(movedSettingsPath("/settings/projects", "project-defaults")).toBeNull();
    expect(movedSettingsPath("/settings/connections", "remote-environments")).toBeNull();
    expect(movedSettingsPath("/settings/appearance", "theme")).toBeNull();
  });
});
