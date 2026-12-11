import { useAtomValue } from "@effect/atom-react";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverPresentationAtom } from "./presentation";
import { serverProvidersAtom } from "./server";

export type ServerPresentation = ReturnType<typeof readServer>;
export function useServer() {
  return useAtomValue(serverPresentationAtom);
}
export function readServer() {
  return appAtomRegistry.get(serverPresentationAtom);
}
export function useServerHttpBaseUrl() {
  return useAtomValue(serverPresentationAtom, (server) => server.displayUrl);
}
export function readServerHttpBaseUrl() {
  return window.location.origin;
}
export function useServerProviders() {
  return useAtomValue(serverProvidersAtom);
}
export function readServerProviders() {
  return appAtomRegistry.get(serverProvidersAtom);
}
