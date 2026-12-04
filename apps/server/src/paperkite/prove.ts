import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeWS from "@effect/platform-node/NodeWS";
import {
  CommandId,
  PaperkiteEnvironmentHttpApi as EnvironmentHttpApi,
  ORCHESTRATION_PROTOCOL_VERSION,
  ProjectId,
  ThreadId,
  WsRpcGroup,
  WS_METHODS,
} from "@t3tools/contracts/single-server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { RuntimeStatus } from "@paperkite/contracts/runtime";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Schema from "effect/Schema";
import { Socket } from "effect/socket";
import * as Stream from "effect/Stream";
import * as Isolation from "./integration/Isolation.ts";

class ProofFailure extends Schema.TaggedError<ProofFailure>()("ProofFailure", {
  stage: Schema.String,
}) {
  override get message(): string {
    return `Paperkite proof failed at ${this.stage}.`;
  }
}
const check = (condition: boolean, stage: string) =>
  condition ? Effect.void : Effect.fail(new ProofFailure({ stage }));

const decodeStartedThread = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ threadId: ThreadId })),
);

const isProductDisabled = Schema.is(Schema.Struct({ reason: Schema.Literal("feature-disabled") }));
const prove = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const executable = yield* HostProcess.ExecutablePath;
  const inherited = yield* HostProcess.Environment;
  const root = yield* Config.String("PAPERKITE_ROOT");
  yield* fs.makeDirectory(path.join(root, ".local"), { recursive: true });
  const parent = yield* fs.makeTempDirectoryScoped({
    directory: path.join(root, ".local"),
    prefix: "proof-",
  });
  const homeA = path.join(parent, "a");
  const homeB = path.join(parent, "b");
  yield* Isolation.resolve(root, homeA);
  const retiredCloudState = [
    ["cloud-linked-user-id", "paperkite-proof-retained-account"],
    ["cloud-relay-url", "http://127.0.0.1:1"],
    ["cloud-relay-environment-credential", "paperkite-proof-not-a-real-credential"],
    ["cloud-cli-desired-link", "1"],
    ["cloud-publish-agent-activity", "1"],
  ] as const;
  for (const home of [homeA, homeB]) {
    const secrets = path.join(home, "userdata", "secrets");
    yield* fs.makeDirectory(secrets, { recursive: true });
    for (const [name, value] of retiredCloudState) {
      yield* fs.writeFileString(path.join(secrets, `${name}.bin`), value);
    }
  }
  const command = (file: string, args: ReadonlyArray<string>, home: string) =>
    ChildProcess.make(file, args, {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
      extendEnv: false,
      env: {
        PATH: inherited.PATH,
        HOME: inherited.HOME,
        PAPERKITE_ROOT: root,
        PAPERKITE_NODE: executable,
        T3CODE_HOME: home,
        T3CODE_CLI_PATH: path.join(root, "tooling/paperkite"),
      },
    });
  const run = Effect.fn("Paperkite.proof.command")(function* (
    file: string,
    args: ReadonlyArray<string>,
    home: string,
    expectedExitCode = 0,
  ) {
    const child = yield* spawner.spawn(command(file, args, home));
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.runForEach((line) => Console.error(line)),
      Effect.forkScoped,
    );
    const [output, code] = yield* Effect.all(
      [
        child.stdout.pipe(
          Stream.decodeText(),
          Stream.runFold(
            () => "",
            (all, next) => all + next,
          ),
        ),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );
    yield* check(
      code === expectedExitCode,
      `command failed: ${file} ${args[0] ?? ""} (exit ${code}, expected ${expectedExitCode})`,
    );
    return output.trim();
  });
  const cli = (args: ReadonlyArray<string>, home = homeA) =>
    run(path.join(root, "tooling/paperkite"), [...args, "--base-dir", home], home);
  const launch = Effect.fn("Paperkite.proof.launch")(function* (
    home: string,
    profile: "proof" | "native",
  ) {
    const ready = yield* Deferred.make<string>();
    const child = yield* spawner.spawn(
      command(
        executable,
        [
          path.join(root, ".build/t3/apps/server/src/paperkite/main.ts"),
          "--root",
          root,
          "--home",
          home,
          "--port",
          "0",
          "--profile",
          profile,
          "--static-dir",
          path.join(root, ".build/t3/apps/web/dist"),
        ],
        home,
      ),
    );
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.runForEach((line) => Console.error(line)),
      Effect.forkScoped,
    );
    yield* child.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        line.startsWith("Connection string: ")
          ? Deferred.succeed(ready, line.slice("Connection string: ".length))
          : Console.log(line),
      ),
      Effect.forkScoped,
    );
    return yield* Effect.raceFirst(
      Deferred.await(ready),
      child.exitCode.pipe(
        Effect.flatMap((code) =>
          Effect.fail(new ProofFailure({ stage: `server exited before readiness (${code})` })),
        ),
      ),
    );
  });
  const originA = yield* launch(homeA, "proof");
  const originB = yield* launch(homeB, "native");
  yield* check(originA !== originB, "independent listeners");
  const headers = {};
  const response = (origin: string) =>
    HttpClient.execute(HttpClientRequest.get(`${origin}/api/paperkite/runtime`));
  for (const origin of [originA, originB]) {
    const result = yield* response(origin);
    yield* check(
      result.status === 200 && result.headers["set-cookie"] === undefined,
      "public runtime without cookies or credentials",
    );
    const blocked = yield* HttpClient.execute(
      HttpClientRequest.get(`${origin}/api/paperkite/runtime`).pipe(
        HttpClientRequest.setHeader("origin", "https://foreign.example.test"),
      ),
    );
    yield* check(
      blocked.status === 403 && blocked.headers["access-control-allow-origin"] === undefined,
      "foreign browser origin refused",
    );
    const socket = yield* HttpClient.execute(
      HttpClientRequest.get(
        `${origin}/ws?orchestrationProtocol=${ORCHESTRATION_PROTOCOL_VERSION}`,
      ).pipe(HttpClientRequest.setHeader("origin", "null")),
    );
    yield* check(socket.status === 403, "sandboxed browser websocket refused");
  }
  const nativeStatus = yield* response(originB).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(RuntimeStatus)),
  );
  yield* check(
    nativeStatus.profile === "native" &&
      nativeStatus.capabilities.threadSettlement &&
      !nativeStatus.capabilities.pullRequests,
    "native profile starts without PR services and retains settlement",
  );
  const status = yield* response(originA).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(RuntimeStatus)),
  );
  yield* check(
    status.application === "paperkite" &&
      status.profile === "proof" &&
      status.capabilities.threadSettlement &&
      !status.capabilities.pullRequests &&
      !status.capabilities.git,
    "owned runtime status",
  );
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        Socket.layerWebSocket(
          `${originA.replace(/^http/, "ws")}/ws?orchestrationProtocol=${ORCHESTRATION_PROTOCOL_VERSION}`,
        ),
      ),
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(NodeWS.layerWebSocketConstructor),
    ),
  );
  const rpc = yield* RpcClient.make(WsRpcGroup).pipe(Effect.provideContext(protocol));
  const config = yield* rpc["server.getConfig"]({});
  yield* check(
    config.auth.policy === "unsafe-no-auth" &&
      config.auth.bootstrapMethods.length === 0 &&
      config.auth.sessionMethods.length === 0 &&
      config.environment.capabilities.accessTokenRenewal === false &&
      config.environment.capabilities.mcpHostedApproval === false &&
      config.environment.capabilities.threadSettlement === true &&
      config.environment.capabilities.threadAutoSettlement === true &&
      config.environment.capabilities.git === false &&
      config.environment.capabilities.github === false &&
      config.environment.capabilities.sourceControl === false &&
      config.environment.capabilities.issues === false &&
      config.environment.capabilities.pairing === false &&
      config.environment.capabilities.additionalEnvironments === false &&
      config.environment.capabilities.peerLinks === false &&
      config.environment.capabilities.vcsBranchStatus === false &&
      config.environment.capabilities.pullRequests === false &&
      config.environment.capabilities.pullRequestChecks === false &&
      config.environment.capabilities.linkedThreadRefreshes === false &&
      config.environment.capabilities.agentActivityPublishing === false &&
      config.environment.capabilities.peerLinks === false &&
      config.environment.capabilities.linkThreadStream === false &&
      config.environment.capabilities.threadPullRequests === false &&
      config.environment.capabilities.threadPullRequestWatch === false &&
      config.environment.capabilities.threadPullRequestLinking === false &&
      config.environment.capabilities.pullRequestStackActions === false,
    "native availability descriptor",
  );
  const unsupportedSettings = yield* rpc["server.updateSettings"]({
    patch: {
      sourceControlHosts: { github: { tokens: { "github.com": "fixture-retired-token" } } },
    },
  }).pipe(Effect.result);
  yield* check(
    unsupportedSettings._tag === "Failure" &&
      unsupportedSettings.failure._tag === "ServerSettingsError" &&
      unsupportedSettings.failure.operation === "normalize",
    "unsupported host credentials rejected before storage",
  );
  const publicSettings = yield* rpc["server.getSettings"]({});
  yield* check(
    !Object.hasOwn(publicSettings.sourceControlHosts, "github"),
    "unsupported host credentials absent from public settings",
  );
  yield* Console.log("Paperkite proof: unsupported host settings rejected");
  const api = yield* HttpApiClient.make(EnvironmentHttpApi, { baseUrl: originA });
  yield* check(
    typeof config.scratchWorkspaceRoot === "string",
    "No project stays available without a Git probe",
  );
  const workspace = path.join(parent, "workspace");
  yield* fs.makeDirectory(workspace);
  yield* fs.writeFileString(
    path.join(workspace, "README.md"),
    "Isolated Paperkite replay proof.\n",
  );
  const created = yield* api.projects.mutate({
    headers,
    payload: {
      type: "project.create",
      commandId: CommandId.make("paperkite-proof-project"),
      projectId: ProjectId.make("paperkite-proof-project"),
      title: "Paperkite proof",
      workspaceRoot: workspace,
    },
  });
  yield* fs.writeFileString(path.join(workspace, ".ignore"), "hidden.txt\n");
  for (const relativePath of ["visible.txt", "hidden.txt"]) {
    yield* rpc["projects.writeFile"]({ cwd: workspace, relativePath, contents: "folder-proof\n" });
  }
  const folderMatches = yield* rpc["projects.searchContents"]({
    cwd: workspace,
    query: "folder-proof",
    limit: 10,
    caseSensitive: true,
    wholeWord: false,
    useRegex: false,
  });
  yield* check(
    folderMatches.matches.length === 1 &&
      folderMatches.matches[0]?.path === "visible.txt" &&
      !(yield* fs.exists(path.join(workspace, ".git"))),
    "folder writes and search do not require a repository",
  );
  yield* Console.log("Paperkite proof: folder writes and search use only .ignore");
  // The test harness creates a repository only to check that replay never creates hidden refs.
  yield* run("git", ["-C", workspace, "init", "--quiet", "--initial-branch=main"], homeA);
  for (const [method, route] of [
    ["GET", "/api/auth/session"],
    ["POST", "/api/auth/browser-session"],
    ["POST", "/api/auth/websocket-ticket"],
    ["POST", "/api/auth/websocket-ticket/rpc"],
    ["POST", "/api/auth/clients/revoke"],
    ["POST", "/oauth/token"],
    ["GET", "/oauth/mcp/authorize"],
    ["POST", "/oauth/mcp/approval"],
    ["POST", "/oauth/mcp/token"],
    ["GET", "/.well-known/oauth-authorization-server"],
    ["GET", "/.well-known/oauth-protected-resource/mcp"],
    ["POST", "/api/auth/pairing-token"],
    ["POST", "/api/auth/pairing-links/revoke"],
    ["POST", "/api/auth/connect-devices/approve"],
    ["POST", "/api/auth/connect-devices/revoke"],
    ["POST", "/api/connect/link-proof"],
    ["POST", "/api/connect/relay-config"],
    ["GET", "/api/connect/link-state"],
    ["POST", "/api/connect/reachability"],
    ["POST", "/api/connect/unlink"],
    ["POST", "/api/connect/preferences"],
    ["POST", "/api/connect/live-activity-preference"],
    ["POST", "/api/t3-connect/health"],
    ["POST", "/api/t3-connect/mint-credential"],
    ["POST", "/api/peer-link/client-pairing"],
  ] as const) {
    for (const origin of [originA, originB]) {
      const request = method === "GET" ? HttpClientRequest.get : HttpClientRequest.post;
      const result = yield* HttpClient.execute(
        request(`${origin}${route}`).pipe(HttpClientRequest.setHeaders(headers)),
      );
      yield* check(result.status === 404, `retired HTTP route absent: ${method} ${route}`);
    }
  }
  yield* Console.log("Paperkite proof: HTTP admission verified");
  for (const tag of [
    "peerLinks.list",
    "peerLinks.names",
    "peerLinks.link",
    "peerLinks.unlink",
    "peerLinks.answerRequest",
    "peerLinks.subscribeThread",
    "peerLinks.threadHistoryPage",
    "peerLinks.threadItem",
    "peerLinks.pairClient",
    "peerLinks.pairLink",
    "cloud.getRelayClientStatus",
    "cloud.installRelayClient",
    WS_METHODS.guestShareCreate,
  ])
    yield* check(!WsRpcGroup.requests.has(tag), `removed RPC absent: ${tag}`);
  yield* Console.log("Paperkite proof: peer and relay RPCs absent from product contract");
  for (const tag of [
    "vcs.refreshStatus",
    "vcs.createWorktree",
    "vcs.removeWorktree",
    "git.runStackedAction",
    "sourceControl.signInStart",
    "sourceControl.publishRepository",
    "issues.detail",
    "issueTrackers.list",
    "issueTrackers.connect",
    "pullRequests.preview",
    "projectClone.start",
    "workspace.taskFolder",
    "server.discoverSourceControl",
    "server.prepareTriage",
    "orchestration.getTurnDiff",
  ])
    yield* check(!WsRpcGroup.requests.has(tag), `removed RPC absent: ${tag}`);
  yield* Console.log("Paperkite proof: Git/forge/issue methods absent from product contract");
  yield* run(
    path.join(root, "tooling/paperkite"),
    ["auth", "pairing", "create", "--json", "--base-dir", homeA],
    homeA,
    1,
  );
  yield* Console.log("Paperkite proof: CLI admission verified");
  const prRef = { projectId: created.id, repository: "fixture/fixture", number: 123 };
  const prHttp = yield* HttpClient.execute(
    HttpClientRequest.post(`${originA}/api/pull-requests/diff`).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyJsonUnsafe(prRef),
    ),
  );
  const prHttpError = yield* prHttp.json;
  yield* check(
    prHttp.status === 503 && isProductDisabled(prHttpError),
    "direct PR HTTP request explicitly unavailable",
  );
  const started = yield* cli([
    "thread",
    "start",
    workspace,
    "Respond with exactly: first fixture turn complete",
    "--title",
    "Paperkite proof",
    "--provider",
    "devReplay",
    "--model",
    "multi-turn",
    "--wait",
    "--json",
  ]);
  const { threadId } = yield* decodeStartedThread(started);
  yield* cli([
    "thread",
    "send",
    threadId,
    "Respond with exactly: second fixture turn complete",
    "--wait",
    "--json",
  ]);
  const snapshot = () => rpc["orchestration.getThreadProjection"]({ threadId });
  const before = yield* snapshot();
  yield* check(
    before.thread.projectId === created.id &&
      before.messages.some(
        (message) =>
          message.role === "assistant" && message.text.includes("first fixture turn complete"),
      ),
    "native replay turn persisted",
  );
  yield* check(
    before.runs.length === 2 &&
      before.runs.every((run) => run.status === "completed") &&
      before.checkpoints.length > 0 &&
      before.checkpoints.every(
        (checkpoint) => checkpoint.status === "missing" && checkpoint.files.length === 0,
      ),
    "native replay completes without Git snapshots",
  );
  const refs = yield* run("git", ["-C", workspace, "for-each-ref", "refs/t3"], homeA);
  yield* check(refs.trim() === "", "chat creates no hidden Git refs");
  yield* rpc["orchestration.dispatchCommand"]({
    type: "thread.settle",
    commandId: CommandId.make("paperkite-proof-settle"),
    threadId,
  });
  const settled = yield* snapshot();
  yield* check(
    settled.thread.settledOverride === "settled" && settled.thread.settledAt !== null,
    "ordinary-folder replay thread settles through the product RPC",
  );
  const prLink = yield* rpc["orchestration.dispatchCommand"]({
    type: "thread.pull-request.link",
    commandId: CommandId.make("paperkite-proof-pr-link"),
    threadId,
    host: "github.com",
    repository: "fixture/fixture",
    number: 123,
    source: "manual",
    url: "https://github.com/fixture/fixture/pull/123",
  }).pipe(Effect.exit);
  yield* check(
    Exit.isFailure(prLink) && Cause.pretty(prLink.cause).includes("pullRequests"),
    "direct PR linking command unavailable",
  );
  const after = yield* snapshot();
  yield* check(
    after.thread.settledOverride === "settled" &&
      DateTime.formatIso(settled.thread.updatedAt) === DateTime.formatIso(after.thread.updatedAt),
    "rejected PR command leaves the settled thread unchanged",
  );
  yield* rpc["orchestration.dispatchCommand"]({
    type: "thread.unsettle",
    commandId: CommandId.make("paperkite-proof-unsettle"),
    threadId,
    reason: "user",
  });
  const resumed = yield* snapshot();
  yield* check(
    resumed.thread.settledOverride === "active" && resumed.thread.settledAt === null,
    "ordinary-folder replay thread can be reopened",
  );
  const sideId = ThreadId.make("paperkite-proof-side-chat");
  yield* rpc["orchestration.dispatchCommand"]({
    type: "thread.fork",
    commandId: CommandId.make("paperkite-proof-fork"),
    createdBy: "user",
    creationSource: "web",
    sourceThreadId: threadId,
    targetThreadId: sideId,
    sourcePoint: { type: "latest_stable" },
    sideChat: true,
  });
  const side = yield* rpc["orchestration.getThreadProjection"]({ threadId: sideId });
  yield* check(
    side.thread.lineage.sideChat === true && side.thread.lineage.parentThreadId === threadId,
    "native side-chat lineage",
  );
  for (const home of [homeA, homeB]) {
    for (const [name, value] of retiredCloudState) {
      yield* check(
        (yield* fs.readFileString(path.join(home, "userdata", "secrets", `${name}.bin`))) === value,
        "retired Cloud state is neither consumed nor cleaned up",
      );
    }
  }
  yield* Console.log({
    isolatedInstances: 2,
    retiredCloudStatePreserved: true,
    authentication: "none",
    browserOriginIsolation: true,
    nativeReplay: true,
    completedRunsWithoutSnapshots: before.runs.length,
    hiddenGitRefs: 0,
    gitApiAbsent: true,
    pairingRejected: true,
    additionalEnvironmentsRejected: true,
    settlementAndReopen: true,
    prRejectedWithoutMutation: true,
    nativeSideChat: true,
  });
});

if (import.meta.main) {
  prove.pipe(
    Effect.timeoutOrElse({
      duration: "60 seconds",
      orElse: () => Effect.fail(new ProofFailure({ stage: "execution deadline" })),
    }),
    Effect.scoped,
    Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer)),
    NodeRuntime.runMain,
  );
}
