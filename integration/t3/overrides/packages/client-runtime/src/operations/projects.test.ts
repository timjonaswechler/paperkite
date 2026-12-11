import { describe, expect, it } from "vite-plus/test";
import { getAddProjectInitialQuery, isFilesystemBrowseQuery } from "../core/projectPaths.ts";

describe("add project shared logic", () => {
  it("starts the Add Project picker on a browsable path for a relative base directory", () => {
    expect(isFilesystemBrowseQuery(getAddProjectInitialQuery("Desktop/dev"))).toBe(true);
    expect(getAddProjectInitialQuery("Desktop/dev")).toBe("~/Desktop/dev/");
    expect(getAddProjectInitialQuery("/srv/code")).toBe("/srv/code/");
    expect(getAddProjectInitialQuery("~")).toBe("~/");
    expect(getAddProjectInitialQuery("./work")).toBe("./work/");
    expect(getAddProjectInitialQuery("C:\\dev")).toBe("C:\\dev\\");
  });
});
