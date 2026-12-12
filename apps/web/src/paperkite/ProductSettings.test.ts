import { expect, it } from "vite-plus/test";
import {
  filterAvailableSettingsSearchItems,
  settingsNavGroups,
} from "../components/settings/settingsSearch";

it("omits Git routes and composer shortcuts even when every native capability is available", () => {
  const items = filterAvailableSettingsSearchItems({
    hasCloudPublicConfig: true,
    hasEnvironment: true,
    hasProviderSettingsEnvironment: true,
    canManageLocalBackend: true,
    isWslSettingsRowVisible: true,
    hasThreadAutoSettlement: true,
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
  expect(ids.has("auto-settle-inactive-threads")).toBe(true);
  expect(ids.has("issue-trackers")).toBe(false);
  expect(items.some((item) => item.to === "/settings/source-control")).toBe(false);
  expect(items.find((item) => item.id === "connections-environment")?.to).toBe(
    "/settings/connections",
  );
  expect(items.some((item) => item.to === "/settings/access")).toBe(false);
  expect(items.some((item) => String(item.to) === "/settings/worktrees")).toBe(false);
});
