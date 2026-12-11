import { type ServerConfig, ServerNpmReleaseError } from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";

import { server, serverConfigAtom } from "./server";

const isServerNpmReleaseError = Schema.is(ServerNpmReleaseError);

function unsupportedLookup(config: ServerConfig | null): ServerNpmReleaseError | null {
  if (config === null) {
    return new ServerNpmReleaseError({
      reason: m(msg("Connect to this server to check releases.")),
    });
  }
  return config.environment.capabilities.npmReleaseLookup === true
    ? null
    : new ServerNpmReleaseError({
        reason: m(
          msg("This server does not support registry lookups. Update it before switching tracks."),
        ),
      });
}

export function npmReleaseFailureMessage(
  cause: Cause.Cause<unknown>,
  resolve: MessageResolver = m,
): string {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  return isServerNpmReleaseError(error)
    ? error.message
    : resolve(
        msg(
          "Could not check this environment's npm registry. Check the connection and registry settings.",
        ),
      );
}

export const npmReleaseAtom = Atom.family((spec: string) =>
  Atom.make((get) => {
    const unsupported = unsupportedLookup(get(serverConfigAtom));
    if (unsupported !== null) return Effect.fail(unsupported);
    return get
      .result(server.npmRelease({ spec }))
      .pipe(
        Effect.map((release) =>
          release === null
            ? null
            : { version: release.version, databaseMigration: release.databaseMigration },
        ),
      );
  }).pipe(Atom.withLabel(`npm-release:${spec}`)),
);
