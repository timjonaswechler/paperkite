import { useLayoutEffect } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { PreparedConnection } from "@t3tools/client-runtime/single-server/connection";
import { getEnvironmentSpeechModels } from "@t3tools/client-runtime/single-server/voice-input";
import {
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentSpeechModel,
  type ProjectId,
  type SpeechCustomWords,
  type SpeechPostProcessingOptions,
  type SpeechTranscriptionOptions,
} from "@t3tools/contracts/single-server";

import { act, stubGlobal } from "../../test/render";
import { renderWithNetwork } from "../../test/w02NetworkRender";
import "~/index.css";
import { AppRouteModal } from "../components/AppRouteModal";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { VoiceInputSetup } from "../components/chat/VoiceInputSetup";
import type { createBrowserVoiceInputPlatform } from "./browserVoiceInput";
import { useServerSpeechInput, useVoiceTranscriptionDestination } from "./useServerSpeechInput";
import {
  chooseAudioDestination,
  chooseTranscriptCleanup,
  bindAudioGrant,
  pendingCloudAudioChoice,
} from "./voiceConsent";
import { writeBrowserClientSettings } from "../clientPersistenceStorage";

const mocks = vi.hoisted(() => ({
  voice: undefined as unknown as ReturnType<typeof useServerSpeechInput>,
  settings: {} as Record<string, unknown>,
  connected: true,
  voiceCapable: true,
  cloudVoiceCapable: false,
  prepared: null as PreparedConnection | null,
  destination: undefined as unknown as ReturnType<typeof useVoiceTranscriptionDestination>,
  statusRequests: [] as string[],
  statusUnavailable: false,
  statusTier: "accelerated" as "cpu" | "accelerated",
  modelState: "ready" as "ready" | "missing-model",
  statusModelId: "test-model",
  models: [] as EnvironmentSpeechModel[],
  catalogOffline: false,
  download: vi.fn<(modelId: string) => Promise<boolean | void>>(),
  selected: [] as string[],
  selectionFails: false,
  platforms: [] as string[],
  microphoneRequests: [] as string[],
  transcribeCalls: [] as string[],
  cleanupCalls: [] as string[],
  cleanupDraft: vi.fn(),
  cleanupOptions: [] as SpeechPostProcessingOptions[],
  recordingOptions: [] as SpeechTranscriptionOptions[],
  projectWords: {} as Record<string, SpeechCustomWords>,
  transcripts: [] as Array<string | Error>,
  committed: vi.fn(),
  draft: "",
  appleSpeech: false,
  storedDraft: "",
}));

vi.mock("../components/sidebar/mainAppLocation", () => ({
  useCloseAppModal: () => () => Promise.resolve(),
}));
vi.mock("../state/session", () => ({
  useServerScope: () => mocks.connected,
  usePreparedConnection: () =>
    mocks.connected && mocks.prepared ? Option.some(mocks.prepared) : Option.none(),
}));
vi.mock("../state/environments", () => ({
  useServer: () => ({
    label: "Test server",
    serverConfig: {
      environment: {
        capabilities: {
          voiceTranscription: mocks.voiceCapable,
          cloudVoiceTranscription: mocks.cloudVoiceCapable,
        },
      },
    },
  }),
}));
vi.mock("../hooks/useSettings", () => ({
  updateClientSettings: vi.fn(),
  getClientSettings: () => ({ ...DEFAULT_CLIENT_SETTINGS, ...mocks.settings }),
  isClientSettingsHydrated: () => true,
  useClientSettingsHydrated: () => true,
  useClientSettings: (selector?: (settings: Record<string, unknown>) => unknown) => {
    const settings = { ...DEFAULT_CLIENT_SETTINGS, ...mocks.settings };
    return selector ? selector(settings) : settings;
  },
  usePrimarySettings: (selector: (settings: Record<string, unknown>) => unknown) =>
    selector({
      ...DEFAULT_SERVER_SETTINGS,
      projectSettingsOverrides: Object.fromEntries(
        Object.entries(mocks.projectWords).map(([projectId, words]) => [
          projectId,
          { speechProjectCustomWords: words },
        ]),
      ),
    }),
}));
vi.mock("./runEnvironmentSpeech", () => ({ runEnvironmentSpeech: Effect.runPromise }));
vi.mock("../components/ui/toast", () => ({ toastManager: { add: vi.fn() } }));
vi.mock("@t3tools/client-runtime/single-server/voice-input", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@t3tools/client-runtime/single-server/voice-input")>()),
  getEnvironmentSpeechStatus: (prepared: PreparedConnection) =>
    Effect.sync(() => {
      mocks.statusRequests.push(prepared.label);
      if (mocks.statusUnavailable) throw new Error("Temporarily offline");
      return {
        supported: true,
        state: mocks.modelState,
        modelId: mocks.statusModelId,
        model: "Test",
        size: 1,
        supportsStreaming: false,
        supportsTranslation: false,
        acceleration: "auto",
        benchmarkTier: mocks.statusTier,
        modelUnloadTimeout: "min_15",
        gpuDevices: [],
      };
    }),
  downloadEnvironmentSpeechModel: (_prepared: PreparedConnection, modelId: string) =>
    Effect.promise(async () => {
      const cancelled = await mocks.download(modelId);
      return { models: mocks.models, cancelled: cancelled ?? false };
    }),
  selectEnvironmentSpeechModel: (_prepared: PreparedConnection, modelId: string) =>
    Effect.sync(() => {
      mocks.selected.push(modelId);
      if (mocks.selectionFails) throw new Error("selection failed");
      mocks.statusModelId = modelId;
      return { models: mocks.models };
    }),
  getEnvironmentSpeechModels: vi.fn((_prepared: PreparedConnection, includeBenchmarks = false) =>
    Effect.sync(() => {
      if (mocks.catalogOffline) throw new Error("Catalog offline");
      return {
        models: mocks.models.map(({ benchmark, ...model }) =>
          includeBenchmarks ? { ...model, ...(benchmark ? { benchmark } : {}) } : model,
        ),
      };
    }),
  ),
  postProcessEnvironmentTranscript: (
    prepared: PreparedConnection,
    transcript: string,
    draft: unknown,
    options: SpeechPostProcessingOptions,
  ) =>
    Effect.sync(() => {
      mocks.cleanupCalls.push(prepared.label);
      mocks.cleanupDraft(draft);
      mocks.cleanupOptions.push(options);
      return { text: `Cleaned ${transcript}` };
    }),
}));
vi.mock("./appleSpeech", () => ({
  useAppleSpeechLocales: () => (mocks.appleSpeech ? ["en-US"] : []),
}));
vi.mock("./browserVoiceInput", () => ({
  createAppleSpeechVoiceInputPlatform: (
    input: Omit<Parameters<typeof createBrowserVoiceInputPlatform>[0], "prepared">,
  ) => mockPlatform("apple-speech", input),
  createBrowserVoiceInputPlatform: (input: Parameters<typeof createBrowserVoiceInputPlatform>[0]) =>
    mockPlatform(input.prepared.label, input),
}));

