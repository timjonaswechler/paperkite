import type * as Contracts from "@t3tools/contracts";
import type * as Effect from "effect/Effect";
import * as McpProviderSessions from "./McpProviderSessions.ts";
import type * as McpProviderSessionsCore from "./McpProviderSessionsCore.ts";
import type { McpProviderSessionConfig } from "./mcpSession.ts";
import * as ProviderAdapter from "./ProviderAdapter.ts";

export type { McpProviderSessionConfig } from "./mcpSession.ts";
export type CommonMcpProviderSessionConfig = Omit<McpProviderSessionConfig, "environmentId">;

export interface AdapterProjectionLeaves {
  readonly context: unknown;
  readonly delegatedFrom: unknown;
  readonly workflowRun: unknown;
  readonly linkedSender: unknown;
  readonly remoteChild: unknown;
}
export interface NativeAdapterProjectionLeaves extends AdapterProjectionLeaves {
  readonly context: Contracts.OrchestrationMessageContext;
  readonly delegatedFrom: Contracts.OrchestrationV2DelegatedFrom;
  readonly workflowRun: Contracts.OrchestrationV2WorkflowOrigin;
  readonly linkedSender: Contracts.OrchestrationV2LinkedSender;
  readonly remoteChild: Contracts.OrchestrationV2RemoteTaskChild;
}
export type AppThread<P extends AdapterProjectionLeaves> = Omit<
  Contracts.OrchestrationV2AppThread,
  "delegatedFrom" | "workflowRun"
> & {
  readonly delegatedFrom?: P["delegatedFrom"] | undefined;
  readonly workflowRun?: P["workflowRun"] | undefined;
};
export type ConversationMessage<P extends AdapterProjectionLeaves> = Omit<
  Contracts.OrchestrationV2ConversationMessage,
  "context" | "linkedSender"
> & {
  readonly context?: P["context"] | undefined;
  readonly linkedSender?: P["linkedSender"] | undefined;
};
export type Subagent<P extends AdapterProjectionLeaves> = Omit<
  Contracts.OrchestrationV2Subagent,
  "remoteChild"
> & {
  readonly remoteChild?: P["remoteChild"] | undefined;
};
type ReprojectItem<Item, P extends AdapterProjectionLeaves> = Item extends {
  readonly type: "user_message";
}
  ? Omit<Item, "context" | "linkedSender"> & {
      readonly context?: P["context"] | undefined;
      readonly linkedSender?: P["linkedSender"] | undefined;
    }
  : Item extends { readonly type: "subagent" }
    ? Omit<Item, "remoteChild"> & { readonly remoteChild?: P["remoteChild"] | undefined }
    : Item extends { readonly type: "link_request" }
      ? never
      : Item;
export type TurnItem<P extends AdapterProjectionLeaves> = ReprojectItem<
  Contracts.OrchestrationV2TurnItem,
  P
>;
type ReprojectEvent<Event, P extends AdapterProjectionLeaves> = Event extends {
  readonly type: "app_thread.created";
}
  ? Omit<Event, "appThread"> & { readonly appThread: AppThread<P> }
  : Event extends { readonly type: "message.updated" }
    ? Omit<Event, "message"> & { readonly message: ConversationMessage<P> }
    : Event extends { readonly type: "subagent.updated" }
      ? Omit<Event, "subagent"> & { readonly subagent: Subagent<P> }
      : Event extends { readonly type: "turn_item.updated" }
        ? Omit<Event, "turnItem"> & { readonly turnItem: TurnItem<P> }
        : Event;
export type Event<P extends AdapterProjectionLeaves> = ReprojectEvent<
  ProviderAdapter.ProviderAdapterV2Event,
  P
>;
export interface Protocol<P extends AdapterProjectionLeaves>
  extends ProviderAdapter.ProviderAdapterV2Protocol {
  readonly appThread: AppThread<P>;
  readonly message: ConversationMessage<P>;
  readonly event: Event<P>;
}
export interface AdapterProtocol<
  P extends AdapterProjectionLeaves,
  C extends CommonMcpProviderSessionConfig = McpProviderSessionConfig,
  CacheR = McpProviderSessions.McpProviderSessions,
> {
  readonly mcpSessions: Effect.Effect<
    Effect.Success<ReturnType<typeof McpProviderSessionsCore.make<C>>>,
    never,
    CacheR
  >;
  readonly of: (
    service: ProviderAdapter.ProviderAdapterV2Service<Protocol<P>>,
  ) => ProviderAdapter.ProviderAdapterV2Service<Protocol<P>>;
}
export const nativeAdapterProtocol: AdapterProtocol<NativeAdapterProjectionLeaves> = {
  mcpSessions: McpProviderSessions.McpProviderSessions,
  of: (service) => {
    ProviderAdapter.ProviderAdapterV2.of(service);
    return service;
  },
};

export const nativeAdapterFactory = <Args extends ReadonlyArray<unknown>, E, R>(
  factory: (
    ...args: Args
  ) => import("effect/Effect").Effect<
    ProviderAdapter.ProviderAdapterV2Service<Protocol<NativeAdapterProjectionLeaves>>,
    E,
    R
  >,
): ((
  ...args: Args
) => import("effect/Effect").Effect<ProviderAdapter.ProviderAdapterV2Service, E, R>) => factory;
