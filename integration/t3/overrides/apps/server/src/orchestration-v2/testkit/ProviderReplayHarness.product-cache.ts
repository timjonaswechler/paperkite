import type { ProviderReplayTranscript } from "@t3tools/contracts";
import type { OrchestratorV2ProviderReplayHarness as NativeCacheReplayHarness } from "./ProviderReplayHarness.ts";
import * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import * as ProviderSessionManager from "../ProviderSessionManager.ts";
import { withMcpCache } from "./ProviderReplayHarness.ts";

export { makeReplayServerConfig, replayWorkspace } from "./ProviderReplayHarness.ts";

export type OrchestratorV2ProviderReplayHarness<
  Transcript extends ProviderReplayTranscript = ProviderReplayTranscript,
  Error = never,
> = NativeCacheReplayHarness<Transcript, Error, McpProviderSessions.McpProviderSessions>;

export const { runOrchestratorV2ProviderReplayScenario, layerProviderReplay, layerWithRegistry } =
  withMcpCache({
    layer: McpProviderSessions.layer,
    lifecycle: ProviderSessionManager.mcpCacheLifecycle(McpProviderSessions.McpProviderSessions),
  });
