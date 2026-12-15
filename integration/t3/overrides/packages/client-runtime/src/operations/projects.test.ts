import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_UNIFIED_SETTINGS, ServerSettings } from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { getAddProjectInitialQuery, isFilesystemBrowseQuery } from "../core/projectPaths.ts";

describe("add project shared logic", () => {
  it("uses the applications default for omitted settings and retains explicit browse roots", () => {
    const decodeSettings = Schema.decodeUnknownSync(ServerSettings);
    expect(getAddProjectInitialQuery(DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory)).toBe(
      "~/applications/",
    );
    for (const [stored, expected] of [
      [{}, "~/applications/"],
      [{ addProjectBaseDirectory: "" }, "~/"],
      [{ addProjectBaseDirectory: "~/" }, "~/"],
      [{ addProjectBaseDirectory: "~/custom/" }, "~/custom/"],
      [{ addProjectBaseDirectory: "/srv/projects" }, "/srv/projects/"],
    ] as const) {
      const settings = decodeSettings(stored);
      expect(getAddProjectInitialQuery(settings.addProjectBaseDirectory)).toBe(expected);
      if ("addProjectBaseDirectory" in stored) {
        expect(settings.addProjectBaseDirectory).toBe(stored.addProjectBaseDirectory);
      }
    }
  });

  it("starts the Add Project picker on a browsable path for a relative base directory", () => {
    expect(isFilesystemBrowseQuery(getAddProjectInitialQuery("Desktop/dev"))).toBe(true);
    expect(getAddProjectInitialQuery("Desktop/dev")).toBe("~/Desktop/dev/");
    expect(getAddProjectInitialQuery("/srv/code")).toBe("/srv/code/");
    expect(getAddProjectInitialQuery("~")).toBe("~/");
    expect(getAddProjectInitialQuery("./work")).toBe("./work/");
    expect(getAddProjectInitialQuery("C:\\dev")).toBe("C:\\dev\\");
  });
});