function mockPlatform(
  serverLabel: string,
  input: Omit<Parameters<typeof createBrowserVoiceInputPlatform>[0], "prepared">,
) {
  mocks.platforms.push(serverLabel);
  return {
    recorder: {
      uri: `blob:${serverLabel}`,
      prepareToRecordAsync: async () => {
        mocks.microphoneRequests.push(serverLabel);
      },
      record() {},
      stop: async () => {},
    },
    transcriber: {
      prepare: async () => {
        mocks.recordingOptions.push(input.getTranscriptionOptions());
        return {
          locale: "en",
          transcribe: async () => {
            mocks.transcribeCalls.push(
              input.cloudProvider
                ? `${[input.cloudProvider, input.cloudModel].filter(Boolean).join(":")} via ${serverLabel}`
                : serverLabel,
            );
            const next = mocks.transcripts.shift() ?? "dictated";
            if (next instanceof Error) throw next;
            return next;
          },
        };
      },
    },
    cancelRecording() {},
    deleteRecording() {},
  };
}

function setup(options: { readonly destination?: "server" | null } = {}) {
  mocks.settings = {};
  setDestination(options.destination ?? null);
  if (!options.destination)
    localStorage.removeItem("paperkite:single-server-v2:voice-audio-grant:v1");
  chooseTranscriptCleanup(false);
  mocks.connected = true;
  mocks.voiceCapable = true;
  mocks.cloudVoiceCapable = false;
  mocks.prepared = {
    httpUrl: window.location.origin,
    socketUrl: `${window.location.origin.replace(/^http/, "ws")}/ws`,
    label: "Test server",
  };
  mocks.statusRequests = [];
  mocks.statusUnavailable = false;
  mocks.modelState = "ready";
  mocks.statusTier = "accelerated";
  mocks.statusModelId = "test-model";
  mocks.models = [];
  mocks.catalogOffline = false;
  mocks.download.mockReset();
  mocks.selected = [];
  mocks.selectionFails = false;
  mocks.platforms = [];
  mocks.microphoneRequests = [];
  mocks.transcribeCalls = [];
  mocks.cleanupCalls = [];
  mocks.cleanupDraft.mockClear();
  mocks.cleanupOptions = [];
  mocks.recordingOptions = [];
  mocks.projectWords = {};
  mocks.transcripts = [];
  mocks.committed.mockClear();
  mocks.draft = "";
  mocks.appleSpeech = false;
  mocks.storedDraft = "";
}

function setDestination(destination: "server" | "cloud" | null) {
  chooseAudioDestination(
    destination === "server"
      ? { kind: "server" }
      : destination === "cloud"
        ? { kind: "cloud", provider: "xai" }
        : null,
  );
}

