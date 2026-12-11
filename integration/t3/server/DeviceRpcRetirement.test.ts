import { expect, it } from "@effect/vitest";
import {
  DeviceListInput,
  DeviceOpenInput,
  PaperkiteRpcClientSignals,
  RpcFeatureAvailability,
  WsRpcGroup as NativeWsRpcGroup,
} from "@t3tools/contracts";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/single-server";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Rpc from "effect/rpc/Rpc";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import type * as RpcMessage from "effect/rpc/RpcMessage";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";

// Native DeviceService owns local, SSH, EAS and Simlock host construction. These
// exact native service keys are guarded, not reintroduced as product services.
const retiredResourceKeys = new Set(["t3/device/DeviceService", "t3/device/DeviceHost"]);
const decodeDeviceOpen = Schema.decodeEffect(DeviceOpenInput);
const decodeDeviceList = Schema.decodeEffect(DeviceListInput);

it.effect(
  "rejects authentic retired device requests in native dispatch before resource acquisition",
  () =>
    Effect.gen(function* () {
      const resourceLookups: Array<string> = [];
      const dispatchLookups: Array<string> = [];
      class ObservedServices extends Map<string, unknown> {
        override get(key: string) {
          dispatchLookups.push(key);
          if (retiredResourceKeys.has(key)) {
            resourceLookups.push(key);
            throw new Error(`Retired resource acquisition: ${key}`);
          }
          return super.get(key);
        }
      }
      let coreCalls = 0;
      let middlewareCalls = 0;
      const unexpectedCalls: Array<string> = [];
      // Only the activity control has an implementation. Every other supported
      // handler fails closed; none supplies a device service or a success fallback.
      const handlers = {
        ...(Object.fromEntries(
          Array.from(WsRpcGroup.requests.keys(), (tag) => [
            tag,
            () =>
              Effect.suspend(() => {
                unexpectedCalls.push(tag);
                return Effect.die(`Unexpected supported handler: ${tag}`);
              }),
          ]),
        ) as Record<RpcGroup.Rpcs<typeof WsRpcGroup>["_tag"], () => Effect.Effect<never>>),
        [WS_METHODS.serverReportClientActivity]: () =>
          Effect.sync(() => {
            coreCalls++;
          }),
      };
      const handlerContext = yield* WsRpcGroup.toHandlers(handlers);
      const context = Context.merge(yield* Effect.context<never>(), handlerContext).pipe(
        Context.add(PaperkiteRpcClientSignals, (effect) => {
          middlewareCalls++;
          return effect;
        }),
        Context.add(RpcFeatureAvailability, (effect) => effect),
      );
      const responses = yield* Effect.acquireRelease(
        Queue.unbounded<RpcMessage.FromServerEncoded>(),
        Queue.shutdown,
      );
      const disconnects = yield* Effect.acquireRelease(Queue.unbounded<number>(), Queue.shutdown);
      const ready = yield* Deferred.make<Parameters<RpcServer.Protocol["Service"]["run"]>[0]>();
      const json = RpcSerialization.json.makeUnsafe();
      const protocol = yield* RpcServer.Protocol.make((writeRequest) =>
        Deferred.succeed(ready, writeRequest).pipe(
          Effect.as({
            disconnects,
            send: (_clientId: number, response: RpcMessage.FromServerEncoded) =>
              Queue.offer(responses, response).pipe(Effect.asVoid),
            end: () => Effect.void,
            clientIds: Effect.succeed(new Set([0])),
            initialMessage: Effect.succeedNone,
            supportsAck: false,
            supportsTransferables: false,
            supportsSpanPropagation: false,
            supportsNotifications: false,
            codecFor: RpcSerialization.json.codecFor,
          }),
        ),
      );
      const guarded = Context.makeUnsafe<
        | Rpc.ToHandler<RpcGroup.Rpcs<typeof WsRpcGroup>>
        | Rpc.Middleware<RpcGroup.Rpcs<typeof WsRpcGroup>>
        | RpcServer.Protocol
        | Scope.Scope
      >(new ObservedServices(Context.add(context, RpcServer.Protocol, protocol).mapUnsafe));
      yield* RpcServer.make(WsRpcGroup).pipe(
        Effect.updateContext((_live: Context.Context<Scope.Scope>) => guarded),
        Effect.forkScoped,
      );
      const write = yield* Deferred.await(ready);
      const roundTrip = Effect.fn("DeviceRpcRetirement.roundTrip")(function* (
        id: string,
        tag: string,
        payload: unknown,
      ) {
        const encoded = json.encode({ _tag: "Request", id, tag, payload, headers: [] });
        expect(encoded).toBeTypeOf("string");
        const [request] = json.decode(encoded!);
        yield* write(0, request as RpcMessage.FromClientEncoded);
        const response = yield* Queue.take(responses);
        return json.decode(json.encode(response)!)[0];
      });
      const payload = {
        threadId: "thread:retired-device-dispatch",
        hostId: "fixture-ssh-host",
        deviceId: "fixture-ios-device",
        platform: "ios",
        boot: true,
      } as const;
      const nativeOpen = NativeWsRpcGroup.requests.get("device.open");
      expect(nativeOpen).toBeDefined();
      expect(nativeOpen!.payloadSchema).toBe(DeviceOpenInput);
      expect(yield* decodeDeviceOpen(payload)).toEqual(payload);
      const listPayload = { inspectOnly: false, retryHostId: "fixture-simlock-host" };
      expect(NativeWsRpcGroup.requests.get("device.list")!.payloadSchema).toBe(DeviceListInput);
      expect(yield* decodeDeviceList(listPayload)).toEqual(listPayload);
      for (const [id, tag, body] of [
        ["retired-open", "device.open", payload],
        ["retired-list", "device.list", listPayload],
      ] as const) {
        expect(yield* roundTrip(id, tag, body)).toEqual({
          _tag: "Exit",
          requestId: id,
          exit: {
            _tag: "Failure",
            cause: [{ _tag: "Die", defect: `Unknown request tag: ${tag}` }],
          },
        });
        expect(coreCalls).toBe(0);
        expect(middlewareCalls).toBe(0);
        expect(unexpectedCalls).toEqual([]);
        expect(resourceLookups).toEqual([]);
      }
      // The same server, writer, codec, handler context and client dispatch a real
      // supported method, distinguishing unknown-method refusal from a dead seam.
      expect(
        yield* roundTrip("core-activity", WS_METHODS.serverReportClientActivity, {
          clientId: "fixture-client",
          clientKind: "web",
          visible: true,
          focused: true,
          recentlyInteracted: true,
          scopes: [],
          observedAt: "2026-12-01T00:00:00.000Z",
        }),
      ).toEqual({
        _tag: "Exit",
        requestId: "core-activity",
        exit: { _tag: "Success", value: null },
      });
      expect(coreCalls).toBe(1);
      expect(middlewareCalls).toBe(1);
      expect(unexpectedCalls).toEqual([]);
      expect(resourceLookups).toEqual([]);
      expect(dispatchLookups).toContain(
        WsRpcGroup.requests.get(WS_METHODS.serverReportClientActivity)!.key,
      );
      // Check observer sensitivity without constructing any retired service.
      for (const key of retiredResourceKeys) {
        expect(() => Context.getUnsafe(guarded, Context.Service<never, never>(key))).toThrow(
          `Retired resource acquisition: ${key}`,
        );
      }
      expect(resourceLookups).toEqual([...retiredResourceKeys]);
    }).pipe(Effect.scoped),
);
