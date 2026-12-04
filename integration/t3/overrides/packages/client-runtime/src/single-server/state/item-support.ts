import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/single-server";
import * as Core from "../../core/itemSupport.ts";
export type V2ItemSupport = Core.V2ItemSupport<OrchestrationV2ThreadProjection>;
export const EMPTY_V2_ITEM_SUPPORT: V2ItemSupport = Core.EMPTY_V2_ITEM_SUPPORT;
export const resolveV2ItemSupport = Core.resolveV2ItemSupport<OrchestrationV2ThreadProjection>;
export const v2ItemSupportEqual = Core.v2ItemSupportEqual<OrchestrationV2ThreadProjection>;
