import { expect, it } from "vite-plus/test";
import { currentServerTarget } from "./platform";

it("negotiates the native protocol and secret references on the opened origin without targeting identities", () => {
  expect(currentServerTarget({ origin: "https://paperkite.example:8443" })).toEqual({
    httpUrl: "https://paperkite.example:8443",
    socketUrl:
      "wss://paperkite.example:8443/ws?orchestrationProtocol=2&clientCapabilities=settingsSecretReferences",
    label: "paperkite.example:8443",
  });
  expect(currentServerTarget({ origin: "http://127.0.0.1:4321" })).toEqual({
    httpUrl: "http://127.0.0.1:4321",
    socketUrl:
      "ws://127.0.0.1:4321/ws?orchestrationProtocol=2&clientCapabilities=settingsSecretReferences",
    label: "127.0.0.1:4321",
  });
  expect(() => currentServerTarget({ origin: "file://" })).toThrow();
});
