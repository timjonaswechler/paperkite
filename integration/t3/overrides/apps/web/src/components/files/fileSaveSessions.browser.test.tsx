import { useAtomValue } from "@effect/atom-react";
import type { RpcInput, RpcSuccess } from "@t3tools/client-runtime/single-server/rpc";
import { AuthFilesystemWriteScope, WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { AsyncResult } from "effect/reactivity";
import { StrictMode, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act, render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { useServerConfig } from "../../state/server";
import { useServerScope } from "../../state/session";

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

import {
  changeFileSaveSession,
  useFileSaveSession,
  type FilePendingListener,
} from "./fileSaveSessions";
import {
  getProjectFileQueryAtom,
  getUnsavedProjectFileQueryData,
  optimisticFileAtom,
  setProjectFileQueryData,
} from "./projectFilesQueryState";

const target = { cwd: "/workspace", relativePath: "README.md" };

// Different component types retire the old holder and acquire a new one.
function EditorSurface({ onPendingChange }: { onPendingChange: FilePendingListener }) {
  useFileSaveSession({ ...target }, onPendingChange);
  return <div>editor</div>;
}
function MarkdownSurface({ onPendingChange }: { onPendingChange: FilePendingListener }) {
  useFileSaveSession({ ...target }, onPendingChange);
  return <div>markdown</div>;
}

function FileConnection() {
  const canWrite = useServerScope(AuthFilesystemWriteScope);
  const config = useServerConfig();
  return (
    <output aria-label="File transport">{canWrite && config !== null ? "ready" : "pending"}</output>
  );
}

function FileReadback() {
  const query = useAtomValue(getProjectFileQueryAtom(target.cwd, target.relativePath));
  const optimistic = useAtomValue(optimisticFileAtom(target.cwd, target.relativePath));
  const data = AsyncResult.getOrElse(query, () => null);
  return (
    <output aria-label="File cache">
      {JSON.stringify({
        contents: data?.contents ?? null,
        optimistic: optimistic === null ? null : optimistic.saved ? "saved" : "dirty",
      })}
    </output>
  );
}

function surfaceTree(surface: ReactNode) {
  return (
    <AppAtomRegistryProvider>
      <FileConnection />
      <FileReadback />
      <StrictMode>{surface}</StrictMode>
    </AppAtomRegistryProvider>
  );
}

async function renderEditor(onPendingChange: FilePendingListener) {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(surfaceTree(<EditorSurface onPendingChange={onPendingChange} />), {
      router: false, // The surfaces are bare effect hosts; no routing is involved.
    }),
  );
  await expect
    .element(screen.getByRole("status", { name: "File transport" }))
    .toHaveTextContent("ready");
  await expect
    .element(screen.getByRole("status", { name: "File cache" }))
    .toHaveTextContent(JSON.stringify({ contents: "before", optimistic: null }));
  const ownership = stack.move();
  return { ...screen, [Symbol.asyncDispose]: () => ownership.disposeAsync() };
}

// Client ownership/confirmation over synthetic file RPCs, not host filesystem persistence.
describe("file save sessions in React", () => {
  it("writes a pending draft once when the file switches surfaces under StrictMode", async () => {
    await using _server = installFakeServer([], { providers: [] });
    const writes: RpcInput<typeof WS_METHODS.projectsWriteFile>[] = [];
    const writeStarted = Promise.withResolvers<void>();
    const writeReply = Promise.withResolvers<RpcSuccess<typeof WS_METHODS.projectsWriteFile>>();
    using _pendingReply = {
      [Symbol.dispose]: () => writeReply.resolve({ relativePath: "README.md" }),
    };
    const settled = Promise.withResolvers<void>();
    const onPendingChange = vi.fn<FilePendingListener>((relativePath, pending) => {
      if (relativePath === "README.md" && !pending) settled.resolve();
    });
    let savedContents = "before";
    using _write = answerRpc(WS_METHODS.projectsWriteFile, (input) =>
      Effect.promise(async () => {
        writes.push(input);
        expect(input).toEqual({ cwd: "/workspace", relativePath: "README.md", contents: "draft" });
        writeStarted.resolve();
        const reply = await writeReply.promise;
        savedContents = "draft";
        return reply;
      }),
    );
    using _read = answerRpc(WS_METHODS.projectsReadFile, (input) =>
      Effect.sync(() => {
        expect(input).toEqual({ cwd: "/workspace", relativePath: "README.md" });
        const reply: RpcSuccess<typeof WS_METHODS.projectsReadFile> = {
          relativePath: "README.md",
          contents: savedContents,
          byteLength: savedContents === "before" ? 6 : 5,
          truncated: false,
        };
        return reply;
      }),
    );
    await using screen = await renderEditor(onPendingChange);

    // The handoff is in the edit's own React transition: no debounce clock wait.
    await act(() => {
      setProjectFileQueryData(target.cwd, target.relativePath, "draft");
      changeFileSaveSession(target, "draft");
      return screen.rerender(surfaceTree(<MarkdownSurface onPendingChange={onPendingChange} />));
    });
    // It must already have flushed on release, not merely start after a timer.
    expect(writes).toEqual([{ cwd: "/workspace", relativePath: "README.md", contents: "draft" }]);
    await writeStarted.promise;
    expect(getUnsavedProjectFileQueryData(target.cwd, target.relativePath)?.contents).toBe("draft");
    expect(onPendingChange).toHaveBeenLastCalledWith("README.md", true);

    await act(() => writeReply.resolve({ relativePath: "README.md" }));
    await settled.promise;
    await expect
      .element(screen.getByRole("status", { name: "File cache" }))
      .toHaveTextContent(JSON.stringify({ contents: "draft", optimistic: null }));
    expect(getUnsavedProjectFileQueryData(target.cwd, target.relativePath)).toBeNull();
    // Retire the final holder too: an incorrectly independent pending queue
    // must not hide a second write behind its debounce after the assertion.
    await screen.unmount();
    expect(writes).toEqual([{ cwd: "/workspace", relativePath: "README.md", contents: "draft" }]);
    expect(onPendingChange).toHaveBeenLastCalledWith("README.md", false);
  });
});
