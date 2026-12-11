import { useAtomValue } from "@effect/atom-react";
import type { RpcInput } from "@t3tools/client-runtime/single-server/rpc";
import type { ProviderAuthState, ProviderInstallState } from "@t3tools/contracts";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  WS_METHODS,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act, render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { server } from "../../state/server";

vi.mock(import("~/lib/runtime"), async (original) => {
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
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { ProviderSetupSection } from "./ProviderSetupSection";

const instanceId = ProviderInstanceId.make("antigravity_work");
const provider: ServerProvider = {
  instanceId,
  driver: ProviderDriverKind.make("antigravity"),
  installed: true,
  enabled: true,
  version: "test-version",
  status: "error",
  auth: { status: "unauthenticated" },
  checkedAt: "2026-09-02T00:00:00.000Z",
  models: [],
  skills: [],
  slashCommands: [],
  setup: { canAuthenticate: true, canInstall: true },
};

function authState(patch: Partial<ProviderAuthState> = {}): ProviderAuthState {
  return {
    instanceId,
    phase: "waiting",
    flowId: "flow-1",
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
    expiresAt: "2026-09-02T00:05:00.000Z",
    message: null,
    ...patch,
  };
}

const idleInstallation: ProviderInstallState = {
  driver: ProviderDriverKind.make("antigravity"),
  operationId: null,
  phase: "idle",
  downloadedBytes: 0,
  totalBytes: null,
  version: null,
  installedVersion: null,
  canRemove: false,
  message: null,
};

interface SectionOptions {
  readOnly?: boolean;
  enabled?: boolean;
  binaryPath?: string;
}

function BoundSection({ options }: { options: SectionOptions }) {
  const providers = useAtomValue(server.providersValueAtom);
  return (
    <ProviderSetupSection
      environmentLabel="Remote Google device"
      instanceId={instanceId}
      provider={providers.find((entry) => entry.instanceId === instanceId)}
      binaryPath={options.binaryPath}
      enabled={options.enabled ?? true}
      readOnly={options.readOnly ?? false}
      onEnable={() => {}}
    />
  );
}

function section(options: SectionOptions = {}) {
  return <BoundSection options={options} />;
}

async function setup(
  options: {
    auth?: ProviderAuthState;
    installation?: ProviderInstallState | null;
    provider?: ServerProvider;
  } = {},
) {
  await using stack = new AsyncDisposableStack();
  const transport = stack.use(installFakeServer([], { providers: [options.provider ?? provider] }));
  const authSubscribers = new Set<Queue.Queue<ProviderAuthState>>();
  const installSubscribers = new Set<Queue.Queue<ProviderInstallState>>();
  const authInputs: RpcInput<typeof WS_METHODS.providerAuthSubscribe>[] = [];
  const installInputs: RpcInput<typeof WS_METHODS.providerInstallSubscribe>[] = [];
  const completeInputs: RpcInput<typeof WS_METHODS.providerAuthComplete>[] = [];
  const startAuthInputs: RpcInput<typeof WS_METHODS.providerAuthStart>[] = [];
  const installStartInputs: RpcInput<typeof WS_METHODS.providerInstallStart>[] = [];
  const authSubscribed = Promise.withResolvers<void>();
  const installSubscribed = Promise.withResolvers<void>();
  const installationStarted = Promise.withResolvers<void>();
  const finishInstallation = Promise.withResolvers<ProviderInstallState>();
  let currentAuth = options.auth ?? authState();
  let currentInstallation =
    options.installation === undefined ? idleInstallation : options.installation;

  stack.use(
    answerRpc(WS_METHODS.providerAuthSubscribe, (input) => {
      authInputs.push(input);
      return transport
        .subscribe(() => [currentAuth], authSubscribers)
        .pipe(Stream.tap(() => Effect.sync(() => authSubscribed.resolve())));
    }),
  );
  stack.use(
    answerRpc(WS_METHODS.providerInstallSubscribe, (input) => {
      installInputs.push(input);
      return transport.subscribe(() => {
        installSubscribed.resolve();
        return currentInstallation === null ? [] : [currentInstallation];
      }, installSubscribers);
    }),
  );
  stack.use(
    answerRpc(WS_METHODS.providerAuthComplete, (input) =>
      Effect.sync(() => {
        completeInputs.push(input);
        return currentAuth;
      }),
    ),
  );
  stack.use(
    answerRpc(WS_METHODS.providerAuthStart, (input) =>
      Effect.sync(() => {
        startAuthInputs.push(input);
        throw new Error("Unexpected synthetic auth-start request.");
      }),
    ),
  );
  stack.use(
    answerRpc(WS_METHODS.providerInstallStart, (input) =>
      Effect.promise(() => {
        installStartInputs.push(input);
        installationStarted.resolve();
        return finishInstallation.promise;
      }),
    ),
  );
  const ownership = stack.move();
  return {
    authSubscribed: authSubscribed.promise,
    installSubscribed: installSubscribed.promise,
    installationStarted: installationStarted.promise,
    authInputs,
    installInputs,
    completeInputs,
    startAuthInputs,
    installStartInputs,
    assertLive() {
      expect(authSubscribers.size).toBeGreaterThan(0);
      expect(installSubscribers.size).toBeGreaterThan(0);
    },
    finishInstallation: (state: ProviderInstallState) => finishInstallation.resolve(state),
    publishAuth: (state: ProviderAuthState) =>
      act(() => {
        currentAuth = state;
        expect(authSubscribers.size).toBeGreaterThan(0);
        for (const queue of authSubscribers) expect(Queue.offerUnsafe(queue, state)).toBe(true);
      }),
    publishInstallation: (state: ProviderInstallState) =>
      act(() => {
        currentInstallation = state;
        expect(installSubscribers.size).toBeGreaterThan(0);
        for (const queue of installSubscribers) expect(Queue.offerUnsafe(queue, state)).toBe(true);
      }),
    publishProvider: (state: ServerProvider) =>
      act(() => {
        transport.config = { ...transport.config, providers: [state] };
        expect(transport.configSubscribers.size).toBeGreaterThan(0);
        for (const queue of transport.configSubscribers) {
          expect(
            Queue.offerUnsafe(queue, { version: 1, type: "snapshot", config: transport.config }),
          ).toBe(true);
        }
      }),
    async [Symbol.asyncDispose]() {
      finishInstallation.resolve(idleInstallation);
      await ownership.disposeAsync();
      expect(authSubscribers.size).toBe(0);
      expect(installSubscribers.size).toBe(0);
    },
  };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

async function renderSetup(fixture: Fixture, options: SectionOptions = {}) {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(<AppAtomRegistryProvider>{section(options)}</AppAtomRegistryProvider>),
  );
  await fixture.authSubscribed;
  await fixture.installSubscribed;
  fixture.assertLive();
  const { container } = screen;
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find(
      (element) => element.textContent === label || element.getAttribute("aria-label") === label,
    ) ?? null;
  const ownership = stack.move();
  return {
    ...screen,
    button,
    async click(label: string) {
      const target = button(label);
      expect(target, `button ${label}`).not.toBeNull();
      expect(target!.disabled, `${label} disabled`).toBe(false);
      await act(async () => target!.click());
    },
    occurrences: (text: string) => (container.textContent ?? "").split(text).length - 1,
    callbackInput: () =>
      container.querySelector<HTMLInputElement>(`[id="provider-callback-${instanceId}"]`)!,
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

// These are client state-reaction/fencing tests over synthetic transport only,
// not acceptance of real authentication or installation.
describe("Antigravity setup", () => {
  it("can start installation before the first install snapshot arrives", async () => {
    await using fixture = await setup({
      auth: authState({ phase: "idle", flowId: null, authorizationUrl: null }),
      installation: null,
      provider: { ...provider, installed: false },
    });
    await using screen = await renderSetup(fixture);
    await screen.click("Install Antigravity");
    await fixture.installationStarted;
    expect(fixture.installStartInputs).toEqual([{ instanceId }]);
    await expect
      .element(screen.getByRole("status").filter({ hasText: "Starting installation." }))
      .toBeVisible();

    const downloading: ProviderInstallState = {
      ...idleInstallation,
      operationId: "install-1",
      phase: "downloading",
      downloadedBytes: 1_000_000,
      totalBytes: 2_000_000,
    };
    await fixture.publishInstallation(downloading);
    await expect
      .element(screen.getByRole("button", { name: "Cancel installation" }))
      .toBeDisabled();
    await act(() => fixture.finishInstallation(downloading));
    await expect.element(screen.getByRole("button", { name: "Cancel installation" })).toBeEnabled();
    await expect
      .element(screen.getByRole("status").filter({ hasText: "Downloading 1.0 MB of 2.0 MB." }))
      .toBeVisible();
  });

  it("waits for verified auth after submitting a callback to the selected environment", async () => {
    await using fixture = await setup();
    const callbackUrl = "http://127.0.0.1:5555/?state=test-only&code=test-only";
    await using screen = await renderSetup(fixture);
    await userEvent.fill(screen.callbackInput(), callbackUrl);
    await screen.click("Continue");

    await expect.element(screen.callbackInput()).toHaveValue("");
    expect(fixture.completeInputs).toEqual([{ instanceId, flowId: "flow-1", callbackUrl }]);
    expect(screen.occurrences("Signed in.")).toBe(0);
    expect(screen.callbackInput().value).toBe("");

    await fixture.publishAuth(authState({ phase: "verifying", authorizationUrl: null }));
    expect(screen.occurrences("Signed in.")).toBe(0);
    await fixture.publishAuth(authState({ phase: "succeeded", authorizationUrl: null }));
    await fixture.publishProvider({
      ...provider,
      status: "ready",
      auth: { status: "authenticated" },
    });
    await expect.element(screen.getByText("Signed in.", { exact: true })).toBeVisible();
    expect(screen.occurrences("Signed in.")).toBe(1);
  });

  it("does not send a callback left over from a replaced sign-in flow", async () => {
    const interaction = {
      type: "browser" as const,
      id: "same-interaction",
      url: "https://example.com/login",
      requiresConsent: false,
      acceptsCallback: true,
    };
    await using fixture = await setup({ auth: authState({ interaction }) });
    await using screen = await renderSetup(fixture);
    await userEvent.fill(
      screen.callbackInput(),
      "http://127.0.0.1:5555/?state=old-flow&code=test-only",
    );
    await fixture.publishAuth(authState({ flowId: "flow-2", interaction }));
    await expect.element(screen.callbackInput()).toHaveValue("");
    expect(screen.callbackInput().value).toBe("");
    await act(async () => screen.callbackInput().form!.requestSubmit());

    expect(fixture.completeInputs).toEqual([]);
    expect(fixture.authInputs.at(-1)).toEqual({ instanceId });
  });

  it("does not let a shared managed install hide an invalid custom binary path", async () => {
    await using fixture = await setup({
      auth: authState({ phase: "idle", flowId: null, authorizationUrl: null }),
      installation: { ...idleInstallation, installedVersion: "test-version", canRemove: true },
      provider: { ...provider, installed: false },
    });
    await using screen = await renderSetup(fixture, { binaryPath: "/missing/antigravity" });
    expect(screen.button("Sign in")?.disabled).toBe(true);
    expect(fixture.startAuthInputs).toEqual([]);
  });
});
