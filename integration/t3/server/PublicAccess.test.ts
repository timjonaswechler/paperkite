import { expect, it } from "@effect/vitest";
import { acceptsBrowserRequest, descriptor } from "./PublicAccess.ts";

it.each([
  {
    origin: undefined,
    requestOrigin: "http://127.0.0.1:14773",
    fetchSite: undefined,
    allowed: true,
  },
  {
    origin: undefined,
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "same-origin",
    allowed: true,
  },
  {
    origin: "https://paperkite.example.test",
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "same-origin",
    allowed: true,
  },
  {
    origin: "https://foreign.example.test",
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "cross-site",
    allowed: false,
  },
  {
    origin: "null",
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "cross-site",
    allowed: false,
  },
  {
    origin: "not a URL",
    requestOrigin: "https://paperkite.example.test",
    fetchSite: undefined,
    allowed: false,
  },
  {
    origin: "https://paperkite.example.test/path",
    requestOrigin: "https://paperkite.example.test",
    fetchSite: undefined,
    allowed: false,
  },
  {
    origin: undefined,
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "cross-site",
    allowed: false,
  },
  {
    origin: undefined,
    requestOrigin: "https://paperkite.example.test",
    fetchSite: "same-site",
    allowed: false,
  },
  {
    origin: "http://127.0.0.1:5173",
    requestOrigin: "http://127.0.0.1:14773",
    fetchSite: "same-site",
    allowed: true,
  },
])(
  "admits only direct clients and explicitly trusted browser origins: $origin / $fetchSite",
  ({ allowed, ...input }) => {
    expect(acceptsBrowserRequest({ ...input, allowedOrigins: ["http://127.0.0.1:5173"] })).toBe(
      allowed,
    );
  },
);

it("truthfully describes unrestricted access without bootstrap or session mechanisms", () => {
  expect(descriptor.policy).toBe("unsafe-no-auth");
  expect(descriptor.bootstrapMethods).toEqual([]);
  expect(descriptor.sessionMethods).toEqual([]);
});
