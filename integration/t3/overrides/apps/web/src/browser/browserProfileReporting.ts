import type { ClientSettings } from "@t3tools/contracts/single-server";

export interface ProfileReport {
  readonly profiles: ClientSettings["browserProfiles"];
  readonly defaultProfileId: ClientSettings["browserDefaultProfileId"];
  readonly recordingFrameRate: ClientSettings["browserRecordingFrameRate"];
}
export interface ReportedProfiles<Config extends object> {
  readonly config: Config;
  readonly input: ProfileReport;
}

/** A lost capability or connection forgets the report, even if the same config returns. */
export function takeDueProfileReport<Config extends object>(
  reported: ReportedProfiles<Config> | null,
  config: Config | null,
  input: ProfileReport,
): ReportedProfiles<Config> | null {
  if (config === null) return null;
  if (
    reported?.config === config &&
    reported.input.profiles === input.profiles &&
    reported.input.defaultProfileId === input.defaultProfileId &&
    reported.input.recordingFrameRate === input.recordingFrameRate
  )
    return reported;
  return { config, input };
}
