import { expect, it, vi } from "vite-plus/test";
import {
  BrowserAuthenticationRemovedError,
  peekPairingTokenFromUrl,
  stripPairingTokenFromUrl,
  submitServerAuthCredential,
} from "./environments/primary/auth";

it("rejects obsolete bootstrap callers without reading tokens, issuing sessions or making HTTP requests", async () => {
  using fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("No authentication request is permitted."));
  expect(peekPairingTokenFromUrl).toThrow(BrowserAuthenticationRemovedError);
  expect(stripPairingTokenFromUrl).toThrow(BrowserAuthenticationRemovedError);
  await expect(submitServerAuthCredential("obsolete-bootstrap-token")).rejects.toBeInstanceOf(
    BrowserAuthenticationRemovedError,
  );
  expect(fetch).not.toHaveBeenCalled();
});
