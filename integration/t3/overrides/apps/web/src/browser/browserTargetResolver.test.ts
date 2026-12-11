import { isPrivateNetworkHost, isPublicFaviconHost } from "@t3tools/shared/hostClassification";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
const mocks = vi.hoisted(() => ({ readPreparedConnection: vi.fn() }));
vi.mock("~/state/session", () => ({ readPreparedConnection: mocks.readPreparedConnection }));
import { resolveDiscoveredServerUrl, resolveExternalServerUrl } from "./browserTargetResolver";

describe.each([resolveDiscoveredServerUrl, resolveExternalServerUrl])(
  "single-server URL resolution",
  (resolve) => {
    beforeEach(() => mocks.readPreparedConnection.mockReset());
    it("uses only actual prepared.httpUrl for private server loopback ports", () => {
      mocks.readPreparedConnection.mockReturnValue({
        httpUrl: "http://192.168.1.25:3773/base",
        httpBaseUrl: "http://10.0.0.2:9999",
      });
      expect(resolve("localhost:3000/app?q=1#anchor")).toBe(
        "http://192.168.1.25:3000/app?q=1#anchor",
      );
      expect(resolve("https://0.0.0.0:5173/path")).toBe("https://192.168.1.25:5173/path");
    });
    it("normalizes local and IPv6 addresses without a registry or host guessing", () => {
      mocks.readPreparedConnection.mockReturnValue({ httpUrl: "http://localhost:3773" });
      expect(resolve("localhost:5173")).toBe("http://localhost:5173/");
      expect(resolve("0.0.0.0:3000/app")).toBe("http://localhost:3000/app");
      mocks.readPreparedConnection.mockReturnValue({ httpUrl: "http://[fd00::42]:3773" });
      expect(resolve("http://[::1]:8080/page")).toBe("http://[fd00::42]:8080/page");
      expect(resolve("http://[::]:8080/page")).toBe("http://[fd00::42]:8080/page");
    });
    it("does not reinterpret a public or disconnected server as client localhost", () => {
      mocks.readPreparedConnection.mockReturnValue({ httpUrl: "https://relay.example.com" });
      expect(() => resolve("http://localhost:5173")).toThrow(/private-network/);
      mocks.readPreparedConnection.mockReturnValue(null);
      expect(() => resolve("localhost:5173")).toThrow(/not connected/);
    });
    it("leaves non-loopback URLs alone even when no connection exists", () => {
      mocks.readPreparedConnection.mockReturnValue(null);
      expect(resolve("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
      expect(resolve("http://10.2.3.4:8080/page")).toBe("http://10.2.3.4:8080/page");
      expect(mocks.readPreparedConnection).not.toHaveBeenCalled();
    });
    it.each(["javascript:alert(1)", "file:///etc/passwd", "data:text/html,test", ""])(
      "preserves HTTP(S) URL validation for %s",
      (url) => {
        expect(() => resolve(url)).toThrow();
      },
    );
  },
);

describe("host classification boundaries", () => {
  it("classifies exact private IPv4 and IPv6 boundaries", async () => {
    const privateHosts = [
      "0.0.0.0",
      "10.0.0.0",
      "10.255.255.255",
      "100.64.0.0",
      "100.127.255.255",
      "127.0.0.0",
      "127.255.255.255",
      "169.254.0.0",
      "169.254.255.255",
      "172.16.0.0",
      "172.31.255.255",
      "192.168.0.0",
      "192.168.255.255",
      "198.18.0.0",
      "198.19.255.255",
      "fc00::",
      "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "fe80::",
      "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "::ffff:192.168.1.1",
      "localhost.",
      "localhost..",
      "devbox.",
      "devbox..",
      "printer.local.",
      "printer.local..",
      "printer.home.arpa.",
      "printer.home.arpa..",
      "devbox.example.ts.net.",
      "devbox.example.ts.net..",
    ];
    const publicHosts = [
      "1.0.0.0",
      "100.63.255.255",
      "100.128.0.0",
      "169.253.255.255",
      "169.255.0.0",
      "172.15.255.255",
      "172.32.0.0",
      "192.167.255.255",
      "192.169.0.0",
      "198.17.255.255",
      "198.20.0.0",
      "fbff:ffff::",
      "fec0::",
      "2001:4860:4860::8888",
      "::ffff:8.8.8.8",
      "example.com.",
    ];
    expect(privateHosts.filter((host) => !isPrivateNetworkHost(host))).toEqual([]);
    expect(publicHosts.filter(isPrivateNetworkHost)).toEqual([]);
  });

  it("allows only globally routable hosts to reach a public favicon provider", async () => {
    const nonPublic = [
      "192.0.0.0",
      "192.0.0.255",
      "192.0.2.0",
      "192.0.2.255",
      "192.88.99.0",
      "192.88.99.255",
      "198.51.100.0",
      "198.51.100.255",
      "203.0.113.0",
      "203.0.113.255",
      "224.0.0.0",
      "255.255.255.255",
      "::2",
      "100::",
      "100::ffff:ffff:ffff:ffff",
      "100:0:0:1::",
      "100:0:0:1:ffff:ffff:ffff:ffff",
      "64:ff9b:1::1",
      "64:ff9b::a00:1",
      "64:ff9b::7f00:1",
      "64:ff9b::c0a8:101",
      "64:ff9b::c000:201",
      "2001:5::1",
      "2001:2::",
      "2001:2:0:ffff:ffff:ffff:ffff:ffff",
      "2001:db8::",
      "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff",
      "3fff::",
      "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff",
      "5f00::1",
      "fec0::",
      "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "::ffff:192.0.2.1",
      "app.test",
      "app.test..",
      "printer.local..",
      "printer.home.arpa..",
      "devbox.example.ts.net..",
      "127.0.0.1..",
      "127.1..",
      "10.1..",
      "172.16.1..",
      "192.168.1..",
      "service.internal",
      "hidden.onion",
    ];
    const publicHosts = [
      "191.255.255.255",
      "192.0.1.255",
      "192.0.3.0",
      "198.51.99.255",
      "198.51.101.0",
      "203.0.112.255",
      "203.0.114.0",
      "223.255.255.255",
      "1.1.1.1",
      "2001:4860:4860::8888",
      "2606:4700:4700::1111",
      "64:ff9b::808:808",
      "2001:1::1",
      "2001:3::1",
      "2001:4:112::1",
      "2001:20::1",
      "2001:30::1",
      "::ffff:8.8.8.8",
      "example.com",
      "example.com.",
    ];
    expect(nonPublic.filter(isPublicFaviconHost)).toEqual([]);
    expect(publicHosts.filter((host) => !isPublicFaviconHost(host))).toEqual([]);
  });
});