function Probe(props: {
  readonly projectId?: string;
  readonly projectName?: string;
  readonly cleanup?: boolean;
  readonly showWizard?: boolean;
  readonly ownerKey?: string;
  readonly persistent?: boolean;
}) {
  const value = useServerSpeechInput({
    projectId: props.projectId as ProjectId | undefined,
    projectName: props.projectName,
    cleanup: props.cleanup,
    ownerKey: props.ownerKey ?? "draft",
    persistentDraft: props.persistent
      ? {
          readStoredText: () => mocks.storedDraft,
          commitStoredText: (text) => {
            mocks.storedDraft = text;
          },
          open: () => {},
        }
      : undefined,
    readDraft: () => ({
      text: mocks.draft,
      selection: { start: mocks.draft.length, end: mocks.draft.length },
    }),
    commitDraft: mocks.committed,
  });
  const destination = useVoiceTranscriptionDestination();
  useLayoutEffect(() => {
    mocks.voice = value;
    mocks.destination = destination;
  });
  return props.showWizard ? (
    <VoiceInputSetup
      {...value.setup}
      status={value.status}
      onOpenChange={value.setup.setOpen}
      onRetryCatalog={value.setup.retryCatalog}
      onDownload={value.setup.download}
      onCancelDownload={value.setup.cancelDownload}
      onStartRecording={value.setup.startRecording}
    />
  ) : null;
}

async function render(...args: Parameters<typeof renderWithNetwork>) {
  await using resources = new AsyncDisposableStack();
  const sockets: string[] = [];
  resources.use(
    stubGlobal(
      "WebSocket",
      class extends EventTarget {
        constructor(url: string) {
          super();
          sockets.push(url);
          throw new Error("Speech hook fixture forbids real sockets");
        }
      },
    ),
  );
  const microphone = resources.use(
    vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockRejectedValue(new Error("Speech hook fixture forbids real microphone capture")),
  );
  resources.defer(() => {
    expect(sockets).toEqual([]);
    expect(microphone).not.toHaveBeenCalled();
  });
  const screen = resources.use(await renderWithNetwork(...args));
  const owned = resources.move();
  return Object.assign({}, screen, { [Symbol.asyncDispose]: () => owned.disposeAsync() });
}

function expectNoAudioSent() {
  expect(mocks.platforms).toEqual([]);
  expect(mocks.microphoneRequests).toEqual([]);
  expect(mocks.transcribeCalls).toEqual([]);
  expect(mocks.statusRequests).toEqual([]);
}

it.each([
  ["nothing is configured", {}],
  // A transcription host picked by an earlier PoC build is not consent.
  ["a legacy transcription host is configured", { voiceTranscriptionEnvironmentId: "Test server" }],
])("opens destination setup without sending audio when %s", async (_, legacy) => {
  setup();
  mocks.settings = { ...legacy, speechSilenceFiltering: true };
  await using screen = await render(<Probe />);
  // The composer mic and the dictation shortcut both gate on this.
  expect(mocks.voice.available).toBe(true);
  await act(() => mocks.voice.start());
  expect(screen.router?.state.location).toMatchObject({
    pathname: "/settings/voice",
    hash: "voice-transcription-destination",
  });
  expectNoAudioSent();
  expect(mocks.committed).not.toHaveBeenCalled();
  expect(mocks.voice.state.phase).toBe("idle");
  expect(mocks.destination.prepared?.httpUrl ?? null).toBeNull();
  expect(localStorage.getItem("paperkite:single-server-v2:voice-audio-grant:v1")).toBeNull();
});

it.each([true, false])(
  "sends audio with silence filtering %s only to the chosen server",
  async (speechSilenceFiltering) => {
    setup({ destination: "server" });
    mocks.settings = { speechSilenceFiltering };
    await using _screen = await render(<Probe />);
    expect(mocks.destination.prepared?.httpUrl ?? null).toBe(window.location.origin);
    await act(() => mocks.voice.start());
    expect(mocks.voice.state.phase).toBe("recording");
    await act(() => mocks.voice.stop());
    expect(
      new Set([...mocks.platforms, ...mocks.microphoneRequests, ...mocks.transcribeCalls]),
    ).toEqual(new Set(["Test server"]));
    expect(mocks.statusRequests.every((id) => id === "Test server")).toBe(true);
    expect(mocks.recordingOptions[0]?.speechSilenceFiltering).toBe(speechSilenceFiltering);
    // Cleanup is a separate opt-in and stays off by default.
    expect(mocks.cleanupCalls).toEqual([]);
    expect(mocks.committed).toHaveBeenCalledExactlyOnceWith("dictated", expect.anything());
  },
);

