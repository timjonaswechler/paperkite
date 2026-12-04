import type { PreparedConnection } from "@t3tools/client-runtime/single-server/connection";
import type {
  EnvironmentSpeechModel,
  EnvironmentSpeechStatus,
} from "@t3tools/contracts/single-server";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import {
  __setClientSettingsForTests,
  CLIENT_SETTINGS_STORAGE_KEY,
  getClientSettings,
} from "../../hooks/useSettings";
import { chooseRecordingMicrophone } from "../../speech/browserMicrophones";
import {
  useServerSpeechInput,
  useVoiceTranscriptionDestination,
} from "../../speech/useServerSpeechInput";
import { chooseAudioDestination, chooseTranscriptCleanup } from "../../speech/voiceConsent";
import { useServerScope } from "../../state/session";
import { AppRouteModal } from "../AppRouteModal";
import { toastManager } from "../ui/toast";
import { SettingsScopeProvider } from "./SettingsScopeContext";
import { SpeechLanguageSelect } from "./SpeechLanguageSelect";
import { VoiceSettingsPanel } from "./VoiceSettingsPanel";

vi.mock(import("../../speech/useServerSpeechInput"), { spy: true });
vi.mock(import("../../state/session"), { spy: true });

vi.mock("../../connection/runtime", async () => {
  const [rpc, { Atom }] = await Promise.all([
    import("@t3tools/client-runtime/single-server/http"),
    import("effect/reactivity"),
  ]);
  return {
    connectionAtomRuntime: Atom.runtime(
      rpc.layerRemoteHttpClient((input, init) => globalThis.fetch(input, init)),
    ),
  };
});

it.each([
  { secondsPer30s: { cpu: null, accelerated: 2.1 }, tier: "cpu", expected: "not benchmarked" },
  { secondsPer30s: { cpu: 5, accelerated: null }, tier: "cpu", expected: "5 s / 30 s" },
  {
    secondsPer30s: { accelerated: 2.1 },
    tier: "cpu",
    expected: "update server for this benchmark",
  },
  { secondsPer30s: { cpu: 5, accelerated: 2.1 }, tier: "accelerated", expected: "2.1 s / 30 s" },
] as const)(
  "uses the current server's $tier benchmark ($expected) without a machine switch",
  async ({ secondsPer30s, tier, expected }) => {
    const prepared: PreparedConnection = {
      label: "Current server",
      httpUrl: window.location.origin,
      socketUrl: window.location.origin.replace(/^http/, "ws") + "/ws",
    };
    const status: EnvironmentSpeechStatus = {
      supported: true,
      state: "ready",
      modelId: "both",
      model: "Bilingual",
      size: 100,
      supportsStreaming: tier === "cpu",
      supportsTranslation: false,
      acceleration: "auto",
      modelUnloadTimeout: "never",
      gpuDevices: [],
      benchmarkTier: tier,
    };
    const model: EnvironmentSpeechModel = {
      id: "both",
      name: "Bilingual",
      description: "",
      size: 100,
      languages: ["en"],
      accuracy: 1,
      speed: 1,
      recommended: true,
      supportsStreaming: false,
      supportsTranslation: false,
      supportsLanguageDetection: false,
      active: false,
      state: "downloadable",
      benchmark: {
        accuracy: { en: { grade: "A-", errorPercent: 4 } },
        secondsPer30s,
      },
    };
    const fetch = globalThis.fetch;
    using _network = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (url.pathname === "/api/voice/status") return Promise.resolve(Response.json(status));
      if (url.pathname === "/api/voice/models")
        return Promise.resolve(Response.json({ models: [model] }));
      return fetch(input, init);
    });
    using _destination = vi.mocked(useVoiceTranscriptionDestination).mockImplementation(() => ({
      server: true,
      label: prepared.label,
      grantId: "test",
      prepared,
    }));
    const previous = getClientSettings();
    using cleanup = new DisposableStack();
    cleanup.defer(() => __setClientSettingsForTests(previous));
    __setClientSettingsForTests({ ...previous, speechStreaming: true });
    await using screen = await render(
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <VoiceSettingsPanel />
      </SettingsScopeProvider>,
    );
    await expect.element(screen.getByText("Speed: " + expected)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Advanced", exact: true }));
    const streaming = screen.getByRole("switch", { name: "Streaming transcription" });
    if (tier === "accelerated") {
      await expect.element(streaming).toBeDisabled();
      await expect
        .element(screen.getByText("This model doesn’t support native streaming."))
        .toBeVisible();
    } else {
      await expect.element(streaming).toBeEnabled();
      await expect.element(streaming).toBeChecked();
      streaming.element().focus();
      await userEvent.keyboard(" ");
      await vi.waitFor(() =>
        expect(
          JSON.parse(window.localStorage.getItem(CLIENT_SETTINGS_STORAGE_KEY) ?? "null"),
        ).toMatchObject({ speechStreaming: false }),
      );
    }
  },
);

