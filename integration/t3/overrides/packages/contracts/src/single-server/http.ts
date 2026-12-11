import * as Schema from "effect/Schema";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as Native from "../environmentHttp.ts";
import {
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
} from "../environment.ts";
import { ThreadId } from "../baseSchemas.ts";
import { ServerInfo } from "./server.ts";
import {
  OrchestrationV2ShellHttpSnapshot,
  OrchestrationV2ShellResumable,
  OrchestrationV2ThreadBoundedSnapshot,
  OrchestrationV2ThreadDetailSnapshot,
  OrchestrationV2ThreadHistoryPage,
  OrchestrationV2ThreadTranscript,
} from "./orchestration.ts";

export {
  EnvironmentRequestInvalidReason,
  EnvironmentAuthInvalidReason,
  EnvironmentOperationForbiddenReason,
  EnvironmentInternalErrorReason,
  EnvironmentRequestInvalidError,
  EnvironmentAuthInvalidError,
  EnvironmentScopeRequiredError,
  EnvironmentOperationForbiddenError,
  EnvironmentInternalError,
  EnvironmentResourceNotFoundReason,
  EnvironmentResourceNotFoundError,
  EnvironmentHttpCommonError,
  EnvironmentHttpBadRequestError,
  EnvironmentHttpUnauthorizedError,
  EnvironmentHttpForbiddenError,
  EnvironmentHttpInternalServerError,
  EnvironmentHttpConflictError,
  EnvironmentOrchestrationShellSnapshotQuery,
  EnvironmentOrchestrationThreadBoundedSnapshotQuery,
  EnvironmentOrchestrationThreadHistoryQuery,
  EnvironmentVoiceBodyLimit,
} from "../environmentHttp.ts";

const protocolHeaders = Schema.Struct({
  authorization: Schema.optionalKey(Schema.String),
  dpop: Schema.optionalKey(Schema.String),
  [ORCHESTRATION_PROTOCOL_HEADER]: Schema.Literal(ORCHESTRATION_PROTOCOL_VERSION_TEXT),
});
const threadParams = Schema.Struct({ threadId: ThreadId });
const snapshotErrors = [
  Native.EnvironmentScopeRequiredError,
  Native.EnvironmentInternalError,
] as const;
const threadErrors = [...snapshotErrors, Native.EnvironmentResourceNotFoundError] as const;
const historyErrors = [Native.EnvironmentRequestInvalidError, ...threadErrors] as const;

const metadata = HttpApiGroup.make("metadata").add(
  HttpApiEndpoint.get("descriptor", "/.well-known/t3/environment", { success: ServerInfo }),
);

const orchestration = HttpApiGroup.make("orchestration")
  .add(
    HttpApiEndpoint.get("shellSnapshot", "/api/orchestration/shell", {
      headers: protocolHeaders,
      query: Native.EnvironmentOrchestrationShellSnapshotQuery,
      success: [OrchestrationV2ShellHttpSnapshot, OrchestrationV2ShellResumable],
      error: snapshotErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("threadSnapshot", "/api/orchestration/threads/:threadId", {
      headers: protocolHeaders,
      params: threadParams,
      success: OrchestrationV2ThreadDetailSnapshot,
      error: threadErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("threadTranscript", "/api/orchestration/threads/:threadId/transcript", {
      headers: protocolHeaders,
      params: threadParams,
      success: OrchestrationV2ThreadTranscript,
      error: historyErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("threadBoundedSnapshot", "/api/orchestration/threads/:threadId/bounded", {
      headers: protocolHeaders,
      params: threadParams,
      query: Native.EnvironmentOrchestrationThreadBoundedSnapshotQuery,
      success: OrchestrationV2ThreadBoundedSnapshot,
      error: threadErrors,
    }),
  )
  .add(
    HttpApiEndpoint.get("threadHistoryPage", "/api/orchestration/threads/:threadId/history", {
      headers: protocolHeaders,
      params: threadParams,
      query: Native.EnvironmentOrchestrationThreadHistoryQuery,
      success: OrchestrationV2ThreadHistoryPage,
      error: historyErrors,
    }),
  );

export class PaperkiteEnvironmentHttpApi extends HttpApi.make("environment").add(
  metadata,
  orchestration,
  Native.PaperkiteEnvironmentHttpApi.groups.pullRequests,
  Native.PaperkiteEnvironmentHttpApi.groups.projects,
  Native.PaperkiteEnvironmentHttpApi.groups.voice,
  Native.PaperkiteEnvironmentHttpApi.groups.webhooks,
) {}
