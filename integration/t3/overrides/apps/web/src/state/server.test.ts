import { type KeybindingRule } from "@t3tools/contracts";
import { type ServerConfig } from "@t3tools/contracts/single-server";
import type { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import type { ServerCacheStore } from "@t3tools/client-runtime/single-server/platform/persistence";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { makeServerConfig } from "../../test/fakeServer";
import { resolveShortcutCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "./server";

const state = vi.hoisted(() => ({ config: null as Atom.Writable<ServerConfig | null> | null }));
vi.mock(import("@t3tools/client-runtime/single-server/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createServerAtoms: <R, E>(
      runtime: Atom.AtomRuntime<ServerConnection | ServerCacheStore | R, E>,
    ) => {
      const configValueAtom = Atom.make<ServerConfig | null>(null);
      state.config = configValueAtom;
      return { ...actual.createServerAtoms(runtime), configValueAtom };
    },
  };
});

function config(rules: readonly KeybindingRule[]) {
  return makeServerConfig({ keybindings: compileResolvedKeybindingsConfig(rules) });
}
function harness() {
  const registry = AtomRegistry.make();
  const unmount = registry.mount(primaryServerKeybindingsAtom);
  const source = state.config;
  if (source === null) throw new Error("Missing config source");
  registry.set(source, null);
  return {
    set: (value: ServerConfig | null) => registry.set(source, value),
    cmdN: () =>
      resolveShortcutCommand(
        { key: "n", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
        registry.get(primaryServerKeybindingsAtom),
        { platform: "MacIntel" },
      ),
    [Symbol.dispose]() {
      unmount();
      registry.dispose();
    },
  };
}

describe("single-server shortcut keybindings", () => {
  it("follows loading, edits and loss of config in one mounted consumer", () => {
    using h = harness();
    expect(h.cmdN()).toBe("chat.new");
    h.set(config([{ key: "mod+n", command: "chat.newLocal" }]));
    expect(h.cmdN()).toBe("chat.newLocal");
    h.set(config([{ key: "mod+n", command: "sidebar.toggle" }]));
    expect(h.cmdN()).toBe("sidebar.toggle");
    h.set(null);
    expect(h.cmdN()).toBe("chat.new");
    h.set(config([{ key: "mod+n", command: "chat.newWithoutProject" }]));
    expect(h.cmdN()).toBe("chat.newWithoutProject");
  });

  it("merges defaults without requiring a configured shortcut", () => {
    using h = harness();
    h.set(config([]));
    expect(h.cmdN()).toBe("chat.new");
    h.set(config([{ key: "mod+b", command: "sidebar.toggle" }]));
    expect(h.cmdN()).toBe("chat.new");
  });
});