it.each([
  ["is disconnected", () => (mocks.connected = false)],
  [
    "does not support cloud transcription",
    () => {
      setDestination("cloud");
      mocks.cloudVoiceCapable = false;
    },
  ],
  ["does not support transcription", () => (mocks.voiceCapable = false)],
])(
  "does not fall back to another transcription destination when the server %s",
  async (_, breakDestination) => {
    setup({ destination: "server" });
    breakDestination();
    await using _screen = await render(<Probe />);
    await act(() => mocks.voice.start());
    expectNoAudioSent();
    expect(mocks.voice.available).toBe(false);
  },
);

it.each([
  ["revoked", null],
  ["changed to cloud", "cloud"],
  ["renewed for the same server", "server"],
] as const)("abandons an in-progress recording when consent is %s", async (_, next) => {
  setup({ destination: "server" });
  await using screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.state.phase).toBe("recording");
  if (next === "cloud") mocks.cloudVoiceCapable = true;
  setDestination(next);
  await screen.rerender(<Probe />);
  if (next === null) expect(mocks.voice.available).toBe(false);
  expect(mocks.voice.state.phase).toBe("idle");
  await act(() => mocks.voice.stop());
  expect(mocks.transcribeCalls).toEqual([]);
  expect(mocks.committed).not.toHaveBeenCalled();
});

it.each([true, false])(
  "transcribes on this Mac with Apple Speech, never the server, when available is %s",
  async (available) => {
    setup();
    mocks.appleSpeech = available;
    chooseAudioDestination({ kind: "device" });
    await using _screen = await render(<Probe />);
    expect(mocks.destination.prepared?.httpUrl ?? null).toBeNull();
    expect(mocks.voice.available).toBe(available);
    await act(() => mocks.voice.start());
    if (!available) {
      expectNoAudioSent();
      return;
    }
    await act(() => mocks.voice.stop());
    expect(new Set([...mocks.platforms, ...mocks.transcribeCalls])).toEqual(
      new Set(["apple-speech"]),
    );
    expect(mocks.statusRequests).toEqual([]);
    expect(mocks.committed).toHaveBeenCalledExactlyOnceWith("dictated", expect.anything());
  },
);

it("retries a failed transcription on the same chosen server", async () => {
  setup({ destination: "server" });
  mocks.transcripts = [new Error("inference failed"), "second try"];
  await using _screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.voice.state).toMatchObject({ phase: "error", errorAction: "retry" });
  await act(() => mocks.voice.start());
  if (mocks.voice.state.phase === "recording") await act(() => mocks.voice.stop());
  expect(mocks.transcribeCalls).toEqual(["Test server", "Test server"]);
  expect(mocks.committed).toHaveBeenCalledExactlyOnceWith("second try", expect.anything());
});

it.each([
  ["a stored thread draft keeps recording into it", true, false],
  ["an editor-only draft is abandoned", false, false],
  ["Apple Speech keeps recording into a stored thread draft", true, true],
])("when the editor switches owner mid-recording, %s", async (_name, persistent, onDevice) => {
  setup({ destination: "server" });
  if (onDevice) {
    mocks.appleSpeech = true;
    chooseAudioDestination({ kind: "device" });
  }
  mocks.storedDraft = "Earlier text";
  const view = (ownerKey: string) => (
    <>
      <Probe ownerKey={ownerKey} persistent={persistent} />
      <GlobalVoiceInputIndicator />
    </>
  );
  await using screen = await render(view("thread-a"));
  await act(() => mocks.voice.start());
  expect(mocks.voice.state.phase).toBe("recording");
  // The indicator stays away while the recording's own editor is on screen.
  expect(page.getByRole("button", { name: "Finish voice input" }).query()).toBeNull();

  await screen.rerender(view("thread-b"));
  // One microphone: thread-b cannot start its own recording while thread-a's runs.
  expect(mocks.voice.available).toBe(!persistent);
  if (!persistent) {
    await expect
      .element(page.getByRole("button", { name: "Finish voice input" }))
      .not.toBeInTheDocument();
    expect(mocks.transcribeCalls).toEqual([]);
    expect(mocks.storedDraft).toBe("Earlier text");
    return;
  }
  await page.getByRole("button", { name: "Finish voice input" }).click();

  await vi.waitFor(() => expect(mocks.storedDraft).toBe("Earlier text dictated"));
  expect(mocks.transcribeCalls).toEqual([onDevice ? "apple-speech" : "Test server"]);
  expect(mocks.committed).not.toHaveBeenCalled();
});

