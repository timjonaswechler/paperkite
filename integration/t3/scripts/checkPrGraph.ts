import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { build } from "esbuild";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { pnpmCommand } from "./pnpm.ts";
import { Command, Flag } from "effect/cli";

export class PullRequestGraphError extends Schema.TaggedError<PullRequestGraphError>()(
  "PullRequestGraphError",
  { modules: Schema.Array(Schema.String) },
) {
  override get message(): string {
    return `Excluded product integration modules remain reachable: ${this.modules.join(", ")}`;
  }
}

export class ProviderGraphError extends Schema.TaggedError<ProviderGraphError>()(
  "ProviderGraphError",
  {
    modules: Schema.Array(Schema.String),
  },
) {
  override get message(): string {
    return `Excluded provider package imports or dependencies remain reachable: ${this.modules.join(", ")}`;
  }
}

export class IssueGraphError extends Schema.TaggedError<IssueGraphError>()("IssueGraphError", {
  modules: Schema.Array(Schema.String),
}) {
  override get message(): string {
    return `Excluded issue/account modules remain reachable: ${this.modules.join(", ")}`;
  }
}

export class GitGraphError extends Schema.TaggedError<GitGraphError>()("GitGraphError", {
  modules: Schema.Array(Schema.String),
  paths: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
}) {
  override get message(): string {
    return `Git implementations remain reachable: ${this.modules.join(", ")}`;
  }
}

export class ConnectGraphError extends Schema.TaggedError<ConnectGraphError>()(
  "ConnectGraphError",
  {
    modules: Schema.Array(Schema.String),
  },
) {
  override get message(): string {
    return "Retired Connect entrypoints remain reachable: " + this.modules.join(", ");
  }
}

export class AuthenticationGraphError extends Schema.TaggedError<AuthenticationGraphError>()(
  "AuthenticationGraphError",
  { modules: Schema.Array(Schema.String), paths: Schema.Array(Schema.Array(Schema.String)) },
) {
  override get message(): string {
    return (
      "Product authentication entrypoints remain reachable: " +
      this.paths.map((path) => path.join(" -> ")).join("; ")
    );
  }
}

export class CloudPeerGraphError extends Schema.TaggedError<CloudPeerGraphError>()(
  "CloudPeerGraphError",
  { modules: Schema.Array(Schema.String), paths: Schema.Array(Schema.Array(Schema.String)) },
) {
  override get message(): string {
    return (
      "Cloud/Peer runtime remains reachable: " +
      this.paths.map((path) => path.join(" -> ")).join("; ")
    );
  }
}

const excludedCloudPeerModules = [
  /apps\/server\/src\/peer\//,
  /apps\/server\/src\/relay\//,
  /apps\/server\/src\/cloud\/(?:CloudLink|CliState|CliTokenManager|ManagedEndpointRuntime|ConnectReachability|RelayClientLedger|config|publicConfig|environmentKeys|linkChecks|managedTunnelStartup|relayTracing|traceRelayRequest)\.ts$/,
  /apps\/server\/src\/scheduledTasks\/RelayDeliveryProof\.ts$/,
  /apps\/web\/src\/(?:cloud|clerk)\//,
  /apps\/web\/src\/components\/(?:cloud|clerk)\//,
  /packages\/shared\/src\/(?:relayClient|relayTracing)\.ts$/,
];
const cloudIdentityPackage = /^@clerk\//;

export class SingleServerGraphError extends Schema.TaggedError<SingleServerGraphError>()(
  "SingleServerGraphError",
  { modules: Schema.Array(Schema.String), paths: Schema.Array(Schema.Array(Schema.String)) },
) {
  override get message(): string {
    return (
      "Retired server identity/bootstrap state remains reachable: " +
      this.paths.map((path) => path.join(" -> ")).join("; ")
    );
  }
}

const excludedAuthenticationEntrypoints = [
  /apps\/server\/src\/auth\/(?:http|mcpOAuthHttp|RpcAuthorization)\.ts$/,
  /apps\/server\/src\/cli\/auth\.ts$/,
  /apps\/web\/src\/routes\/(?:login|connect-agent)\.tsx$/,
  /apps\/web\/src\/(?:paperkite\/ServerLoginSurface|components\/auth\/ConnectAgentSurface)\.tsx$/,
];

