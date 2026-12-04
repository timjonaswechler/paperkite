import { expect, it } from "@effect/vitest";
import { stagedCheckPlan } from "./checkStaged.ts";

it("checks every composed destination and unmapped owned source without following deleted paths", () => {
  expect(
    stagedCheckPlan(
      [
        { path: "integration/added source.ts", deleted: false },
        { path: "tooling/bootstrap.mjs", deleted: false },
        { path: "integration/old.ts", deleted: true },
      ],
      [
        { source: "integration/added source.ts", target: "apps/web/src/added.ts" },
        { source: "integration/added source.ts", target: "apps/server/src/added.ts" },
        { source: "integration/unrelated.ts", target: "apps/web/src/unrelated.ts" },
      ],
    ),
  ).toEqual({
    targets: ["apps/server/src/added.ts", "apps/web/src/added.ts"],
    originals: ["tooling/bootstrap.mjs"],
    knip: true,
  });
});

it("checks composition changes and code deletions without requiring knip for documentation alone", () => {
  const sources = [{ source: "integration/entry.ts", target: "apps/web/src/entry.ts" }];
  expect(
    stagedCheckPlan(
      [
        { path: "vendor/t3", deleted: false },
        { path: "integration/t3/composition.json", deleted: false },
      ],
      sources,
    ),
  ).toEqual({
    targets: ["apps/web/src/entry.ts"],
    originals: ["integration/t3/composition.json"],
    knip: true,
  });
  expect(
    stagedCheckPlan(
      [{ path: "integration/t3/product-lock.yaml", deleted: false }],
      [{ source: "integration/t3/product-lock.yaml", target: "pnpm-lock.yaml" }],
    ),
  ).toEqual({ targets: ["pnpm-lock.yaml"], originals: [], knip: true });
  expect(stagedCheckPlan([{ path: "old.ts", deleted: true }], sources)).toEqual({
    targets: [],
    originals: [],
    knip: true,
  });
  expect(stagedCheckPlan([{ path: "docs/guide.md", deleted: false }], sources)).toEqual({
    targets: [],
    originals: ["docs/guide.md"],
    knip: false,
  });
});
