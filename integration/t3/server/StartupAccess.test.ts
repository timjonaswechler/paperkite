import { expect, it } from "@effect/vitest";
import { formatHeadlessServeOutput } from "./StartupAccess.ts";

it("prints the direct server address and an explicit open-access warning without credentials", () => {
  const output = formatHeadlessServeOutput({ connectionString: "http://127.0.0.1:14773" });
  expect(output).toContain("Connection string: http://127.0.0.1:14773");
  expect(output).toContain("authentication is disabled");
  expect(output).not.toMatch(/Token:|Login URL:|App link:|\/pair|\/login|#token=/);
});
