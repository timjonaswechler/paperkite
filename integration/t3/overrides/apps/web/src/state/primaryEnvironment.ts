import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

// This computer's environment: the primary, else a connection to the service sharing the app's T3 home.
export function createLocalEnvironmentIdAtom(input: {
  readonly primaryEnvironmentIdAtom: Atom.Atom<EnvironmentId | null>;
  readonly hostEnvironmentIdAtom: Atom.Atom<string | null>;
  readonly catalogValueAtom: Atom.Atom<{ readonly entries: ReadonlyMap<EnvironmentId, unknown> }>;
}) {
  return Atom.make((get) => {
    const primaryEnvironmentId = get(input.primaryEnvironmentIdAtom);
    if (primaryEnvironmentId !== null) return primaryEnvironmentId;
    const hostEnvironmentId = get(input.hostEnvironmentIdAtom);
    for (const environmentId of get(input.catalogValueAtom).entries.keys()) {
      if (environmentId === hostEnvironmentId) return environmentId;
    }
    return null;
  }).pipe(Atom.withLabel("web-local-environment-id"));
}
