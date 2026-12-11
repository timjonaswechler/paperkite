import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Schema from "effect/Schema";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";

export class CodexOAuthHostBindingError extends Schema.TaggedError<CodexOAuthHostBindingError>()(
  "CodexOAuthHostBindingError",
  {},
) {
  override get message(): string {
    return "The Codex OAuth host binding is invalid.";
  }
}

// This provider-owned value is used only by ChatGPT's OAuth host registration, never product routing.
// Acquisition stays lazy: status, token access, and ordinary startup do not create a host binding.
export const getCodexOAuthHostBinding = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const stored = yield* secrets.getOrCreateRandom("codex-oauth-host-binding-v1", 16);
  if (stored.length !== 16) return yield* new CodexOAuthHostBindingError();
  const bytes = Uint8Array.from(stored);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Hex.encode(bytes);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}).pipe(Effect.withSpan("CodexOAuthHostBinding.get"));
