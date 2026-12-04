import { expect, it } from "vite-plus/test";
import { parseProjectKey, parseThreadKey } from "./references.ts";

it("validates literal entity keys without trimming, splitting or retargeting them", () => {
  for (const raw of ["thread-one", "machine:thread", '["machine","thread"]']) {
    expect(parseThreadKey(raw)).toEqual({ threadId: raw });
    expect(parseProjectKey(raw)).toEqual({ projectId: raw });
  }
  for (const raw of ["", "   ", " thread-one "]) {
    expect(parseThreadKey(raw)).toBeNull();
    expect(parseProjectKey(raw)).toBeNull();
  }
});
