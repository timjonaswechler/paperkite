import {
  CommandId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2DispatchCommandError,
  ThreadId,
} from "@t3tools/contracts/single-server";
import type {
  AtomCommand,
  AtomCommandOptions,
} from "@t3tools/client-runtime/single-server/state/runtime";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { assert, expect, it, vi } from "vite-plus/test";
import { singleServerCommandFixture } from "../../test/singleServerCommandFixture";
import { archiveThread } from "./operations";

const state = vi.hoisted(() => ({
  rpc: null as Awaited<ReturnType<typeof singleServerCommandFixture>> | null,
}));
vi.mock("./use-atom-command", async () => {
  const { runAtomCommand } = await import("@t3tools/client-runtime/single-server/state/runtime");
  return {
    useAtomCommand:
      <I, A, E>(command: AtomCommand<I, A, E>, options?: AtomCommandOptions) =>
      (input: I) =>
        runAtomCommand(state.rpc!.registry, command, input, options),
  };
});
import { useOrchestrationCommand } from "./use-orchestration-command";

const target = { threadId: ThreadId.make("thread-1") };
const command: AtomCommand<typeof target, { sequence: number }, unknown> = {
  label: "archive thread",
  run: (_registry, input) =>
    state.rpc!.run(archiveThread({ ...input, commandId: CommandId.make("archive-command") })),
};

it("preserves a real server rejection instead of manufacturing an environment grant", async () => {
  const denied = new OrchestrationV2DispatchCommandError({
    commandId: CommandId.make("archive-command"),
    commandType: "thread.archive",
    message: "Managed policy denied the command",
  });
  const dispatch = vi.fn(() => Effect.fail(denied));
  await using rpc = await singleServerCommandFixture({
    [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: dispatch,
  });
  state.rpc = rpc;
  const mutate = useOrchestrationCommand(command, { reportFailure: false });
  const result = await mutate(target);
  assert(result._tag === "Failure");
  expect(Cause.squash(result.cause)).toBe(denied);
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({
    type: "thread.archive",
    commandId: "archive-command",
    threadId: "thread-1",
  });
});

it("keeps an accepted receipt but does not dispatch a later mutation after disconnect", async () => {
  const receipt = Promise.withResolvers<{ sequence: number }>();
  const started = Promise.withResolvers<void>();
  const dispatch = vi.fn(() =>
    Effect.promise(() => {
      started.resolve();
      return receipt.promise;
    }),
  );
  await using rpc = await singleServerCommandFixture({
    [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: dispatch,
  });
  state.rpc = rpc;
  const mutate = useOrchestrationCommand(command, { reportFailure: false });
  const pending = mutate(target);
  await started.promise;
  await rpc.disconnect();
  receipt.resolve({ sequence: 7 });
  expect(await pending).toMatchObject({ _tag: "Success", value: { sequence: 7 } });
  const later = await mutate(target);
  assert(later._tag === "Failure");
  expect(Cause.squash(later.cause)).toMatchObject({ _tag: "ServerRpcUnavailableError" });
  expect(dispatch).toHaveBeenCalledTimes(1);
});