const excludedConnectEntrypoints = [
  /apps\/web\/src\/routes\/pair\.tsx$/,
  /apps\/server\/src\/(?:cloud|peer)\/http\.ts$/,
  /apps\/web\/src\/components\/cloud\/(?:ConnectOnboardingDialog|ConnectCliAuthSurface|RelayClientInstallDialog)\.tsx$/,
  /apps\/web\/src\/components\/clerk\/T3ConnectSidebarSignIn\.tsx$/,
  /apps\/web\/src\/components\/auth\/(?:PairingRouteSurface|ApproveAgentSurface)\.tsx$/,
  /apps\/web\/src\/components\/(?:HostedEmptyState|promptLinks\/HostedPromptLinkLanding)\.tsx$/,
];

class GraphResolutionError extends Schema.TaggedError<GraphResolutionError>()(
  "GraphResolutionError",
  { entry: Schema.String, cause: Schema.Defect() },
) {}

const excluded = [
  /apps\/server\/src\/(?:preview\/(?:DesktopBrowserChannel|PreviewTunnel)|provider\/ProviderHostPathWatcher|desktopUpdate\/DesktopAppUpdate|resourceTelemetry\/DesktopTelemetryReceiver|cli\/(?:app|consoleStdin)|launcherWatch|bootstrap)\.ts$/,
  /apps\/web\/src\/(?:state\/desktopUpdate|components\/desktopUpdate\.(?:logic|toast))\.tsx?$/,
  /apps\/server\/src\/device\//,
  /apps\/server\/src\/mcp\/toolkits\/device\//,
  /apps\/web\/src\/components\/device\//,
  /apps\/web\/src\/state\/device\.ts$/,
  /apps\/web\/src\/routes\/_chat\.settings\.devices\.tsx$/,
  /apps\/web\/src\/components\/chat\/DeviceSetupDialogHost\.tsx$/,
  /apps\/web\/src\/components\/settings\/(?:DeviceSourcesSettings|DeviceHostEditor|EasDeviceHostEditor|SimlockDeviceHostEditor|useHostConnectionChecks|deviceHostConnectionChecks|deviceHostsSettings\.logic|easDeviceHostsSettings\.logic|simlockDeviceHostsSettings\.logic)\.tsx?$/,
  /apps\/server\/src\/pullRequest\/(?!http\.ts$)/,
  /apps\/server\/src\/orchestration-v2\/(?:PullRequestSyncReactor|PullRequestWatchReactor|ThreadPullRequestService)\.ts$/,
  /apps\/server\/src\/mcp\/toolkits\/pullRequests\//,
  /apps\/web\/src\/components\/pullRequest\/(?:LinkPullRequestDialog|ThreadPullRequestsPanel|PullRequests(?:Page|Column)|PullRequest(?:DetailPanel|SummaryTab|CodeTab|GuideTab|TimelineTab|LinkPreview|Composer|MarkdownTextarea|MarkdownEditor|Reactions|ListFilters|ReviewForm|ActionsMenu|StackLayers))\.tsx$/,
  /apps\/web\/src\/components\/pullRequest\/(?:usePullRequest\w*|useThreadLinkedPullRequest)\.ts$/,
  /apps\/web\/src\/components\/PullRequest(?:ContextDetails|ThreadDialog)\.tsx$/,
  /apps\/web\/src\/components\/settings\/PullRequestRoutingSettings\.tsx$/,
  /apps\/web\/src\/state\/(?:pullRequests|usePullRequestStack)\.ts$/,
  /apps\/web\/src\/hooks\/(?:usePullRequest\w*|useSupportsMultiplePullRequests|useOpenPanelPullRequestUrl)\.ts$/,
  /apps\/web\/src\/routes\/_chat\.pull-requests\.tsx$/,
];

const excludedProviderPackages = [
  "@t3tools/source-control-github",
  "@t3tools/source-control-gitlab",
  "@t3tools/source-control-azure-devops",
  "@t3tools/source-control-bitbucket",
  "@t3tools/source-control-cursor-origin",
  "@t3tools/source-control-forgejo",
  "@t3tools/source-control-gitcafe",
  "@t3tools/source-control-tanstack-source",
  "@t3tools/issue-tracker-linear",
];
const providerRuntimeModule =
  /(?:^|\/)packages\/(?:source-control-(?:github|gitlab|azure-devops|bitbucket|cursor-origin|forgejo|gitcafe|tanstack-source)|issue-tracker-linear)\/src\/|apps\/web\/src\/components\/GitHubStarPrompt\.tsx$/;
