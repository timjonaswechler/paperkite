import { ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { recordFetchedWorkspaceSnapshot } from "./providerSnapshots";
const first = ProviderInstanceId.make("first");
const second = ProviderInstanceId.make("second");
const basis = {
  enabled: true,
  models: [],
  slashCommands: [],
  skills: [],
  catalogDigest: "catalog-one",
};
const snapshot = (cwd: string, checkedAt = "2026-09-04T00:00:00Z") => ({
  cwd,
  checkedAt,
  slashCommands: [],
  skills: [],
});
it("keeps cached workspace answers stable and drops all same-folder snapshots on a fresh scan", () => {
  const value = snapshot("/folder");
  const initial = recordFetchedWorkspaceSnapshot(
    [],
    { instanceId: first, cwd: "/folder", fresh: false },
    [{ instanceId: first, workspaceSnapshots: [value] }],
    basis,
  );
  expect(
    recordFetchedWorkspaceSnapshot(
      initial,
      { instanceId: first, cwd: "/folder", fresh: false },
      [{ instanceId: first, workspaceSnapshots: [{ ...value }] }],
      basis,
    ),
  ).toBe(initial);
  const both = recordFetchedWorkspaceSnapshot(
    initial,
    { instanceId: second, cwd: "/folder", fresh: false },
    [{ instanceId: second, workspaceSnapshots: [value] }],
    basis,
  );
  expect(both.map((entry) => entry.instanceId)).toEqual([first, second]);
  const fresh = snapshot("/folder", "2026-09-04T00:00:01Z");
  const result = recordFetchedWorkspaceSnapshot(
    both,
    { instanceId: first, cwd: "/folder", fresh: true },
    [{ instanceId: first, workspaceSnapshots: [fresh] }],
    basis,
  );
  expect(result.map((entry) => entry.instanceId)).toEqual([first]);
  expect(result[0]?.snapshot).toBe(fresh);
});
it("retains at most 32 distinct workspace snapshots", () => {
  let values: Parameters<typeof recordFetchedWorkspaceSnapshot>[0] = [];
  for (let i = 0; i < 33; i++) {
    const cwd = `/folder-${i}`;
    values = recordFetchedWorkspaceSnapshot(
      values,
      { instanceId: first, cwd, fresh: false },
      [{ instanceId: first, workspaceSnapshots: [snapshot(cwd)] }],
      basis,
    );
  }
  expect(values).toHaveLength(32);
  expect(values[0]?.snapshot.cwd).toBe("/folder-1");
  expect(values[31]?.snapshot.cwd).toBe("/folder-32");
});