it("finishes an off-screen recording with the keyboard while Settings is open", async () => {
  setup({ destination: "server" });
  mocks.storedDraft = "Earlier text";
  await using screen = await render(
    <>
      <Probe ownerKey="thread-a" persistent />
      <GlobalVoiceInputIndicator />
    </>,
  );
  await act(() => mocks.voice.start());
  await screen.rerender(
    <>
      <AppRouteModal label="Settings">
        <button type="button">Settings control</button>
      </AppRouteModal>
      <GlobalVoiceInputIndicator hidden />
    </>,
  );
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(page.getByRole("button", { name: "Finish voice input" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(mocks.storedDraft).toBe("Earlier text dictated"));
});

it("reopens setup after reconnecting during a download and ignores its stale completion", async () => {
  setup({ destination: "server" });
  mocks.modelState = "missing-model";
  mocks.settings = { speechLanguage: "en" };
  mocks.models = [catalogModel(mocks.statusModelId, ["en"], true)];
  let finishDownload!: () => void;
  mocks.download.mockReturnValue(
    new Promise<void>((resolve) => {
      finishDownload = resolve;
    }),
  );
  await using screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  let done: Promise<void> | undefined;
  await act(() => {
    done = mocks.voice.setup.download();
  });
  expect(mocks.voice.setup.downloading).toBe(true);
  mocks.connected = false;
  await screen.rerender(<Probe />);
  expect(mocks.voice.setup.open).toBe(false);
  mocks.connected = true;
  await screen.rerender(<Probe />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.setup).toMatchObject({ open: true, downloading: false, step: 0 });
  finishDownload();
  await act(async () => {
    await done;
  });
  expect(mocks.voice.setup.error).toBeNull();
});

function catalogModel(
  id: string,
  languages: readonly string[],
  recommended: boolean,
  errorPercent = 4,
): EnvironmentSpeechModel {
  return {
    id,
    name: id,
    description: "",
    size: 1,
    languages,
    accuracy: 0,
    speed: 0,
    recommended,
    benchmark: {
      accuracy: Object.fromEntries(
        languages.map((language) => [language, { grade: "A", errorPercent }]),
      ),
      secondsPer30s: { accelerated: 2, cpu: 3 },
    },
    supportsStreaming: false,
    supportsLanguageDetection: languages.length > 1,
    supportsTranslation: false,
    active: false,
    state: "downloadable",
  };
}

it.each([
  ["the browser prefers German", ["de-DE"], undefined, "auto", "accelerated"],
  ["the remote environment uses CPU", ["de-DE"], undefined, "auto", "cpu"],
  ["the desktop exposes no locale methods", ["de-DE"], {}, "auto", "accelerated"],
  [
    "an older preload exposes only the OS locale",
    ["en-US"],
    { getSystemLocale: () => "de-DE" },
    "auto",
    "accelerated",
  ],
  [
    "the desktop OS prefers German",
    ["en-US"],
    { getPreferredSystemLanguages: () => ["de-DE"] },
    "auto",
    "accelerated",
  ],
  ["German is the chosen Voice language", ["en-US"], undefined, "de", "accelerated"],
])(
  "offers and downloads a German-capable model when %s",
  async (_, languages, bridge, speechLanguage, tier) => {
    setup({ destination: "server" });
    mocks.settings = { speechLanguage };
    mocks.statusTier = tier as "cpu" | "accelerated";
    using _languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
    using _bridge = stubGlobal("desktopBridge", bridge);
    const englishDefault = "handy-computer/parakeet-unified-en-0.6b-gguf";
    const german = "handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf";
    mocks.modelState = "missing-model";
    mocks.statusModelId = englishDefault;
    mocks.models = [
      { ...catalogModel(englishDefault, ["en"], true), active: true },
      catalogModel("handy-computer/canary-180m-flash-gguf", ["en", "de", "es", "fr"], true),
      {
        ...catalogModel(german, ["en", "de", "fr"], false, 2),
        benchmark: {
          accuracy: { de: { grade: "A", errorPercent: 2 } },
          secondsPer30s: { cpu: 20, accelerated: 2 },
        },
      },
    ];
    mocks.download.mockResolvedValue(undefined);
    await using _screen = await render(<Probe />);
    await act(() => mocks.voice.start());
    expect(mocks.voice.setup.open).toBe(true);
    await act(() => mocks.voice.setup.download());
    const expected = tier === "cpu" ? "handy-computer/canary-180m-flash-gguf" : german;
    expect(mocks.download).toHaveBeenCalledExactlyOnceWith(expected);
    expect(mocks.voice.setup.model?.id).toBe(expected);
    expect(mocks.voice.setup.model?.recommended).toBe(true);
  },
);

it.each(["cancel", "failed restart"] as const)(
  "closes pending catalog setup on %s",
  async (action) => {
    setup({ destination: "server" });
    mocks.modelState = "missing-model";
    mocks.settings = { speechLanguage: "en" };
    mocks.models = [catalogModel("current", ["en"], true)];
    const response = Deferred.makeUnsafe<{ models: EnvironmentSpeechModel[] }>();
    vi.mocked(getEnvironmentSpeechModels).mockReturnValueOnce(Deferred.await(response));
    await using _screen = await render(<Probe showWizard />);
    let firstStart!: Promise<void>;
    await act(() => {
      firstStart = mocks.voice.start();
    });
    await expect.element(page.getByText("Loading transcription models…")).toBeVisible();
    if (action === "cancel") {
      await act(() => mocks.voice.cancel());
    } else {
      mocks.statusUnavailable = true;
      await act(() => mocks.voice.start());
      mocks.statusUnavailable = false;
    }
    expect(mocks.voice.setup.open).toBe(false);

    await act(() => mocks.voice.start());
    Deferred.doneUnsafe(
      response,
      Effect.succeed({ models: [catalogModel("stale", ["en"], true)] }),
    );
    await act(() => firstStart);
    await expect.element(page.getByRole("heading", { name: "current" })).toBeVisible();
    expect(mocks.microphoneRequests).toEqual([]);
  },
);

it.each([true, false])(
  "never downloads the English default when no German recommendation is available (catalog offline: %s)",
  async (offline) => {
    setup({ destination: "server" });
    mocks.settings = { speechLanguage: "de" };
    mocks.modelState = "missing-model";
    mocks.statusModelId = "english";
    mocks.models = [catalogModel("english", ["en"], true)];
    mocks.catalogOffline = offline;
    await using _screen = await render(<Probe showWizard />);
    await act(() => mocks.voice.start());
    const wizard = page.getByRole("dialog", { name: "Set up voice input" });
    const retry = wizard.getByRole("button", { name: "Retry loading models" });
    const download = wizard.getByRole("button", { name: "Download model" });
    await expect.element(wizard.getByRole("alert")).toBeVisible();
    await expect.element(download).not.toBeInTheDocument();
    if (offline) {
      mocks.catalogOffline = false;
      mocks.models.push(catalogModel("german", ["de"], true));
      // Another client can finish setup while the catalog is offline.
      mocks.modelState = "ready";
      mocks.statusTier = "accelerated";
      await userEvent.click(retry);
      await expect.element(wizard.getByRole("heading", { name: "german" })).toBeVisible();
      await expect.element(download).toBeEnabled();
    }
    await expect.element(retry).not.toBeInTheDocument();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.microphoneRequests).toEqual([]);
  },
);

it.each([
  [
    "selects the offered model once its download installed it",
    "installed",
    ["german"],
    null,
    false,
    "english",
  ],
  [
    "selects the downloaded model after another client changed the selection",
    "installed",
    ["german"],
    null,
    false,
    "german",
  ],
  [
    "does not advance a cancelled download when another model is ready",
    "downloadable",
    [],
    "The model is not ready. Try downloading it again.",
    true,
    "english",
  ],
  [
    "keeps setup open when an external cancellation leaves the weights installed",
    "installed",
    [],
    "The model is not ready. Try downloading it again.",
    true,
    "english",
  ],
  [
    "reports a failed selection apart from the download",
    "installed",
    ["german"],
    "The model downloaded, but this environment could not select it. Try again.",
    false,
    "english",
  ],
] as const)("%s", async (_, landedState, selected, error, cancelled, initialModelId) => {
  setup({ destination: "server" });
  using _languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE"]);
  mocks.selectionFails = error !== null && !cancelled;
  mocks.modelState = "missing-model";
  mocks.statusModelId = initialModelId;
  mocks.models = [catalogModel("english", ["en"], true), catalogModel("german", ["de"], true)];
  mocks.download.mockImplementation(async () => {
    mocks.models = [
      { ...mocks.models[0]!, state: "installed", active: true },
      { ...mocks.models[1]!, state: landedState, active: false },
    ];
    mocks.statusModelId = "english";
    mocks.modelState = "ready";
    mocks.statusTier = "accelerated";
    return cancelled;
  });
  await using _screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.setup.language).toBe("de");
  await act(() => mocks.voice.setup.download());
  expect(mocks.selected).toEqual(selected);
  expect(mocks.voice.setup.error).toBe(error);
  expect(mocks.voice.setup.downloading).toBe(false);
  expect(mocks.voice.setup.step).toBe(landedState === "installed" && !error ? 1 : 0);
});

