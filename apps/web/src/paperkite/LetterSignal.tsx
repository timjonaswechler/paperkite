import { isWriting, type LetterStatus } from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  MessageCircleQuestionIcon,
  WifiOffIcon,
} from "lucide-react";
import { cn } from "../lib/utils";
import { WorkingDuration } from "./ThreadTime";

export function LetterSignal({
  letter,
  offline,
  disabled,
  onOpen,
}: {
  letter: LetterStatus | undefined;
  offline: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const gt = useGT();
  if (!letter) return null;
  const needsInput =
    letter.state === "posting" || letter.state === "background" || letter.state === "incomplete";
  const writing = isWriting(letter);
  const review = letter.state === "review";
  const Icon = offline
    ? WifiOffIcon
    : needsInput
      ? MessageCircleQuestionIcon
      : review
        ? CircleCheckIcon
        : letter.state === "queued"
          ? CircleDotDashedIcon
          : writing
            ? CircleDashedIcon
            : CircleAlertIcon;
  const label = offline
    ? gt("Offline")
    : needsInput
      ? gt("Input", { $context: "thread status: needs user input" })
      : review
        ? gt("Review", { $context: "check job details" })
        : letter.state === "queued"
          ? gt("Waiting", { $context: "thread status" })
          : writing
            ? gt("Writing")
            : gt("Failed", { $context: "thread status" });
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onOpen}
      className={cn(
        "absolute top-1/2 right-1 flex max-w-24 -translate-y-1/2 cursor-pointer flex-col items-end rounded-md px-1.5 py-1 text-2xs hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        offline
          ? "text-muted-foreground"
          : needsInput
            ? "text-warning-foreground"
            : review
              ? "text-success-foreground"
              : writing
                ? "text-info-foreground"
                : "text-error-foreground",
      )}
    >
      <span className="text-sidebar-muted-foreground">{gt("Cover letter")}</span>
      <span className="inline-flex max-w-full items-center gap-1">
        <Icon className="size-3 shrink-0" />
        <span className="truncate">{label}</span>
        {!offline && letter.state === "running" && <WorkingDuration startedAt={letter.startedAt} />}
      </span>
    </button>
  );
}
