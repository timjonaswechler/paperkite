import { describe, expect, it } from "vite-plus/test";
import {
  fileManagerActionForPath,
  serverEditorPlatform,
  shouldShowOpenInPicker,
} from "./OpenInPicker.logic";

describe("single-server editor presentation", () => {
  it("offers the project action without machine routing and omits it without a project", () => {
    expect(shouldShowOpenInPicker({ activeProjectName: "Notes" })).toBe(true);
    expect(shouldShowOpenInPicker({ activeProjectName: undefined })).toBe(false);
    expect(shouldShowOpenInPicker({ activeProjectName: "" })).toBe(false);
  });

  it("labels the actual server OS, without inferring the viewer's platform", () => {
    expect(serverEditorPlatform("darwin")).toBe("MacIntel");
    expect(serverEditorPlatform("windows")).toBe("Win32");
    expect(serverEditorPlatform("linux")).toBe("Linux");
    expect(serverEditorPlatform(undefined)).toBe("");
    expect(serverEditorPlatform("unrecognized")).toBe("");
  });
});

describe("fileManagerActionForPath", () => {
  it("opens folders but only reveals settled files when the server supports reveal", () => {
    for (const [isFolder, isSettled, canReveal, expected] of [
      [true, false, false, "open"],
      [false, false, true, "unavailable"],
      [false, true, false, "unavailable"],
      [false, true, true, "reveal"],
    ] as const) {
      expect(fileManagerActionForPath({ isFolder, isSettled, canReveal })).toBe(expected);
    }
  });
});
