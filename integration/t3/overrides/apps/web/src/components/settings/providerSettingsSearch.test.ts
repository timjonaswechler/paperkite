import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { ProviderInstanceId } from "@t3tools/contracts/single-server";
import { describe, expect, it } from "vite-plus/test";
import { validateProviderSettingsSearch } from "./providerSettingsSearch";
import { resolveSettingsScope } from "./settingsScope";
import { retainSettingsScope, validateSettingsRouteSearch } from "./settingsScopeNavigation";

const instanceId = ProviderInstanceId.make("codex-work");
const project = "project:one";

function settingsRouter(entry = "/settings/general") {
  const root = createRootRoute();
  const settings = createRoute({
    getParentRoute: () => root,
    path: "settings",
    validateSearch: validateSettingsRouteSearch,
    search: { middlewares: [retainSettingsScope] },
  });
  const general = createRoute({ getParentRoute: () => settings, path: "general" });
  const providers = createRoute({
    getParentRoute: () => settings,
    path: "providers",
    validateSearch: validateProviderSettingsSearch,
  });
  return createRouter({
    routeTree: root.addChildren([settings.addChildren([general, providers])]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  });
}

describe("provider settings focus and scope navigation", () => {
  it.each([{}, { instanceId: "" }, { instanceId: "  " }, { instanceId: 3 }])(
    "does not invent a provider target for invalid input %j",
    (raw) => expect(validateProviderSettingsSearch(raw)).toEqual({}),
  );

  it.each([
    { entry: "/settings/providers?instanceId=codex-work", expected: { instanceId } },
    {
      entry: "/settings/providers?project=project%3Aone&instanceId=codex-work",
      expected: { project, instanceId },
    },
  ])("loads an ordinary provider focus directly at $entry", async ({ entry, expected }) => {
    const router = settingsRouter(entry);
    await router.load();
    expect(router.state.matches.at(-1)?.search).toEqual(expected);
  });

  it("keeps project scope when a model-setup link supplies only its provider", async () => {
    const router = settingsRouter();
    await router.navigate({ to: "/settings/general", search: { project } });
    await router.navigate({ to: "/settings/providers", search: { instanceId } });
    expect(router.state.matches.at(-1)?.search).toEqual({ project, instanceId });
  });

  it("keeps provider focus on an explicit project link and does not leak it to another category", async () => {
    const router = settingsRouter();
    await router.navigate({ to: "/settings/providers", search: { project, instanceId } });
    expect(router.state.matches.at(-1)?.search).toEqual({ project, instanceId });
    await router.navigate({ to: "/settings/general" });
    expect(router.state.location.search).toEqual({ project });
    expect(router.state.matches.at(-1)?.search).toEqual({ project });
  });

  it("clears project scope without dropping an explicitly requested provider", async () => {
    const router = settingsRouter();
    await router.navigate({ to: "/settings/providers", search: { project, instanceId } });
    await router.navigate({
      to: "/settings/providers",
      search: { project: undefined, unsupportedScope: undefined, instanceId },
    });
    expect(router.state.matches.at(-1)?.search).toEqual({ instanceId });
  });

  it.each(["machine", "checkout", "environmentId"])(
    "keeps a retired %s selection unavailable instead of treating provider focus as local authority",
    async (key) => {
      const router = settingsRouter(`/settings/general?${key}=retired-server`);
      await router.load();
      await router.navigate({ to: "/settings/providers", search: { instanceId } });
      expect(router.state.matches.at(-1)?.search).toEqual({
        unsupportedScope: true,
        instanceId,
      });
      expect(router.state.location.search).not.toHaveProperty(key);
    },
  );

  it("rejects an initially loaded qualified provider link without dropping ordinary provider data", async () => {
    const router = settingsRouter(
      "/settings/providers?environmentId=retired-server&instanceId=codex-work",
    );
    await router.load();
    // The server router returns its canonical rejection URL rather than following it.
    const href = router.state.redirect?.options.href;
    if (typeof href !== "string") throw new Error("Expected the unsupported-scope redirect");
    const rejected = settingsRouter(href);
    await rejected.load();
    const search = rejected.state.matches.at(-1)?.search ?? {};
    expect(search).toEqual({ unsupportedScope: true, instanceId });
    expect(resolveSettingsScope(search, []).kind).toBe("unavailable");
    expect(rejected.state.location.search).not.toHaveProperty("environmentId");
  });

  it("retains provider focus and raw project scope across reload and history", async () => {
    const router = settingsRouter();
    await router.navigate({ to: "/settings/providers", search: { project, instanceId } });
    const href = router.state.location.href;
    await router.navigate({
      to: "/settings/providers",
      search: { instanceId: ProviderInstanceId.make("other-provider") },
    });
    router.history.back();
    await router.load();
    expect(router.state.matches.at(-1)?.search).toEqual({ project, instanceId });
    const reloaded = settingsRouter(href);
    await reloaded.load();
    expect(reloaded.state.matches.at(-1)?.search).toEqual({ project, instanceId });
  });
});