it("does not resend a failed recording after consent is revoked", async () => {
  setup({ destination: "server" });
  mocks.transcripts = [new Error("inference failed")];
  await using screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.voice.state.phase).toBe("error");
  setDestination(null);
  await screen.rerender(<Probe />);
  await act(() => mocks.voice.start());
  expect(mocks.transcribeCalls).toEqual(["Test server"]);
  expect(mocks.microphoneRequests).toEqual(["Test server"]);
  expect(mocks.committed).not.toHaveBeenCalled();
});

it("revokes across windows even before the storage event and survives stale preference writes", async () => {
  setup({ destination: "server" });
  await using _screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.state.phase).toBe("recording");
  const other = document.createElement("iframe");
  document.body.append(other);
  try {
    const storage = other.contentWindow!.localStorage;
    const key = "paperkite:single-server-v2:voice-audio-grant:v1";
    const grant = JSON.parse(storage.getItem(key)!) as { id: string };
    const canSend = bindAudioGrant(grant.id);
    expect(canSend()).toBe(true);
    const saved = pendingCloudAudioChoice({
      kind: "cloud",
      provider: "openai",
    });
    expect(canSend()).toBe(true);
    storage.removeItem(key);
    saved();
    expect(storage.getItem(key)).toBeNull();
    expect(canSend()).toBe(false);
    writeBrowserClientSettings({ ...DEFAULT_CLIENT_SETTINGS, wordWrap: false });
    await vi.waitFor(() => expect(mocks.destination.prepared?.httpUrl ?? null).toBeNull());
    expect(mocks.voice.state.phase).toBe("idle");
    await act(() => mocks.voice.stop());
    expect(mocks.transcribeCalls).toEqual([]);
    setDestination("server");
    expect(canSend()).toBe(false);
  } finally {
    other.remove();
  }
});