it("tests the selected model after download and preserves its transcript across filters", async () => {
  const prepared: PreparedConnection = {
    label: "Current server",
    httpUrl: window.location.origin,
    socketUrl: window.location.origin.replace(/^http/, "ws") + "/ws",
  };
  const model: EnvironmentSpeechModel = {
    id: "tiny",
    name: "Tiny",
    description: "",
    size: 100,
    languages: ["en"],
    accuracy: 1,
    speed: 1,
    recommended: false,
    supportsStreaming: false,
    supportsTranslation: false,
    supportsLanguageDetection: false,
    active: true,
    state: "installed",
  };
  const status = {
    supported: true,
    state: "ready",
    modelId: model.id,
    model: model.name,
    size: model.size,
    supportsStreaming: false,
    supportsTranslation: false,
    acceleration: "cpu",
    benchmarkTier: "cpu",
    modelUnloadTimeout: "never",
    gpuDevices: [],
  } satisfies EnvironmentSpeechStatus;
  let installed = false;
  const fetch = globalThis.fetch;
  using _network = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    if (url.pathname === "/api/voice/status")
      return Promise.resolve(
        Response.json(installed ? status : { ...status, state: "missing-model" }),
      );
    if (url.pathname === "/api/voice/models/download") {
      installed = true;
      return Promise.resolve(Response.json({ models: [model] }));
    }
    if (url.pathname === "/api/voice/models")
      return Promise.resolve(
        Response.json({
          models: [
            installed ? model : { ...model, state: "downloadable", active: false },
            {
              ...model,
              id: "both",
              name: "Bilingual",
              active: false,
              languages: ["en", "fr"],
              ...(url.searchParams.has("benchmarks")
                ? {
                    benchmark: {
                      accuracy: {
                        en: { grade: "A-", errorPercent: 4 },
                        fr: { grade: "B+", errorPercent: 5.5 },
                      },
                      secondsPer30s: { accelerated: 2.1, cpu: 5 },
                    },
                  }
                : {}),
            },
          ],
        }),
      );
    return fetch(input, init);
  });
  const transcript = "Keep this transcript.";
  using _scope = vi.mocked(useServerScope).mockReturnValue(true);
  await vi.mocked(useVoiceTranscriptionDestination).withImplementation(
    () => ({ server: true, label: prepared.label, grantId: "test", prepared }),
    async () => {
      await vi.mocked(useServerSpeechInput).withImplementation(
        (input) => ({
          available: true,
          status,
          transcriptionServerLabel: prepared.label,
          setup: {
            open: false,
            step: 0,
            model: null,
            language: null,
            downloading: false,
            catalogFailed: false,
            retryCatalog: null,
            error: null,
            setOpen: () => {},
            download: async () => {},
            cancelDownload: async () => {},
            startRecording: async () => {},
          },
          state: { phase: "idle", error: null, errorAction: null },
          preview: null,
          level: 0,
          recordingStartedAt: null,
          preparing: false,
          blocksSubmission: false,
          freezesEditor: false,
          start: async () => {
            input.commitDraft(transcript, { start: transcript.length, end: transcript.length });
          },
          submitAfterDictation: () => {},
          stop: async () => {},
          cancel: () => {},
          skipPostProcessing: () => {},
        }),
        async () => {
          await using screen = await render(
            <SettingsScopeProvider search={{}} onChange={() => {}}>
              <VoiceSettingsPanel />
            </SettingsScopeProvider>,
          );
          const testModel = screen.getByRole("button", { name: "Test model", exact: true });
          const download = screen.getByRole("button", { name: "Download", exact: true });
          await expect.element(download).toBeVisible();
          expect(testModel.query()).toBeNull();
          expect(screen.getByRole("button", { name: "Set up voice input" }).query()).toBeNull();
          await userEvent.click(download);
          await expect.element(testModel).toBeVisible();
          expect(screen.getByRole("button", { name: "Set up voice input" }).query()).toBeNull();
          await userEvent.click(testModel);
          const result = screen.getByRole("status", { name: "Test transcript" });
          await expect.element(result).toHaveTextContent(transcript);

          const search = screen.getByRole("searchbox", { name: "Search transcription models" });
          await userEvent.fill(search, "no matching model");
          await expect.element(screen.getByText("No models match.")).toBeVisible();
          await userEvent.clear(search);
          const languages = screen.getByRole("button", { name: /^Filter by language/ });
          await userEvent.click(languages);
          await userEvent.fill(page.getByRole("textbox", { name: "Search languages" }), "fr");
          const french = page.getByRole("menuitemcheckbox", { name: "French", exact: true });
          await userEvent.click(french);
          await userEvent.keyboard("{Escape}");
          await expect.element(screen.getByText("Bilingual", { exact: true })).toBeVisible();
          await expect.element(screen.getByText("B+", { exact: true })).toBeVisible();
          expect(screen.container.querySelector("#transcription-test")).toHaveAttribute("hidden");
          await userEvent.click(languages);
          await userEvent.fill(page.getByRole("textbox", { name: "Search languages" }), "fr");
          await userEvent.click(french);
          await userEvent.keyboard("{Escape}");
          await expect.element(result).toBeVisible();
          await vi.waitFor(() =>
            expect(
              screen.container.querySelector('[aria-label="Test transcript"]')?.textContent,
            ).toBe(transcript),
          );
        },
      );
    },
  );
});

