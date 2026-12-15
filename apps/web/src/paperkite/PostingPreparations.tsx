import {
  isAnalyzing,
  type PostingAnalysis,
  type PostingSummary,
} from "@t3tools/contracts/single-server/applications";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleStopIcon,
  Link2Icon,
  MessageCircleQuestionIcon,
  Trash2Icon,
  WifiOffIcon,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { CollapsibleSectionHeader } from "../components/ui/collapsible-section-header";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../components/ui/sidebar";
import { cn } from "../lib/utils";
import { PreparationSignal } from "./ApplicationSidebar";
import { WorkingDuration } from "./ThreadTime";

function signal(row: PostingSummary, offline: boolean, gt: ReturnType<typeof useGT>) {
  const attention = {
    Icon: MessageCircleQuestionIcon,
    color: "text-warning-foreground",
    priority: 0,
  };
  const failed = { Icon: CircleAlertIcon, color: "text-error-foreground", priority: 1 };
  if (offline) return { ...failed, Icon: WifiOffIcon, label: gt("Offline") };
  switch (row.state) {
    case "input":
      return { ...attention, label: gt("Input", { $context: "thread status: needs user input" }) };
    case "failed":
      return { ...failed, label: gt("Failed", { $context: "thread status" }) };
    case "timeout":
      return { ...failed, label: gt("Timed out") };
    case "interrupted":
      return { ...failed, label: gt("Interrupted") };
    case "review":
      return row.company.trim() && row.position.trim()
        ? {
            Icon: CircleCheckIcon,
            color: "text-success-foreground",
            priority: 2,
            label: gt("Review", { $context: "check job details" }),
          }
        : { ...attention, label: gt("Incomplete") };
    case "running":
      return {
        Icon: CircleDashedIcon,
        color: "text-info-foreground",
        priority: 3,
        label: gt("Analysis"),
      };
    case "queued":
      return {
        Icon: CircleDotDashedIcon,
        color: "text-muted-foreground",
        priority: 4,
        label: gt("Waiting", { $context: "thread status" }),
      };
    case "cancelled":
      return {
        Icon: CircleStopIcon,
        color: "text-muted-foreground",
        priority: 5,
        label: gt("Cancelled"),
      };
  }
}

function Status({ row, offline }: { row: PostingSummary; offline: boolean }) {
  const gt = useGT();
  const { Icon, color, label } = signal(row, offline, gt);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-2xs font-medium tabular-nums",
        color,
      )}
    >
      <Icon className="size-3.5" />
      {label}
      {!offline && row.state === "running" && <WorkingDuration startedAt={row.startedAt} />}
    </span>
  );
}

function leading(rows: readonly PostingSummary[], offline: boolean, gt: ReturnType<typeof useGT>) {
  return rows.reduce<PostingSummary | undefined>(
    (best, row) =>
      !best || signal(row, offline, gt).priority < signal(best, offline, gt).priority ? row : best,
    undefined,
  );
}

export function PreparationIndicator({
  rows,
  offline,
}: {
  rows: readonly PostingSummary[];
  offline: boolean;
}) {
  const gt = useGT();
  const lead = leading(rows, offline, gt);
  const position = (row: PostingSummary) =>
    row.position.trim() || gt("Job {id}", { id: row.id.slice(0, 6) });
  return (
    <>
      <span role="status" className="sr-only">
        {rows
          .map((row) =>
            [row.company || row.host, position(row), signal(row, offline, gt).label].join(" · "),
          )
          .join(". ")}
      </span>
      {lead && (
        <PreparationSignal>
          <span
            className={cn(
              "block size-2.5 rounded-full border-2 border-background bg-current",
              signal(lead, offline, gt).color,
            )}
          />
        </PreparationSignal>
      )}
    </>
  );
}

export function PostingPreparations({
  rows,
  offline,
  disabled,
  onOpen,
  onReload,
}: {
  rows: readonly PostingSummary[];
  offline: boolean;
  disabled: boolean;
  onOpen: (row: PostingSummary) => void;
  onReload: () => void;
}) {
  const gt = useGT();
  const [folded, setFolded] = useState(false);
  const title = gt("In preparation");
  const lead = leading(rows, offline, gt);
  const position = (row: PostingSummary) =>
    row.position.trim() || gt("Job {id}", { id: row.id.slice(0, 6) });
  return (
    <>
      {lead && (
        <div className="mb-1">
          <CollapsibleSectionHeader
            expanded={!folded}
            onClick={() => setFolded(!folded)}
            accessory={
              <span className="flex items-center gap-2 font-normal tabular-nums">
                {folded && <Status row={lead} offline={offline} />}
                {rows.length}
              </span>
            }
          >
            {title}
          </CollapsibleSectionHeader>
          {!folded && (
            <SidebarMenu>
              {rows.map((row) => (
                <SidebarMenuItem key={row.id}>
                  <SidebarMenuButton size="lg" disabled={disabled} onClick={() => onOpen(row)}>
                    {row.company ? <BriefcaseBusinessIcon /> : <Link2Icon />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1.5">
                        <span className="truncate">{row.company.trim() || row.host}</span>
                        <Status row={row} offline={offline} />
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {position(row)}
                      </span>
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )}
        </div>
      )}
      {offline && (
        <Button variant="ghost" size="sm" onClick={onReload}>
          <WifiOffIcon />
          {gt("Reconnect")}
        </Button>
      )}
    </>
  );
}

export function PreparationControls({
  job,
  offline,
  hasText,
  onAction,
}: {
  job: PostingAnalysis;
  offline: boolean;
  hasText: boolean;
  onAction: (action: "cancel" | "retry" | "analyzeText" | "discard") => void;
}) {
  const gt = useGT();
  const working = isAnalyzing(job);
  return (
    <div className="grid gap-2 border-b pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <Status row={job} offline={offline} />
        <span className="min-w-0 flex-1 text-xs text-muted-foreground wrap-anywhere">
          {job.url.split(/[?#]/)[0]}
        </span>
        {working ? (
          <Button type="button" variant="outline" size="sm" onClick={() => onAction("cancel")}>
            {gt("Stop analysis")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={gt("Discard draft")}
            onClick={() => onAction("discard")}
          >
            <Trash2Icon />
          </Button>
        )}
      </div>
      {!working && job.state !== "review" && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onAction("retry")}>
            {gt("Retry link")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!hasText}
            onClick={() => onAction("analyzeText")}
          >
            {gt("Analyze pasted text")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function Suggestion({
  value,
  proposal,
  apply,
}: {
  value: string;
  proposal: string | undefined;
  apply: (value: string) => void;
}) {
  const gt = useGT();
  if (!proposal || value === proposal) return null;
  return (
    <details className="min-w-0 text-xs text-muted-foreground">
      <summary className="cursor-pointer">{gt("Show suggestion")}</summary>
      <p className="my-2 whitespace-pre-wrap wrap-anywhere">{proposal}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => apply(proposal)}>
        {gt("Apply")}
      </Button>
    </details>
  );
}