const providerRuntimeImport =
  /^@t3tools\/(?:source-control-(?:github|gitlab|azure-devops|bitbucket|cursor-origin|forgejo|gitcafe|tanstack-source)|issue-tracker-linear)(?:$|\/)/;

const excludedGitModules = [
  /apps\/server\/src\/git\//,
  /apps\/server\/src\/vcs\/(?:GitVcsDriver|GitVcsDriverCore|VcsProcess|VcsDriverRegistry|VcsProvisioningService|VcsStatusBroadcaster)\.ts$/,
  /apps\/server\/src\/checkpointing\/(?:CheckpointStore|CheckpointDiffQuery)\.ts$/,
  /apps\/server\/src\/workspace\/(?:TaskFolders|restoreMissingWorktree)\.ts$/,
  /apps\/server\/src\/project\/(?:ProjectCloneTracker|WorktreeSetupTracker)\.ts$/,
  /apps\/server\/src\/mcp\/toolkits\/worktree\//,
  /apps\/web\/src\/components\/(?:BranchToolbar|WorktreeBaseBranchPicker|GitActionsControl)/,
  /apps\/web\/src\/state\/(?:branchQueries|vcs|sourceControl)\.ts$/,
];

function containsGitProcess(source: string): boolean {
  // Tokenize quoted data atomically so help text is not mistaken for an executable request.
  const tokens =
    source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|[^\s]/g) ??
    [];
  const git = (token: string | undefined) =>
    token !== undefined &&
    ["'", '"', "`"].includes(token[0] ?? "") &&
    /(?:^|[\\/])git(?:\.exe)?$/iu.test(token.slice(1, -1));
  return tokens.some(
    (token, index) =>
      (token === "command" && tokens[index + 1] === ":" && git(tokens[index + 2])) ||
      ((token === "spawn" ||
        token === "execFile" ||
        token === "exec" ||
        token === "execSync" ||
        (token === "make" && /ChildProcess\d*$/.test(tokens[index - 2] ?? ""))) &&
        tokens[index + 1] === "(" &&
        git(tokens[index + 2])),
  );
}

const excludedGitPackages = [
  "@ff-labs/fff-node",
  "isomorphic-git",
  "simple-git",
  "nodegit",
  "dugite",
];

const excludedIssueModules = [
  /apps\/server\/src\/issue\/(?:IssueService|IssueTrackerConnections)\.ts$/,
  /apps\/server\/src\/orchestration-v2\/ThreadIssueService\.ts$/,
  /apps\/server\/src\/mcp\/toolkits\/issues\//,
  /apps\/web\/src\/components\/issue\/.*\.tsx$/,
  /apps\/web\/src\/components\/chat\/ThreadDetailsIssueRows\.tsx$/,
  /apps\/web\/src\/components\/settings\/(?:SourceControlSettings|IssueTrackerSettings)\.tsx$/,
  /apps\/web\/src\/state\/(?:issues|issueTrackers)\.ts$/,
  /apps\/web\/src\/lib\/openIssueLink\.ts$/,
];