it.each(["not-json", JSON.stringify("off")])(
  "does not enable a pending provider over %s before the save completes",
  async (previous) => {
    setup();
    mocks.cloudVoiceCapable = true;
    mocks.modelState = "missing-model";
    window.localStorage.setItem("paperkite:single-server-v2:voice-audio-grant:v1", previous);
    const save = pendingCloudAudioChoice({
      kind: "cloud",
      provider: "xai",
    });
    await using _screen = await render(<Probe />);
    expect(mocks.destination.prepared?.httpUrl ?? null).toBeNull();
    if (previous === JSON.stringify("off")) expect(mocks.voice.available).toBe(false);
    await act(() => mocks.voice.start());
    expectNoAudioSent();
    await act(save);
    await act(() => mocks.voice.start());
    await act(() => mocks.voice.stop());
    expect(mocks.transcribeCalls).toEqual(["xai via Test server"]);
    expect(mocks.statusRequests).toEqual([]);
  },
);

it("sends audio to OpenRouter only under a device grant naming the exact model", async () => {
  setup();
  mocks.cloudVoiceCapable = true;
  const key = "paperkite:single-server-v2:voice-audio-grant:v1";
  const destination = { kind: "cloud", provider: "openrouter" };
  window.localStorage.setItem(key, JSON.stringify({ id: "no-model", destination }));
  {
    await using _screen = await render(<Probe />);
    await act(() => mocks.voice.start());
    expectNoAudioSent();
  }
  const model = "acme/transcribe-1";
  window.localStorage.setItem(
    key,
    JSON.stringify({ id: "model", destination: { ...destination, model } }),
  );
  await using _screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.transcribeCalls).toEqual([`openrouter:${model} via Test server`]);
  expect(mocks.statusRequests).toEqual([]);
});

it("uses neither destination when the cloud save marker cannot be read", async () => {
  setup({ destination: "server" });
  const key = "paperkite:single-server-v2:voice-audio-grant:v1";
  const previous = JSON.parse(window.localStorage.getItem(key)!) as { id: string };
  const canSendToPrevious = bindAudioGrant(previous.id);
  const save = pendingCloudAudioChoice({
    kind: "cloud",
    provider: "openai",
  });
  save();
  const getItem = Storage.prototype.getItem;
  using _blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    k,
  ) {
    if (k.startsWith(`${key}:saved:`))
      throw new DOMException("Storage is blocked", "SecurityError");
    return getItem.call(this, k);
  });
  await using _screen = await render(<Probe />);
  expect(mocks.destination.prepared?.httpUrl ?? null).toBeNull();
  expect(canSendToPrevious()).toBe(false);
  expect(mocks.voice.available).toBe(false);
  await act(() => mocks.voice.start());
  expectNoAudioSent();
});

it("cleans text on a cloud-only server only while cleanup is separately enabled", async () => {
  setup({ destination: "server" });
  mocks.voiceCapable = false;
  mocks.cloudVoiceCapable = true;
  setDestination("cloud");
  chooseTranscriptCleanup(true);
  const nearby = "x".repeat(1_024);
  mocks.draft = "unrelated private paragraph " + nearby;
  await using screen = await render(<Probe />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.transcribeCalls).toEqual(["xai via Test server"]);
  expect(mocks.cleanupCalls).toEqual(["Test server"]);
  expect(mocks.cleanupDraft).toHaveBeenCalledExactlyOnceWith({
    text: nearby,
    selection: { start: nearby.length, end: nearby.length },
  });
  expect(mocks.committed).toHaveBeenCalledExactlyOnceWith(
    mocks.draft + " Cleaned dictated",
    expect.anything(),
  );

  await act(() => mocks.voice.start());
  chooseTranscriptCleanup(false);
  await screen.rerender(<Probe />);
  await act(() => mocks.voice.stop());
  expect(mocks.cleanupCalls).toHaveLength(1);
});