it.each([
  { tier: "cpu", legacy: false },
  { tier: "accelerated", legacy: false },
  { tier: "cpu", legacy: true },
] as const)(
  "loads current-origin models without authorization using server tier $tier (legacy: $legacy)",
  async ({ tier, legacy }) => {
    const prepared: PreparedConnection = {
      label: "Current server",
      httpUrl: window.location.origin,
      socketUrl: window.location.origin.replace(/^http/, "ws") + "/ws",
    };
    const model = {
      id: "gpu",
      name: "GPU pick",
      description: "",
      size: 100,
      languages: ["en"],
      benchmark: {
        accuracy: { en: { grade: "A", errorPercent: 4 } },
        secondsPer30s: { cpu: 20, accelerated: 1 },
      },
      accuracy: 1,
      speed: 1,
      recommended: false,
      supportsStreaming: false,
      supportsTranslation: false,
      supportsLanguageDetection: false,
      active: false,
      state: "downloadable",
    } satisfies EnvironmentSpeechModel;
    const status = {
      supported: true,
      state: "missing-model",
      modelId: model.id,
      model: model.name,
      size: model.size,
      supportsStreaming: false,
      supportsTranslation: false,
      acceleration: "auto",
      benchmarkTier: tier,
      modelUnloadTimeout: "never",
      gpuDevices: [{ id: "remote-gpu", name: "Remote GPU" }],
    } satisfies EnvironmentSpeechStatus;
    const cpuModel = {
      ...model,
      id: "cpu",
      name: "CPU pick",
      benchmark: {
        accuracy: { en: { grade: "B+", errorPercent: 6 } },
        secondsPer30s: { cpu: 1, accelerated: 8 },
      },
    };
    const { benchmarkTier: _tier, ...legacyStatus } = status;
    const models = [model, cpuModel];
    const authorizations: Array<string | null> = [];
    const fetch = globalThis.fetch;
    using _network = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, window.location.href);
      if (url.pathname === "/api/voice/status") {
        authorizations.push(new Headers(init?.headers).get("authorization"));
        return Promise.resolve(
          Response.json(legacy ? { ...legacyStatus, acceleration: "cpu", gpuDevices: [] } : status),
        );
      }
      if (url.pathname === "/api/voice/models")
        return Promise.resolve(
          Response.json({
            models: legacy
              ? models.map(({ benchmark, ...entry }) => ({
                  ...entry,
                  benchmark: {
                    accuracy: benchmark.accuracy,
                    secondsPer30s: benchmark.secondsPer30s.accelerated,
                  },
                }))
              : models,
          }),
        );
      return fetch(input, init);
    });
    using notify = vi.spyOn(toastManager, "add").mockReturnValue("test");
    // Restored even when an assertion fails, unlike `withImplementation`.
    using _destination = vi.mocked(useVoiceTranscriptionDestination).mockImplementation(() => ({
      server: true,
      label: prepared.label,
      grantId: "test",
      prepared,
    }));
    await using screen = await render(
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <VoiceSettingsPanel />
      </SettingsScopeProvider>,
    );
    await vi.waitFor(() => expect(authorizations.length + notify.mock.calls.length).not.toBe(0));
    expect(notify).not.toHaveBeenCalled();
    expect(authorizations).toEqual([null]);
    const region = screen.getByRole("region", { name: "Transcription models" });
    await vi.waitFor(() => expect(region.element().textContent).toContain("CPU pick"));
    if (legacy) {
      expect(region.element().textContent).toContain("update server for this benchmark");
      expect(region.element().textContent).not.toContain("Recommended");
    } else {
      const winner = tier === "cpu" ? "CPU pick" : "GPU pick";
      await vi.waitFor(() =>
        expect(region.element().firstElementChild?.textContent).toContain(winner + "Recommended"),
      );
      expect(region.element().textContent).toContain("Speed: 1 s / 30 s");
    }
  },
);

