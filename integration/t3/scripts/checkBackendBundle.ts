import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";
import ts from "typescript-legacy";

class BackendBundleError extends Schema.TaggedError<
  BackendBundleError,
  { readonly brand: unique symbol }
>()("BackendBundleError", {
  path: Schema.String,
  line: Schema.optional(Schema.Number),
  reason: Schema.String,
}) {
  override get message() {
    return `${this.path}${this.line === undefined ? "" : `:${this.line}`}: ${this.reason}`;
  }
}

const gitCommand = /(?:^|[\\/])git(?:\.exe)?(?:$|\s)/iu;
const processOperation =
  /^(?:exec(?:File)?(?:Sync)?|spawn(?:Sync|AndCollect)?|resolve(?:CommandPath|Executable|SpawnCommand)|make)(?:\$\d+)?$/u;

export function firstGitOperation(file: string, code: string) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const literal = (node: ts.Node | undefined) =>
    node !== undefined && ts.isStringLiteralLike(node) ? node.text : undefined;
  const visit = (node: ts.Node): number | undefined => {
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name.text
        : ts.isIdentifier(node.expression)
          ? node.expression.text
          : "";
      const program = literal(node.arguments[0]);
      const args = node.arguments[1];
      if (
        (program !== undefined && processOperation.test(callee) && gitCommand.test(program)) ||
        (args !== undefined &&
          ts.isArrayLiteralExpression(args) &&
          args.elements.some((item, index) => {
            // A bundled SDK can resolve the executable into a local variable before calling it.
            const word = literal(item);
            const next = literal(args.elements[index + 1]);
            return (
              (word === "worktree" &&
                next === "list" &&
                literal(args.elements[index + 2]) === "--porcelain") ||
              (word === "--find" &&
                next === "git" &&
                program !== undefined &&
                /(?:^|\/)xcrun$/u.test(program))
            );
          }))
      ) {
        return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      }
    }
    return ts.forEachChild(node, visit);
  };
  return visit(source);
}

const check = Effect.fn("Paperkite.checkBackendBundle")(function* (dist: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = (yield* fs.readDirectory(dist)).filter((file) => file.endsWith(".mjs")).sort();
  if (!files.includes("bin.mjs")) {
    return yield* new BackendBundleError({ path: dist, reason: "Missing server build entry." });
  }
  for (const file of files) {
    const location = path.join(dist, file);
    const code = yield* fs.readFileString(location);
    const line = firstGitOperation(file, code);
    if (line !== undefined) {
      return yield* new BackendBundleError({
        path: location,
        line,
        reason: "Bundled Git process operation.",
      });
    }
  }
  yield* Console.log(`Checked ${files.length} emitted server modules for Git process operations.`);
});

const command = Command.make("check-backend-bundle", { dist: Flag.String("dist") }, ({ dist }) =>
  check(dist),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
