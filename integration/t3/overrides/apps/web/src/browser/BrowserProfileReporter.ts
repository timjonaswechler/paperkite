import { runAtomCommand } from "@t3tools/client-runtime/single-server/state/runtime";
import type { ServerConfig } from "@t3tools/contracts/single-server";
import { Atom } from "effect/reactivity";

import {
  getClientSettings,
  getClientSettingsHydratedSnapshot,
  subscribeClientSettings,
  subscribeClientSettingsHydration,
} from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { preview } from "~/state/preview";
import { serverConfigAtom } from "~/state/server";
import {
  takeDueProfileReport,
  type ProfileReport,
  type ReportedProfiles,
} from "./browserProfileReporting";

const reportTargetAtom = Atom.make((get) => {
  const config = get(serverConfigAtom);
  return config?.environment.capabilities.serverBrowser === true &&
    get(preview.reportProfiles.permissionAtom())
    ? config
    : null;
}).pipe(Atom.withLabel("browser-profile-report-target"));

/** A restarted server forgets profiles; a new config or resumed connection reports them again. */
export function startBrowserProfileReporting(): () => void {
  let reported: ReportedProfiles<ServerConfig> | null = null;
  const report = () => {
    if (!getClientSettingsHydratedSnapshot()) return;
    const settings = getClientSettings();
    const input: ProfileReport = {
      profiles: settings.browserProfiles,
      defaultProfileId: settings.browserDefaultProfileId,
      recordingFrameRate: settings.browserRecordingFrameRate,
    };
    const next = takeDueProfileReport(reported, appAtomRegistry.get(reportTargetAtom), input);
    const due = next !== null && next !== reported;
    reported = next;
    if (!due) return;
    void runAtomCommand(appAtomRegistry, preview.reportProfiles, input, {
      reportFailure: false,
    }).then((result) => {
      if (result._tag === "Failure" && reported === next) reported = null;
    });
  };
  const unsubscribes = [
    appAtomRegistry.subscribe(reportTargetAtom, report),
    subscribeClientSettings(report),
    subscribeClientSettingsHydration(report),
  ];
  report();
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