it("recovers from a failed download progress poll without notifying, but reports a failed initial load", async () => {
  const prepared: PreparedConnection = {
    label: "Current server",
    httpUrl: window.location.origin,
    socketUrl: window.location.origin.replace(/^http/, "ws") + "/ws",
  };
  const model: EnvironmentSpeechModel = {
    id: "tiny",
    name: "Tiny",
    description: "",
    size: 100,
    languages: ["en"],
    accuracy: 1,
    speed: 1,
    recommended: false,
    supportsStreaming: false,
    supportsTranslation: false,
    supportsLanguageDetection: false,
    active: false,
    state: "downloading",
  };
  const status = {
    supported: true,
    state: "missing-model",
    modelId: model.id,
    model: model.name,
    size: model.size,
    supportsStreaming: false,
    supportsTranslation: false,
    acceleration: "cpu",
    benchmarkTier: "cpu",
    modelUnloadTimeout: "never",
    gpuDevices: [],
  };
  const unavailable = () => new Response(null, { status: 503 });
  const readModels = vi
    .fn((_withBenchmarks: boolean) => unavailable())
    .mockImplementationOnce(() => Response.json({ models: [model] }))
    .mockImplementationOnce(unavailable)
    .mockImplementationOnce(() => Response.json({ models: [{ ...model, state: "installed" }] }));
  const fetch = globalThis.fetch;
  using _network = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    if (url.pathname === "/api/voice/status") return Promise.resolve(Response.json(status));
    if (url.pathname === "/api/voice/models")
      return Promise.resolve(readModels(url.searchParams.has("benchmarks")));
    return fetch(input, init);
  });
  using notify = vi.spyOn(toastManager, "add").mockReturnValue("test");
  await vi.mocked(useVoiceTranscriptionDestination).withImplementation(
    () => ({ server: true, label: prepared.label, grantId: "test", prepared }),
    async () => {
      const panel = (key: string) => (
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <VoiceSettingsPanel key={key} />
        </SettingsScopeProvider>
      );
      await using screen = await render(panel("first"));
      await expect.element(screen.getByRole("button", { name: "Use model" })).toBeVisible();
      expect(readModels.mock.calls.map(([withBenchmarks]) => withBenchmarks)).toEqual([
        true,
        false,
        false,
      ]);
      expect(notify).not.toHaveBeenCalled();
      await screen.rerender(panel("reopened"));
      await vi.waitFor(() =>
        expect(notify).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Could not load transcription models" }),
        ),
      );
    },
  );
});

