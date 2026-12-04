import { describe, expect, it } from "vite-plus/test";
import { type ProfileReport, takeDueProfileReport } from "./browserProfileReporting";

const input: ProfileReport = { profiles: [], defaultProfileId: "default", recordingFrameRate: 30 };

const changedInputs: ReadonlyArray<ProfileReport> = [
  { ...input, recordingFrameRate: 60 },
  { ...input, defaultProfileId: "other" },
  { ...input, profiles: [...input.profiles] },
];

describe("takeDueProfileReport", () => {
  it("deduplicates the current server and reports again after a config/restart", () => {
    const config = { label: "server" };
    const first = takeDueProfileReport(null, config, input);
    expect(first).toEqual({ config, input });
    expect(takeDueProfileReport(first, config, { ...input })).toBe(first);
    const restarted = { ...config };
    expect(takeDueProfileReport(first, restarted, input)).toEqual({ config: restarted, input });
    expect(takeDueProfileReport(first, restarted, input)).not.toBe(first);
  });
  it.each(changedInputs)("reports changed settings", (changed) => {
    const config = { label: "server" };
    const first = takeDueProfileReport(null, config, input);
    expect(takeDueProfileReport(first, config, changed)).not.toBe(first);
    expect(takeDueProfileReport(first, config, changed)?.input).toBe(changed);
  });
  it("forgets a report when capability, permission or connection is lost", () => {
    const config = { label: "server" };
    const first = takeDueProfileReport(null, config, input);
    const unavailable = takeDueProfileReport(first, null, input);
    expect(unavailable).toBeNull();
    expect(takeDueProfileReport(unavailable, config, input)).toEqual({ config, input });
    expect(takeDueProfileReport(unavailable, config, input)).not.toBe(first);
  });
});
