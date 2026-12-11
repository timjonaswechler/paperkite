import { AuthDiagnosticsReadScope } from "@t3tools/contracts/single-server";
import { expect, it, vi } from "vite-plus/test";

import { installFakeServer } from "../../test/fakeServer";
import { render } from "../../test/render";
import { resolveRemoteOperateAccess } from "../components/settings/ProviderSettingsPanel.logic";
import { AppAtomRegistryProvider } from "../rpc/atomRegistry";
import { useFilesystemReadAccess } from "../state/filesystem";
import { useServerAccessState, useServerScope } from "../state/session";

vi.mock(import("../lib/runtime"), async (original) => {
  const actual = await original();
  const Layer = await import("effect/Layer");
  const { FetchHttpClient } = await import("effect/http");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

function ClientPermissionProbe() {
  const files = useFilesystemReadAccess();
  const diagnostics = useServerScope(AuthDiagnosticsReadScope);
  const access = useServerAccessState();
  const providerSetup = resolveRemoteOperateAccess({
    session: access.data,
    isPending: access.isPending,
    hasError: access.hasError,
  });
  return (
    <output aria-label="Client presentation permissions">
      {JSON.stringify({ files, diagnostics, providerSetup, access: access.data })}
    </output>
  );
}

// Client presentation/permission integration over synthetic transport, not backend
// admission, Origin, Managed Policy, or proof of real authentication.
it("allows files, diagnostics and provider setup under unrestricted policy without a session", async () => {
  await using server = installFakeServer([], { providers: [] });
  await using screen = await render(
    <AppAtomRegistryProvider>
      <ClientPermissionProbe />
    </AppAtomRegistryProvider>,
  );
  await expect
    .element(screen.getByRole("status", { name: "Client presentation permissions" }))
    .toHaveTextContent(
      JSON.stringify({
        files: { canReadFiles: true, isPending: false, error: null },
        diagnostics: true,
        providerSetup: "granted",
        access: { mode: "unsafe-no-auth", connected: true },
      }),
    );
  expect(server.httpRequests.filter((path) => /^\/(?:api\/auth|oauth)(?:\/|$)/.test(path))).toEqual(
    [],
  );
});