it.each([
  ["speech-models", "voice-transcription-destination"],
  ["speech-hardware", "voice-transcription-destination"],
  ["speech-streaming", "voice-transcription-destination"],
  ["transcription-test", "voice-transcription-destination"],
  ["speech-correction-word", "speech-post-processing"],
  ["speech-post-processing-model", "speech-post-processing"],
])(
  "searching for disabled %s focuses its opt-in without enabling it",
  async (target, prerequisite) => {
    chooseAudioDestination(null);
    chooseTranscriptCleanup(false);
    await using screen = await render(
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <VoiceSettingsPanel />
      </SettingsScopeProvider>,
      { router: `/#${target}` },
    );
    await vi.waitFor(() => expect(document.activeElement?.id).toBe(prerequisite));
    await expect
      .element(screen.getByRole("combobox", { name: "Transcribe with" }))
      .toHaveTextContent("Off");
    await expect
      .element(screen.getByRole("switch", { name: "Clean up transcripts" }))
      .not.toBeChecked();
  },
);

it("keeps this server selected while disconnected without assuming it cannot transcribe", async () => {
  __setClientSettingsForTests(getClientSettings());
  using cleanup = new DisposableStack();
  cleanup.defer(() => chooseAudioDestination(null));
  chooseAudioDestination({ kind: "server" });
  using requests = vi.spyOn(globalThis, "fetch");
  await using screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <VoiceSettingsPanel />
    </SettingsScopeProvider>,
  );
  await expect
    .element(screen.getByRole("combobox", { name: "Transcribe with" }))
    .toHaveTextContent(window.location.host);
  expect(
    requests.mock.calls.filter(([input]) =>
      String(input instanceof Request ? input.url : input).includes("/api/voice/"),
    ),
  ).toEqual([]);
  await expect.element(screen.getByText(/can’t transcribe audio/)).not.toBeInTheDocument();
});

it("shows the model's effective language and restores the saved preference when supported again", async () => {
  const previous = getClientSettings();
  using cleanup = new DisposableStack();
  cleanup.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({ ...previous, speechLanguage: "fr" });
  await using screen = await render(<SpeechLanguageSelect model={{ languages: ["en"] }} />);
  const picker = screen.getByRole("combobox", { name: "Transcription language" });
  await expect.element(picker).toHaveTextContent("English (French unavailable)");
  await screen.rerender(
    <SpeechLanguageSelect model={{ languages: ["en", "de"], supportsLanguageDetection: true }} />,
  );
  await expect.element(picker).toHaveTextContent("Auto-detect (French unavailable)");
  await screen.rerender(<SpeechLanguageSelect model={{ languages: ["en", "fr"] }} />);
  await expect.element(picker).toHaveTextContent("French");
  expect(getClientSettings().speechLanguage).toBe("fr");
});

it("keeps punctuation in a saved dictionary term and its alias", async () => {
  const previous = getClientSettings();
  using cleanup = new DisposableStack();
  cleanup.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({ ...previous, speechCustomWords: [] });
  await using screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <VoiceSettingsPanel />
    </SettingsScopeProvider>,
  );
  await userEvent.type(
    screen.getByRole("textbox", { name: "Add a word or phrase to the dictionary" }),
    "O'Reilly{Enter}",
  );
  expect(getClientSettings().speechCustomWords[0]?.term).toBe("O'Reilly");
  await userEvent.click(screen.getByRole("button", { name: "Add an alias for O'Reilly" }));
  await userEvent.type(
    screen.getByRole("textbox", { name: "Alias for O'Reilly" }),
    '"Oh Really"{Enter}',
  );
  expect(getClientSettings().speechCustomWords).toEqual([
    { term: "O'Reilly", aliases: ['"Oh Really"'] },
  ]);
});

it("keeps a dictionary term and alias draft on the Enter that confirms an IME candidate", async () => {
  const previous = getClientSettings();
  using cleanup = new DisposableStack();
  cleanup.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({
    ...previous,
    speechCustomWords: [{ term: "日本語", aliases: [] }],
  });
  await using screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <VoiceSettingsPanel />
    </SettingsScopeProvider>,
  );
  const composingEnter = () =>
    new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  const term = screen.getByRole("textbox", { name: "Add a word or phrase to the dictionary" });
  await userEvent.fill(term, "にほん");
  term.element().dispatchEvent(composingEnter());
  await expect.element(term).toHaveValue("にほん");
  await userEvent.click(screen.getByRole("button", { name: "Add an alias for 日本語" }));
  const alias = screen.getByRole("textbox", { name: "Alias for 日本語" });
  await userEvent.fill(alias, "にほん");
  alias.element().dispatchEvent(composingEnter());
  expect(getClientSettings().speechCustomWords).toEqual([{ term: "日本語", aliases: [] }]);
  await expect.element(alias).toHaveValue("にほん");
});

