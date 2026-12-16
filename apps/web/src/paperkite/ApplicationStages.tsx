import type { LetterStatus } from "@paperkite/contracts/documents";
import { LetterSignal } from "./LetterSignal";
import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import type { Application } from "@t3tools/contracts/single-server/applications";
import { BriefcaseBusinessIcon } from "lucide-react";
import { useState } from "react";
import { CollapsibleSectionHeader } from "../components/ui/collapsible-section-header";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../components/ui/sidebar";
import { cn } from "../lib/utils";
import { readLocalApi } from "../localApi";

type Stage = Application["status"];

export function ApplicationStages({
  letters,
  offline,
  records,
  labels,
  selected,
  disabled,
  onSelect,
  onChange,
}: {
  records: readonly Application[];
  labels: Record<Stage, string>;
  selected: string | undefined;
  disabled: boolean;
  letters: ReadonlyMap<string, LetterStatus>;
  offline: boolean;
  onSelect: (id: string, area?: "cover") => void;
  onChange: (row: Application, stage: Stage) => void;
}) {
  const [collapsed, setCollapsed] = useState<Partial<Record<Stage, boolean>>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const stages = Object.keys(labels) as Stage[];
  const dragged = records.find((row) => row.id === dragId);
  function finishDrag() {
    setDragId(null);
    setOver(null);
  }
  async function chooseStage(row: Application, x: number, y: number) {
    const api = readLocalApi();
    if (!api || disabled) return;
    const result = await settlePromise(() =>
      api.contextMenu.show(
        stages.map((id) => ({ id, label: labels[id], checked: row.status === id })),
        { x, y },
      ),
    );
    if (result._tag === "Success" && result.value && result.value !== row.status) {
      onChange(row, result.value);
    }
  }
  const groups = stages.map((stage) => ({
    stage,
    rows: records.filter((row) => row.status === stage),
  }));
  // Reveal empty drop targets in the gap so populated groups stay under the pointer.
  const visible = groups.filter((group) => group.rows.length || dragged);
  if (dragged) {
    const rank = (group: (typeof groups)[number]) =>
      group.stage === "draft" ? 0 : group.rows.length ? 2 : 1;
    visible.sort((a, b) => rank(a) - rank(b));
  }
  const firstGroup = visible.find((group) => group.stage !== "draft");
  return visible.map(({ stage, rows }) => {
    const open = stage === "draft";
    const folded =
      !open &&
      (collapsed[stage] ??
        ((stage === "rejected" || stage === "withdrawn") &&
          !rows.some((row) => row.id === selected)));
    return (
      <div
        key={stage}
        className={cn(
          "mb-1 last:mb-0",
          stage === firstGroup?.stage && "mt-auto",
          over === stage && "rounded-lg bg-sidebar-row-hover",
        )}
        onDragOver={(event) => {
          if (!dragged || disabled || dragged.status === stage) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setOver(stage);
        }}
        onDragLeave={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          if (over === stage) setOver(null);
        }}
        onDrop={(event) => {
          if (!dragged || disabled || dragged.status === stage) return;
          event.preventDefault();
          finishDrag();
          onChange(dragged, stage);
        }}
      >
        {!rows.length ? (
          <div
            className={
              over === stage
                ? "px-2 py-1.5 text-xs text-primary"
                : "px-2 py-1.5 text-xs text-sidebar-muted-foreground"
            }
          >
            {labels[stage]}
          </div>
        ) : (
          !open && (
            <CollapsibleSectionHeader
              expanded={!folded}
              tone={over === stage ? "accent" : dragged ? "emphasized" : "muted"}
              accessory={<span className="font-normal tabular-nums">{rows.length}</span>}
              onClick={() => setCollapsed((current) => ({ ...current, [stage]: !folded }))}
            >
              {labels[stage]}
            </CollapsibleSectionHeader>
          )
        )}
        {!folded && rows.length > 0 && (
          <SidebarMenu>
            {rows.map((row) => (
              <SidebarMenuItem key={row.id}>
                <SidebarMenuButton
                  size="lg"
                  isActive={selected === row.id}
                  aria-current={selected === row.id ? "page" : undefined}
                  disabled={disabled}
                  draggable={!disabled}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-paperkite-application", row.id);
                    setDragId(row.id);
                  }}
                  onDragEnd={finishDrag}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    void chooseStage(row, event.clientX, event.clientY);
                  }}
                  onClick={() => onSelect(row.id)}
                >
                  <BriefcaseBusinessIcon />
                  <span className={cn("min-w-0 flex-1", letters.has(row.id) && "pr-24")}>
                    <span className="block truncate">{row.company}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.position}
                    </span>
                  </span>
                </SidebarMenuButton>
                <LetterSignal
                  letter={letters.get(row.id)}
                  offline={offline}
                  disabled={disabled}
                  onOpen={() => onSelect(row.id, "cover")}
                />
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        )}
      </div>
    );
  });
}
