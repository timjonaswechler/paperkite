import { describe, expect, it, vi } from "vite-plus/test";
import { resolveDroppedServerFolder } from "./folderDrop";

describe("folder references on the current server", () => {
  it("requires the dropped client path to identify a directory on the server", async () => {
    const folder = new File([], "reports");
    const validate = vi.fn(async (path: string) => path === "/srv/reports");
    expect(await resolveDroppedServerFolder(folder, () => "/client/reports", validate)).toBeNull();
    expect(await resolveDroppedServerFolder(folder, () => "/srv/reports", validate)).toBe(
      "/srv/reports",
    );
    expect(validate.mock.calls).toEqual([["/client/reports"], ["/srv/reports"]]);
  });

  it("does not infer a server path from a browser-only filename", async () => {
    const validate = vi.fn(async () => true);
    expect(
      await resolveDroppedServerFolder(new File([], "reports"), undefined, validate),
    ).toBeNull();
    expect(validate).not.toHaveBeenCalled();
  });
});