it("cancels an alias draft on Esc without closing Settings", async () => {
  const previous = getClientSettings();
  using cleanup = new DisposableStack();
  cleanup.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({
    ...previous,
    speechCustomWords: [{ term: "Kubernetes", aliases: [] }],
  });
  await using screen = await render(
    <AppRouteModal label="Settings">
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <VoiceSettingsPanel />
      </SettingsScopeProvider>
    </AppRouteModal>,
    { router: "/settings/voice" },
  );
  const settings = screen.getByRole("dialog", { name: "Settings" });
  const addAlias = screen.getByRole("button", { name: "Add an alias for Kubernetes" });
  await expect.element(addAlias).toBeVisible();
  (addAlias.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const alias = screen.getByRole("textbox", { name: "Alias for Kubernetes" });
  await expect.element(alias).toHaveFocus();
  await userEvent.keyboard("cooper");

  await userEvent.keyboard("{Escape}");

  await expect.element(alias).not.toBeInTheDocument();
  await expect.element(settings).toHaveAttribute("data-open");
  await expect.element(settings).toHaveFocus();
  expect(getClientSettings().speechCustomWords).toEqual([{ term: "Kubernetes", aliases: [] }]);

  await userEvent.keyboard("{Escape}");

  await expect.element(settings).not.toBeInTheDocument();
});

it("records from the first connected microphone in the saved order", async () => {
  const previous = getClientSettings();
  using cleanup = new DisposableStack();
  cleanup.defer(() => __setClientSettingsForTests(previous));
  // A single saved microphone from before the order existed comes first.
  __setClientSettingsForTests({ ...previous, voiceMicrophone: "yeti", voiceMicrophones: [] });
  const input = (deviceId: string, label: string) =>
    ({ deviceId, label, groupId: deviceId, kind: "audioinput" }) as MediaDeviceInfo;
  const yeti = input("yeti", "Blue Yeti");
  const airpods = input("airpods", "AirPods Pro");
  using devices = vi
    .spyOn(navigator.mediaDevices, "enumerateDevices")
    .mockResolvedValue([yeti, airpods]);
  const saved = () =>
    getClientSettings().voiceMicrophones.map((entry) =>
      entry.kind === "default" ? "System default" : entry.label,
    );
  await using screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <VoiceSettingsPanel />
    </SettingsScopeProvider>,
  );
  const list = screen.getByRole("list", { name: "Microphones, preferred first" });
  await expect.poll(saved).toEqual(["Blue Yeti", "System default", "AirPods Pro"]);
  const row = (index: number) => list.getByRole("listitem").nth(index);
  await expect.element(row(0)).toHaveTextContent("1Blue YetiIn use");
  expect(await chooseRecordingMicrophone()).toBe("yeti");

  devices.mockResolvedValue([airpods]);
  await userEvent.click(screen.getByRole("button", { name: "Refresh microphones" }));
  await expect.element(row(0)).toHaveTextContent("1Blue YetiNot connected");
  await expect.element(row(1)).toHaveTextContent("2System defaultIn use");
  expect(await chooseRecordingMicrophone()).toBe("");

  await userEvent.click(screen.getByRole("button", { name: "Move AirPods Pro up" }));
  await userEvent.click(screen.getByRole("button", { name: "Move AirPods Pro up" }));
  expect(saved()).toEqual(["AirPods Pro", "Blue Yeti", "System default"]);
  await expect.element(screen.getByRole("button", { name: "Move AirPods Pro up" })).toBeDisabled();
  expect(await chooseRecordingMicrophone()).toBe("airpods");

  await userEvent.click(screen.getByRole("button", { name: "Forget Blue Yeti" }));
  expect(saved()).toEqual(["AirPods Pro", "System default"]);
  await expect
    .element(screen.getByRole("button", { name: "Forget System default" }))
    .not.toBeInTheDocument();
});
