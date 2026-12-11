import { createServerClock } from "../core/serverClock.ts";
export * from "../core/renderClock.ts";
export const { recordServerClock, observeServerTime, toServerClock } = createServerClock();