// The settings model test must show what the model heard, not what a provider rewrote.
it.each([
  { cleanup: false, cleanupGranted: true },
  { cleanup: undefined, cleanupGranted: false },
])(
  "keeps a recording without independently enabled cleanup off the provider: $cleanup / $cleanupGranted",
  async ({ cleanup, cleanupGranted }) => {
    setup({ destination: "server" });
    mocks.cloudVoiceCapable = true;
    chooseTranscriptCleanup(cleanupGranted);
    mocks.settings.speechCorrectionWord = "sorry";
    mocks.projectWords = { "proj-1": [{ term: "Acme", aliases: ["ack me"] }] };
    await using _screen = await render(
      <Probe {...(cleanup === undefined ? {} : { cleanup })} projectId="proj-1" />,
    );
    await act(() => mocks.voice.start());
    await act(() => mocks.voice.stop());
    expect(mocks.cleanupCalls).toEqual([]);
    expect(mocks.recordingOptions.at(-1)?.speechCustomWords).toEqual(mocks.projectWords["proj-1"]);
    expect(mocks.recordingOptions.at(-1)?.speechCorrectionWord).toBeUndefined();
    expect(mocks.transcribeCalls).toEqual(["Test server"]);
    expect(mocks.committed).toHaveBeenCalledExactlyOnceWith("dictated", expect.anything());
  },
);

it("sends the project's vocabulary and name as hints, and the cue only with cleanup on", async () => {
  setup({ destination: "server" });
  mocks.settings.speechCustomWords = [{ term: "Effect", aliases: ["a fact"] }];
  mocks.settings.speechCorrectionWord = "scratch that";
  // Project vocabulary overrides the global words for this draft.
  mocks.projectWords = { "proj-1": [{ term: "effect", aliases: ["affect"] }] };
  await using screen = await render(<Probe projectId="proj-1" projectName="Acme App" />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.recordingOptions.at(-1)?.speechCustomWords).toEqual([
    { term: "effect", aliases: ["affect"] },
  ]);
  expect(mocks.recordingOptions.at(-1)?.speechHints).toEqual(["Acme App"]);
  expect(mocks.cleanupCalls).toEqual([]);

  chooseTranscriptCleanup(true);
  await screen.rerender(<Probe projectId="proj-1" projectName="Acme App" />);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.recordingOptions.at(-1)?.speechHints).toEqual(["scratch that", "Acme App"]);
  expect(mocks.cleanupOptions.at(-1)).toMatchObject({
    speechCorrectionWord: "scratch that",
    speechCustomWords: [{ term: "effect", aliases: ["affect"] }],
  });
  expect(mocks.recordingOptions.at(-1)?.speechCorrectionWord).toBe("scratch that");
  chooseTranscriptCleanup(false);
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.recordingOptions.at(-1)?.speechCorrectionWord).toBeUndefined();
  expect(mocks.recordingOptions.at(-1)?.speechHints).not.toContain("scratch that");
});

it("shares one status probe per destination across every mounted editor", async () => {
  setup({ destination: "server" });
  await using _screen = await render(
    <>
      <Probe />
      <Probe />
      <Probe />
    </>,
  );
  expect(mocks.voice.available).toBe(true);
  expect(mocks.statusRequests).toEqual(["Test server"]);
});

it("lets the user retry after a status failure without reselecting the destination", async () => {
  setup({ destination: "server" });
  mocks.statusUnavailable = true;
  await using _screen = await render(<Probe />);
  expect(mocks.statusRequests).toEqual(["Test server"]);
  expect(mocks.voice.available).toBe(true);
  expect(mocks.microphoneRequests).toEqual([]);
  mocks.statusUnavailable = false;
  await act(() => mocks.voice.start());
  await act(() => mocks.voice.stop());
  expect(mocks.transcribeCalls).toEqual(["Test server"]);
});

it("delivers a queued submission for a persistent draft after switching owners", async () => {
  setup({ destination: "server" });
  const submit = vi.fn();
  await using screen = await render(<Probe ownerKey="thread-a" persistent />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.state.phase).toBe("recording");
  await act(async () => {
    mocks.voice.submitAfterDictation(submit);
    await screen.rerender(<Probe ownerKey="thread-b" persistent />);
  });
  await vi.waitFor(() => expect(submit).toHaveBeenCalledExactlyOnceWith("dictated"));
  expect(mocks.storedDraft).toBe("dictated");
});

it("drops a queued submission for a non-persistent draft when switching owners", async () => {
  setup({ destination: "server" });
  const submit = vi.fn();
  await using screen = await render(<Probe ownerKey="thread-a" />);
  await act(() => mocks.voice.start());
  expect(mocks.voice.state.phase).toBe("recording");
  await act(async () => {
    mocks.voice.submitAfterDictation(submit);
    await screen.rerender(<Probe ownerKey="thread-b" />);
  });
  await vi.waitFor(() => expect(mocks.voice.state.phase).toBe("idle"));
  expect(submit).not.toHaveBeenCalled();
});
