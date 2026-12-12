import { PRODUCT_NAME } from "./paperkite/productName";
import { formatAppDisplayName, resolveWebAppStageLabel } from "./branding.logic";

const hostedAppChannel = import.meta.env.VITE_HOSTED_APP_CHANNEL?.trim().toLowerCase();

export const HOSTED_APP_CHANNEL =
  hostedAppChannel === "latest" || hostedAppChannel === "nightly" ? hostedAppChannel : null;
export const APP_BASE_NAME = PRODUCT_NAME;
export const APP_STAGE_LABEL = resolveWebAppStageLabel({
  hostedAppChannel: HOSTED_APP_CHANNEL,
  development: import.meta.env.DEV,
});
export const APP_DISPLAY_NAME = formatAppDisplayName({
  baseName: APP_BASE_NAME,
  stageLabel: APP_STAGE_LABEL,
});
export const APP_VERSION = import.meta.env.APP_VERSION || "0.0.0";
