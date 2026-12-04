import { expect, test } from "vite-plus/test";
import * as Contracts from "./index.ts";
const forbidden = new Set(["environmentId", "linkedEnvironmentId", "remoteChild", "linkedSender"]);

function forbiddenFields(schema: { readonly ast: unknown }): ReadonlyArray<string> {
  const found: Array<string> = [];
  const seen = new Set<object>();
  function walk(value: unknown, path: string): void {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (
      "_tag" in value &&
      value._tag === "Suspend" &&
      "thunk" in value &&
      typeof value.thunk === "function"
    ) {
      walk(value.thunk(), path + ".suspend");
    }
    if ("name" in value && typeof value.name === "string" && forbidden.has(value.name))
      found.push(path + "." + value.name);
    for (const [key, child] of Object.entries(value)) {
      if (key === "annotations") continue;
      if (Array.isArray(child))
        child.forEach((item, index) => walk(item, path + "." + key + "[" + index + "]"));
      else if (child instanceof Map || child instanceof Set) {
        for (const item of child.values()) walk(item, path + "." + key);
      } else walk(child, path + "." + key);
    }
  }
  walk(schema.ast, "ast");
  return found;
}

test("the public product barrel exposes no native or replacement identity constants", () => {
  for (const name of ["EnvironmentId", "PRIMARY_LOCAL_ENVIRONMENT_ID", "ChatGptHandoffInput"]) {
    expect(Object.hasOwn(Contracts, name)).toBe(false);
  }
});

test("the public product barrel never reexports native targeting schemas", () => {
  const failures: Array<{ readonly name: string; readonly fields: ReadonlyArray<string> }> = [];
  for (const [name, value] of Object.entries(Contracts)) {
    if (
      value !== null &&
      (typeof value === "object" || typeof value === "function") &&
      "ast" in value
    ) {
      const fields = forbiddenFields(value);
      if (fields.length > 0) failures.push({ name, fields });
    }
  }
  expect(failures).toEqual([]);
});

test("every exposed RPC payload, response and error is ID-free", () => {
  const failures: Array<{ readonly name: string; readonly field: string }> = [];
  for (const request of Contracts.WsRpcGroup.requests.values()) {
    for (const schema of [request.payloadSchema, request.successSchema, request.errorSchema]) {
      for (const field of forbiddenFields(schema)) failures.push({ name: request._tag, field });
    }
  }
  expect(failures).toEqual([]);
});
