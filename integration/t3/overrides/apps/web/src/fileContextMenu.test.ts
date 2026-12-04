import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { EditorId } from "@t3tools/contracts/single-server";
import { resolveFileContextMenuAbsolutePath, useFileContextMenu } from "./fileContextMenu";

const state = vi.hoisted(() => ({
  allowed: true,
  config: {
    availableEditors: Array.of<EditorId>("cursor", "file-manager"),
    shellRevealInFileManager: true,
    shellRevealInFileManagerKind: "xdg-open",
    environment: { platform: { os: "linux" } },
  },
  openInEditor: vi.fn(async () => ({ _tag: "Success" })),
}));
vi.mock("@effect/atom-react", () => ({ useAtomValue: () => state.config }));
vi.mock("gt-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("gt-react")>()),
  useMessages: () => (text: string) => text,
}));
vi.mock("./state/session", () => ({ useServerScope: () => state.allowed }));
vi.mock("./state/server", () => ({ server: { configValueAtom: Symbol("config") } }));
vi.mock("./state/shell", () => ({ shellCommands: { openInEditor: Symbol("open-in-editor") } }));
vi.mock("./editorMenuIcons", () => ({ useEditorMenuIcons: () => new Map() }));
vi.mock("./state/use-atom-command", () => ({ useAtomCommand: () => state.openInEditor }));

const BASE_TARGET = { filePath: "src/index.ts", workspaceRoot: "/workspace/project" };
beforeEach(() => {
  state.allowed = true;
  state.config.availableEditors = ["cursor", "file-manager"];
  state.openInEditor.mockClear();
});

describe("file context target", () => {
  it("strips a repository prefix without escaping its workspace", () => {
    expect(
      resolveFileContextMenuAbsolutePath({
        ...BASE_TARGET,
        workspaceRoot: "/workspace/project/packages/app",
        repositoryRoot: "/workspace/project",
        filePath: "packages/app/src/index.ts",
      }),
    ).toBe("/workspace/project/packages/app/src/index.ts");
  });
  it("rejects a sibling outside the workspace", () => {
    expect(
      resolveFileContextMenuAbsolutePath({
        ...BASE_TARGET,
        workspaceRoot: "/workspace/project/packages/app",
        repositoryRoot: "/workspace/project",
        filePath: "other/src/index.ts",
      }),
    ).toBeNull();
  });
  it("rejects an unowned absolute path", () => {
    expect(
      resolveFileContextMenuAbsolutePath({
        ...BASE_TARGET,
        workspaceRoot: undefined,
        filePath: "/absolute/src/index.ts",
      }),
    ).toBeNull();
  });
});
describe("server editor actions", () => {
  it("does not offer or execute actions without its real operate permission", async () => {
    state.allowed = false;
    const menu = useFileContextMenu();
    expect(menu.buildItems(BASE_TARGET)).toEqual([]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:cursor", BASE_TARGET);
    expect(state.openInEditor).not.toHaveBeenCalled();
  });
  it("does not invent installed editors when the server reports none", async () => {
    state.config.availableEditors = [];
    const menu = useFileContextMenu();
    expect(menu.buildItems(BASE_TARGET)).toEqual([]);
    await menu.activate("editor:cursor", BASE_TARGET);
    expect(state.openInEditor).not.toHaveBeenCalled();
  });
  it("executes advertised file/reveal/editor actions only on the server", async () => {
    const menu = useFileContextMenu();
    expect(menu.buildItems(BASE_TARGET).map((item) => item.id)).toEqual([
      "open",
      "reveal-in-folder",
      "open-with",
    ]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("reveal-in-folder", BASE_TARGET);
    await menu.activate("editor:cursor", BASE_TARGET);
    expect(state.openInEditor.mock.calls).toEqual([
      [{ cwd: "/workspace/project/src/index.ts", editor: "file-manager" }],
      [{ cwd: "/workspace/project/src/index.ts", editor: "file-manager", reveal: true }],
      [{ cwd: "/workspace/project/src/index.ts", editor: "cursor" }],
    ]);
  });
  it("refuses unadvertised editors and invalid file targets before an RPC", async () => {
    const menu = useFileContextMenu();
    await menu.activate("editor:vscode", BASE_TARGET);
    await menu.activate("editor:cursor", { ...BASE_TARGET, filePath: "../outside.ts" });
    expect(state.openInEditor).not.toHaveBeenCalled();
  });
});
