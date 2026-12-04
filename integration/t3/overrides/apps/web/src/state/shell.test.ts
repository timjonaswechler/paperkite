import type { ConnectionState } from "@t3tools/client-runtime/single-server/connection";
import {
  EMPTY_SHELL_STATE,
  type ShellState,
} from "@t3tools/client-runtime/single-server/state/shell";
import * as Option from "effect/Option";
import { AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { serverConnection } from "../connection/catalog";
import { serverUnreachableAtom } from "./presentation";
import { defaultProjectFallbackReadyAtom } from "./projects";
import {
  serverShell,
  serverProjectSnapshotReadyAtom,
  serverShellBootstrappedAtom,
  serverShellReadyAtom,
} from "./shell";

function shellState(status: ShellState["status"], hasSnapshot = status !== "empty"): ShellState {
  return {
    ...EMPTY_SHELL_STATE,
    status,
    snapshot: hasSnapshot
      ? Option.some({
          schemaVersion: 1,
          snapshotSequence: 1,
          projects: [],
          threads: [],
          archivedThreads: [],
        })
      : Option.none(),
  };
}
function connection(phase: ConnectionState["phase"], attempt = 0): ConnectionState {
  return {
    desired: true,
    phase,
    stage: null,
    network: "online",
    attempt,
    generation: 1,
    lastFailure: null,
    retryAt: null,
  };
}
function read(shell: ShellState, state: ConnectionState, key: string | null = "saved-project") {
  const registry = AtomRegistry.make({
    initialValues: [
      [serverShell.stateValueAtom, shell],
      [serverShell.statusAtom, shell.status],
      [serverConnection.stateValueAtom, state],
    ],
  });
  try {
    return {
      snapshot: registry.get(serverProjectSnapshotReadyAtom),
      bootstrapped: registry.get(serverShellBootstrappedAtom),
      ready: registry.get(serverShellReadyAtom),
      unreachable: registry.get(serverUnreachableAtom),
      fallback: registry.get(defaultProjectFallbackReadyAtom(key)),
    };
  } finally {
    registry.dispose();
  }
}

describe("single-server project snapshot readiness", () => {
  it.each(["empty", "cached", "synchronizing"] as const)(
    "does not treat %s as a live project snapshot",
    (status) => {
      const result = read(shellState(status), connection("connecting"));
      expect(result.snapshot).toBe(false);
      expect(result.fallback).toBe(false);
      expect(result.unreachable).toBe(false);
    },
  );
  it("requires a snapshot even when the status says live", () => {
    expect(read(shellState("live", false), connection("connected")).snapshot).toBe(false);
    expect(read(shellState("live"), connection("connected"))).toEqual({
      snapshot: true,
      bootstrapped: true,
      ready: true,
      unreachable: false,
      fallback: true,
    });
  });
  it("retains cached startup data without declaring it a live snapshot", () => {
    expect(read(shellState("cached"), connection("connecting"))).toEqual({
      snapshot: false,
      bootstrapped: true,
      ready: true,
      unreachable: false,
      fallback: false,
    });
  });
  it.each([
    ["connecting", 0, false],
    ["connected", 0, false],
    ["retrying", 1, false],
    ["retrying", 2, false],
    ["retrying", 3, true],
    ["offline", 0, true],
    ["blocked", 0, true],
  ] as const)(
    "settles an unavailable saved project only at %s attempt %s",
    (phase, attempt, expected) => {
      const result = read(shellState("empty"), connection(phase, attempt));
      expect(result.bootstrapped).toBe(expected);
      expect(result.ready).toBe(expected);
      expect(result.unreachable).toBe(expected);
      expect(result.fallback).toBe(expected);
    },
  );
  it("does not wait for a saved project when there is no preference", () => {
    expect(read(shellState("empty"), connection("connecting"), null).fallback).toBe(true);
  });
});
