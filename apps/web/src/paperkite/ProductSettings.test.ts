import { expect, it } from "vite-plus/test";
import {
  filterAvailableSettingsSearchItems,
  movedSettingsPath,
  searchSettings,
  settingsNavGroups,
  settingsSearchSection,
} from "../components/settings/settingsSearch";

it("keeps the application pages together and resolves search results and old profile links", () => {
  const pages = ["/settings/profile", "/settings/document-templates", "/settings/attachments"];
  for (const enabled of [false, true]) {
    const groups = settingsNavGroups(enabled);
    expect(groups.find((group) => group.heading === "Application")?.paths).toEqual(pages);
    expect(groups.flatMap((group) => group.paths).filter((path) => pages.includes(path))).toEqual(
      pages,
    );
  }
  for (const [query, id, to] of [
    ["Document templates", "document-templates", "/settings/document-templates"],
    ["Employment references", "attachment-library", "/settings/attachments"],
    ["Certificates", "attachment-library", "/settings/attachments"],
    ["Attachment library", "attachment-library", "/settings/attachments"],
  ] as const) {
    const results = searchSettings(query).filter((item) => item.id === id && item.to === to);
    expect(results.map(settingsSearchSection)).toEqual(["Application"]);
    expect(movedSettingsPath("/settings/profile", id)).toBe(to);
    expect(movedSettingsPath(to, id)).toBeNull();
  }
  for (const query of ["Cover letter instructions", "Prompt preview"]) {
    const matches = searchSettings(query).filter((item) => item.id === "cover-letter-instructions");
    expect(matches.map(settingsSearchSection)).toEqual(["Document templates"]);
    expect(matches[0]?.to).toBe("/settings/document-templates");
  }
  expect(searchSettings("Application").map((item) => item.to)).toEqual(
    expect.arrayContaining(pages),
  );
  expect(movedSettingsPath("/settings/profile", "profile-cv")).toBeNull();
});

it("keeps assistant search results and old bookmarks on their owning settings pages", () => {
  for (const [query, id, to] of [
    ["Send shortcut", "send-shortcut", "/settings/threads"],
    ["Open side chats", "side-thread-open-target", "/settings/threads"],
    ["Fallback model", "fallback-model", "/settings/threads"],
    ["Thread title instructions", "thread-title-instructions", "/settings/threads"],
    ["Response streaming", "response-streaming", "/settings/threads"],
    ["Add project starts in", "add-project-starts-in", "/settings/projects"],
    ["MCP", "connections-environment", "/settings/maintenance"],
  ] as const) {
    expect(searchSettings(query).find((item) => item.id === id)?.to).toBe(to);
    expect(movedSettingsPath(to, id)).toBeNull();
  }
  for (const hash of ["", "send-shortcut", "side-threads"]) {
    expect(movedSettingsPath("/settings/chat", hash)).toBe("/settings/threads");
  }
  for (const hash of ["new-projects", "add-project-starts-in"]) {
    expect(movedSettingsPath("/settings/threads", hash)).toBe("/settings/projects");
  }
  for (const enabled of [false, true]) {
    const groups = settingsNavGroups(enabled);
    expect(groups.every((group) => group.paths.length > 0)).toBe(true);
    const paths = groups.flatMap((group) => group.paths);
    expect(paths.filter((path) => path === "/settings/threads")).toHaveLength(1);
    expect(paths).not.toContain("/settings/chat");
    expect(paths).not.toContain("/settings/connections");
    expect(paths.includes("/settings/secrets")).toBe(enabled);
  }
});

it("omits Git routes and composer shortcuts even when every native capability is available", () => {
  const items = filterAvailableSettingsSearchItems({
    hasCloudPublicConfig: true,
    hasEnvironment: true,
    hasProviderSettingsEnvironment: true,
    canManageLocalBackend: true,
    isWslSettingsRowVisible: true,
    managedTunnelActive: true,
    hasPeerLinkHost: true,
    hasFastWorktreeCheckoutEnvironment: true,
    hasTextGeneratorsEnvironment: true,
    hasPrimaryEnvironment: true,
    hasSecretProvidersEnvironment: true,
  });
  const ids = new Set(items.map((item) => item.id));
  for (const id of [
    "agent-feedback",
    "mobile-app",
    "diagnostics",
    "snap-shot-enabled",
    "device-sources",
    "agent-device-access",
    "device-hub",
    "device-platform-support",
    "simlock-hosts",
    "linked-environments-beta",
    "linked-environments",
    "remote-environments",
    "load-balancing",
    "guest-links",
    "network-access",
    "connect-device-approval",
    "git-fetch-interval",
    "ghq-clone-layout",
    "keybinding-pullRequest.copyNumber",
    "keybinding-diff.toggle",
    "worktree-fast-checkout",
    "project-repositories",
    "auto-settle-merged-threads",
    "storage-worktrees",
    "storage-worktrees-location",
    "worktree-branch-naming",
    "keybinding-composer.branch",
    "keybinding-composer.previousWorktree",
    "keybinding-composer.workspace",
  ])
    expect(ids.has(id)).toBe(false);
  expect(items.some((item) => String(item.to) === "/settings/devices")).toBe(false);
  expect(
    settingsNavGroups(true)
      .flatMap((group) => group.paths)
      .some((path) => String(path) === "/settings/devices"),
  ).toBe(false);
  expect(ids.has("agent-browser-access")).toBe(true);
  expect(ids.has("browser-default-viewport")).toBe(true);
  expect(ids.has("voice-microphone")).toBe(true);
  expect(ids.has("keybinding-modelPicker.toggle")).toBe(true);
  const copyThread = items.find((item) => item.id === "keybinding-thread.copyReference");
  expect(copyThread?.title).toBe("Copy thread");
  for (const id of [
    "snooze-options",
    "snooze-limited-threads",
    "auto-resume-limited-threads",
    "auto-settle-inactive-threads",
    "days-before-auto-settle",
  ]) {
    expect(ids.has(id)).toBe(false);
  }
  expect(ids.has("issue-trackers")).toBe(false);
  expect(items.some((item) => item.to === "/settings/source-control")).toBe(false);
  expect(items.find((item) => item.id === "connections-environment")?.to).toBe(
    "/settings/maintenance",
  );
  expect(items.some((item) => item.to === "/settings/access")).toBe(false);
  expect(items.some((item) => String(item.to) === "/settings/worktrees")).toBe(false);
});

it("finds each document setting once and keeps internal prompts out of navigation", () => {
  for (const query of [
    "Adapt a document",
    "Analyze a job posting",
    "Application context in chat",
    "Generate a chat title",
  ]) {
    expect(searchSettings(query), query).toEqual([]);
  }
  for (const [query, id] of [
    ["Draft cover letters", "automatic-cover-letters"],
    ["Prompt preview", "cover-letter-instructions"],
    ["Show prompt", "cover-letter-instructions"],
    ["Document analysis model", "template-analysis-model"],
    ["AI suggestions for template fields", "template-analysis-model"],
    ["Import CV", "template-cv"],
    ["Import cover letter", "template-cover"],
    ["Default template CV", "template-cv"],
    ["ZIP cover letter", "template-cover"],
  ] as const) {
    const matches = searchSettings(query);
    expect(
      matches.map((item) => item.id),
      query,
    ).toEqual([id]);
    expect(matches[0]?.to).toBe("/settings/document-templates");
    if (id === "automatic-cover-letters") expect(matches[0]?.targetId).toBe("template-cover");
    expect(movedSettingsPath("/settings/profile", id)).toBe("/settings/document-templates");
  }
});
