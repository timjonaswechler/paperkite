import { ChildProcess } from "effect/process";

export const pnpmCommand = (
  args: ReadonlyArray<string>,
  options: ChildProcess.CommandOptions = {},
) =>
  ChildProcess.make("pnpm", ["--config.verify-deps-before-run=error", ...args], {
    ...options,
    extendEnv: options.extendEnv ?? true,
    // pnpm sets this to false in script children, overriding even explicit CLI configuration.
    env: { ...options.env, pnpm_config_verify_deps_before_run: "error" },
  });
