import type { DesktopUpdateChannel } from "@t3tools/contracts";
import { msg } from "gt-i18n";

export function desktopTrackMismatchText(mismatch: {
  readonly buildChannel: DesktopUpdateChannel;
  readonly savedChannel: DesktopUpdateChannel;
}): string {
  return msg(
    "This {build, select, nightly {Nightly} other {Stable}} build can't update from the {saved, select, nightly {Nightly} other {Stable}} track on its own. Switch the update track back to {build, select, nightly {Nightly} other {Stable}}, or use Review beside Update track to retry the switch to {saved, select, nightly {Nightly} other {Stable}}.",
    { build: mismatch.buildChannel, saved: mismatch.savedChannel },
  );
}
