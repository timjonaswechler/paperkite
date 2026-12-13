import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
export const analyzeText = Effect.fn("StructuredAnalysis.analyzeText")(function* (
  prompt: string,
  schema: unknown,
) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-analysis-" });
  yield* fs.writeFileString(cwd + "/schema.json", yield* encode(schema));
  const child = yield* spawner.spawn(
    ChildProcess.make(
      "codex",
      [
        "exec",
        "--ephemeral",
        "--ignore-user-config",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--disable",
        "shell_tool",
        "--disable",
        "unified_exec",
        "--disable",
        "plugins",
        "--disable",
        "apps",
        "--disable",
        "multi_agent",
        "-c",
        'web_search="disabled"',
        "--output-schema",
        "schema.json",
        "-o",
        "result.json",
        "-",
      ],
      {
        cwd,
        stdin: { stream: Stream.encodeText(Stream.make(prompt)) },
        forceKillAfter: "1 second",
      },
    ),
  );
  const [code] = yield* Effect.all(
    [child.exitCode, Stream.runDrain(child.stdout), Stream.runDrain(child.stderr)],
    { concurrency: "unbounded" },
  );
  if (code !== 0) return yield* Effect.fail("agent" as const);
  return yield* fs.readFileString(cwd + "/result.json");
});