/** Follow application and workspace sources, keeping third-party packages external and React untransformed. */
export const checkEntry = Effect.fn("Paperkite.checkPrGraph")(function* (
  root: string,
  entry: string,
  surface: "server" | "web",
) {
  const path = yield* Path.Path;
  const result = yield* Effect.tryPromise({
    try: () =>
      build({
        absWorkingDir: root,
        entryPoints: [entry],
        tsconfig: path.join(root, "apps", surface, "tsconfig.json"),
        platform: surface === "server" ? "node" : "browser",
        format: "esm",
        bundle: true,
        packages: "bundle",
        write: false,
        metafile: true,
        minifyWhitespace: true,
        legalComments: "none",
        outdir: path.join(root, ".pr-graph-unused"),
        logLevel: "silent",
        external: [
          "*.css",
          "*.svg",
          "*.png",
          "*.jpg",
          "*.gif",
          "*.webp",
          "*.woff",
          "*.woff2",
          "*.wasm",
          "*.mp3",
          "*.glb",
        ],
        plugins: [
          {
            name: "workspace-source-boundaries",
            setup(builder) {
              builder.onResolve({ filter: /^[^./]/ }, ({ path }) => {
                if (path.startsWith("~/")) return undefined;
                // Workspace modules use their actual package exports and normal resolution.
                // Excluded hosting packages stay visible as forbidden import edges even in fixtures
                // or filtered installs where the package itself intentionally is absent.
                if (!/^(?:@t3tools|@paperkite)\//.test(path) || providerRuntimeImport.test(path))
                  return { path, external: true };
                return undefined;
              });
            },
          },
          {
            name: "vite-resource-query",
            setup(builder) {
              builder.onResolve({ filter: /\?/ }, async (args) => {
                const [source, query] = args.path.split("?");
                const resolved = await builder.resolve(source!, {
                  importer: args.importer,
                  resolveDir: args.resolveDir,
                  kind: args.kind,
                });
                return !resolved.external &&
                  /\.[cm]?[jt]sx?$/.test(resolved.path) &&
                  new URLSearchParams(query).has("url")
                  ? { ...resolved, namespace: "vite-url-source" }
                  : resolved;
              });
              builder.onResolve({ filter: /.*/, namespace: "vite-url-source" }, ({ path }) => ({
                path,
                namespace: "file",
              }));
              builder.onLoad({ filter: /.*/, namespace: "vite-url-source" }, ({ path }) => ({
                contents: `import ${JSON.stringify(path)}; export default "/graph-only-resource";`,
                loader: "js",
              }));
            },
          },
        ],
      }),
    catch: (cause) => new GraphResolutionError({ entry, cause }),
  });
  const modules = Object.keys(result.metafile.inputs).map((file) => file.replaceAll("\\", "/"));
  if (surface === "server") {
    if (!result.outputFiles?.length)
      return yield* new GraphResolutionError({
        entry,
        cause: new Error("Missing source graph output."),
      });
    if (result.outputFiles.some((file) => containsGitProcess(file.text)))
      return yield* new GitGraphError({
        modules: [entry],
        paths: [[entry, "literal Git process"]],
      });
  }
  const pathsTo = (targets: ReadonlyArray<string>) => {
    const paths = new Map<string, ReadonlyArray<string>>([[entry, [entry]]]);
    const pending = [entry];
    for (let index = 0; index < pending.length; index++) {
      const importer = pending[index]!;
      for (const edge of result.metafile.inputs[importer]?.imports ?? []) {
        if (edge.external || paths.has(edge.path)) continue;
        paths.set(edge.path, [...paths.get(importer)!, edge.path]);
        pending.push(edge.path);
      }
    }
    return targets.map((target) => [...(paths.get(target) ?? [target])]);
  };
  const authentication = modules.filter((file) =>
    excludedAuthenticationEntrypoints.some((pattern) => pattern.test(file)),
  );
  if (authentication.length > 0)
    return yield* new AuthenticationGraphError({
      modules: authentication,
      paths: pathsTo(authentication),
    });
  const connect = modules.filter((file) =>
    excludedConnectEntrypoints.some((pattern) => pattern.test(file)),
  );
  if (connect.length > 0) return yield* new ConnectGraphError({ modules: connect });
  const cloudPeer = [
    ...modules.filter((file) => excludedCloudPeerModules.some((pattern) => pattern.test(file))),
    ...Object.values(result.metafile.inputs).flatMap((input) =>
      input.imports
        .filter((edge) => edge.external && cloudIdentityPackage.test(edge.path))
        .map((edge) => edge.path),
    ),
  ];
  if (cloudPeer.length > 0)
    return yield* new CloudPeerGraphError({ modules: cloudPeer, paths: pathsTo(cloudPeer) });
  const legacyCatalogState = modules.filter(
    (file) =>
      /packages\/client-runtime\/src\/state\/(?:connections|connection|environmentStreams|session)\.ts$/.test(
        file,
      ) ||
      /packages\/client-runtime\/src\/connection\/(?:registry|catalog|onboarding|resolver|supervisor|server)\.ts$/.test(
        file,
      ) ||
      /apps\/web\/src\/state\/(?:connections|primaryEnvironment)\.ts$/.test(file) ||
      /apps\/server\/src\/environment\/(?:ServerEnvironment|DirectEndpoints)\.ts$/.test(file) ||
      /apps\/server\/src\/persistence\/(?:Sqlite|Migrations|initializeV2Database|reconcileV2PreviewMigration)\.ts$/.test(
        file,
      ) ||
      /apps\/server\/src\/persistence\/Migrations\/(?:070_PeerLinks|071_PeerLinkFence|072_WaitingLinkRequestIndex|110_Workflows)\.ts$/.test(
        file,
      ),
  );
  if (legacyCatalogState.length > 0)
    return yield* new SingleServerGraphError({
      modules: legacyCatalogState,
      paths: pathsTo(legacyCatalogState),
    });
  const forbidden = modules.filter((file) => excluded.some((pattern) => pattern.test(file)));
  if (forbidden.length > 0) return yield* new PullRequestGraphError({ modules: forbidden });
  const issues = modules.filter((file) =>
    excludedIssueModules.some((pattern) => pattern.test(file)),
  );
  if (issues.length > 0) return yield* new IssueGraphError({ modules: issues });
  const git = modules.filter((file) => excludedGitModules.some((pattern) => pattern.test(file)));
  if (git.length > 0) return yield* new GitGraphError({ modules: git, paths: pathsTo(git) });
  const providers = [
    ...modules.filter((file) => providerRuntimeModule.test(file)),
    ...Object.values(result.metafile.inputs).flatMap((input) =>
      input.imports
        .filter((item) => item.external && providerRuntimeImport.test(item.path))
        .map((item) => item.path),
    ),
  ];
  if (providers.length > 0)
    return yield* new ProviderGraphError({ modules: [...new Set(providers)] });
  return modules.length;
});

const decodeWorkspacePackages = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
        devDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
        optionalDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
      }),
    ),
  ),
);

