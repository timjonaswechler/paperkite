import { msg, useMessages } from "gt-react";
import { toServerClock } from "@t3tools/client-runtime/single-server/clock";
import { formatWorkingDurationLabel } from "@t3tools/client-runtime/single-server/state/models";
import type { MessageResolver } from "../i18n/messages";
import { useNowMinute } from "../hooks/useNowMinute";
import { useNowSecond } from "../hooks/useNowSecond";
import { formatRelativeTime } from "../timestampFormat";

function compactSidebarTimeLabel(timestamp: string, nowMs: number, resolve: MessageResolver) {
  const parts = formatRelativeTime(timestamp, nowMs, resolve);
  if (parts === null) return "";
  return parts.suffix === null
    ? resolve(
        msg("now", {
          $context: "relative time",
        }),
      )
    : parts.value;
}

// Subscribes to the minute tick itself, so only the label re-renders each
// minute. The minute is passed as the clock so it is the formatter's input.
export function RelativeTimeLabel(props: { timestamp: string | null }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  return props.timestamp === null
    ? null
    : compactSidebarTimeLabel(props.timestamp, Date.parse(`${nowMinute}:00.000Z`), m);
}
export function WorkingDuration(props: { startedAt: string | null }) {
  const startedMs = props.startedAt !== null ? Date.parse(props.startedAt) : Number.NaN;
  if (Number.isNaN(startedMs)) return null;
  return <WorkingDurationLabel startedMs={startedMs} />;
}

// Self-ticking so only this span re-renders each second, not the whole row;
// the shared tick lands every working row's update in the same frame.
function WorkingDurationLabel(props: { startedMs: number }) {
  const nowMs = useNowSecond();
  const messages = useMessages();
  return (
    <span className="tabular-nums">
      {formatWorkingDurationLabel(toServerClock(nowMs) - props.startedMs, messages)}
    </span>
  );
}