export const checkDependencies = Effect.fn("Paperkite.checkProductDependencies")(function* (
  root: string,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const [output, exitCode] = yield* Effect.gen(function* () {
    const handle = yield* spawner.spawn(
      pnpmCommand(
        ["--filter", "t3...", "--filter", "@t3tools/web...", "list", "--depth", "0", "--json"],
        { cwd: root },
      ),
    );
    return yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(handle.stdout)),
        handle.exitCode,
        Stream.runDrain(handle.stderr),
      ],
      { concurrency: "unbounded" },
    );
  }).pipe(
    Effect.scoped,
    Effect.mapError(
      (cause) => new GraphResolutionError({ entry: "workspace-dependencies", cause }),
    ),
  );
  if (exitCode !== 0)
    return yield* new GraphResolutionError({
      entry: "workspace-dependencies",
      cause: new Error(`Workspace package listing exited with code ${exitCode}.`),
    });
  const packages = yield* decodeWorkspacePackages(output).pipe(
    Effect.mapError(
      (cause) => new GraphResolutionError({ entry: "workspace-dependencies", cause }),
    ),
  );
  const names = new Set(packages.map((item) => item.name));
  if (!names.has("t3") || !names.has("@t3tools/web"))
    return yield* new GraphResolutionError({
      entry: "workspace-dependencies",
      cause: new Error("Product roots are missing from the workspace dependency graph."),
    });
  const dependencyNames = new Set([
    ...names,
    ...packages.flatMap((item) => [
      ...Object.keys(item.dependencies ?? {}),
      ...Object.keys(item.devDependencies ?? {}),
      ...Object.keys(item.optionalDependencies ?? {}),
    ]),
  ]);
  const git = excludedGitPackages.filter((name) => dependencyNames.has(name));
  if (git.length > 0) return yield* new GitGraphError({ modules: git });
  const providers = excludedProviderPackages.filter((name) => names.has(name));
  if (providers.length > 0) return yield* new ProviderGraphError({ modules: providers });
  return names.size;
});

const command = Command.make(
  "check-pr-graph",
  { root: Flag.String("root") },
  Effect.fn("Paperkite.checkPrGraphs")(function* ({ root }) {
    const path = yield* Path.Path;
    const absolute = path.resolve(root);
    yield* checkDependencies(absolute);
    yield* checkEntry(absolute, "apps/server/src/paperkite/main.ts", "server");
    yield* checkEntry(absolute, "apps/server/src/paperkite/native-cli.ts", "server");
    yield* checkEntry(absolute, "apps/web/src/bootstrap.ts", "web");
    yield* Console.log(
      "Paperkite server, CLI and web graphs exclude Electron integrations, Git/PR/issue/account implementations, Cloud/Peer/relay runtimes, multi-server catalog state, retired authentication/Connect entrypoints, literal Git processes and retired forge/Linear dependencies.",
    );
  }),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
