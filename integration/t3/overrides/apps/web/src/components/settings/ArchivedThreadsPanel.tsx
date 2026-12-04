import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ContextMenuSource } from "@t3tools/contracts/single-server";
import { m as resolveMessage } from "~/i18n/messages";
import { contextMenuSourceOf } from "../../contextMenuSource";

import {
  threadKey as keyOfThread,
  threadRef,
} from "@t3tools/client-runtime/single-server/references";
import { presentThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { msg, T, useGT, useMessages } from "gt-react";
import { ArchiveIcon, ArchiveX, Trash2Icon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Spinner } from "~/components/ui/spinner";
import { observeIntersection } from "~/lib/observeIntersection";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useArchivedThreadSnapshot } from "../../lib/archivedThreadsState";
import { readLocalApi } from "../../localApi";
import { ProjectFavicon } from "../ProjectFavicon";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";

const ARCHIVE_ACTIONS = [
  {
    action: "unarchive",
    label: msg("Unarchive"),
    threadLabel: msg("Unarchive {title}"),
    failureTitle: msg("Failed to unarchive thread"),
    Icon: ArchiveX,
  },
  {
    action: "delete",
    label: msg("Delete", { $context: "verb, deletes a thread" }),
    threadLabel: msg("Delete {title}"),
    failureTitle: msg("Failed to delete thread"),
    Icon: Trash2Icon,
  },
] as const;
type ArchiveAction = (typeof ARCHIVE_ACTIONS)[number]["action"];
const ARCHIVED_ROW_CHUNK_SIZE = 50;
const ESTIMATED_ARCHIVED_ROW_PX = 67;
// Thousands of archived threads would mount at once, so each chunk of rows mounts only near the
// visible part of the settings scroller and otherwise keeps its last measured height.
function ArchivedThreadChunk(props: {
  readonly rowCount: number;
  readonly initiallyMounted: boolean;
  readonly renderRows: () => ReactNode;
}) {
  const { rowCount } = props;
  const [view, setView] = useState({
    near: props.initiallyMounted,
    rowHeight: ESTIMATED_ARCHIVED_ROW_PX,
  });
  return (
    <div
      ref={(node) => {
        if (!node) return;
        return observeIntersection(
          node,
          (entry) =>
            setView({
              near: entry.isIntersecting,
              rowHeight: entry.boundingClientRect.height / rowCount,
            }),
          { root: node.closest("[data-settings-page-scroll]"), rootMargin: "1200px 0px" },
        );
      }}
      className="*:not-first:border-t *:not-first:border-border/50"
      style={view.near ? undefined : { height: view.rowHeight * rowCount }}
    >
      {view.near ? props.renderRows() : null}
    </div>
  );
}
export function ArchivedThreadsPanel() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const { scope } = useSettingsScope();
  const { unarchiveThread, confirmAndDeleteThread } = useThreadActions();
  const pendingActionsRef = useRef(new Set<string>());
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const {
    snapshot: archivedSnapshot,
    error: archiveError,
    isLoading: isLoadingArchive,
    refresh: refreshArchivedThreads,
  } = useArchivedThreadSnapshot();
  const archivedGroups = (() => {
    const threads = archivedSnapshot?.threads.map((thread) => presentThreadShell(thread)) ?? [];
    const groups = new Map(
      (archivedSnapshot?.projects ?? [])
        .filter((project) => scope.kind !== "project" || project.id === scope.project.id)
        .map((project) => [
          project.id,
          {
            project,
            title: project.title,
            threads: threads.filter((thread) => thread.projectId === project.id),
          },
        ]),
    );
    const sortedGroups = [];
    let firstRow = 0;
    for (const [key, group] of groups) {
      sortedGroups.push({
        ...group,
        key,
        firstRow,
        threads: group.threads.toSorted((left, right) => {
          const leftKey = left.archivedAt ?? left.createdAt;
          const rightKey = right.archivedAt ?? right.createdAt;
          return rightKey.localeCompare(leftKey) || right.id.localeCompare(left.id);
        }),
      });
      firstRow += group.threads.length;
    }
    return sortedGroups;
  })();
  type ArchivedThread = (typeof archivedGroups)[number]["threads"][number];
  const reportFailure = (result: AtomCommandResult<unknown, unknown> | null, title: string) => {
    if (result?._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, resolveMessage) ?? error.message)
            : gt("An error occurred."),
      }),
    );
  };
  const handleThreadAction = async (action: ArchiveAction, thread: ArchivedThread) => {
    const target = threadRef(thread.id);
    const key = keyOfThread(target);
    // Context menus can outlive their render, so checks and cleanup use the live set.
    const pending = pendingActionsRef.current;
    if (pending.has(key)) return;
    pending.add(key);
    setPendingKeys(new Set(pending));
    const result = await settlePromise(async () => {
      const result = await (action === "unarchive"
        ? unarchiveThread(target)
        : confirmAndDeleteThread(target, thread.title));
      if (result._tag === "Success") refreshArchivedThreads();
      return result;
    }).finally(() => {
      pending.delete(key);
      setPendingKeys(new Set(pending));
    });
    reportFailure(
      result._tag === "Failure" ? result : result.value,
      m(ARCHIVE_ACTIONS.find((entry) => entry.action === action)!.failureTitle),
    );
  };
  const handleContextMenu = async (
    thread: ArchivedThread,
    position: {
      x: number;
      y: number;
    },
    source: ContextMenuSource,
  ) => {
    const pending = pendingActionsRef.current;
    if (pending.has(keyOfThread(threadRef(thread.id)))) return;
    const result = await settlePromise(async () => {
      const clicked = await readLocalApi()?.contextMenu.show(
        ARCHIVE_ACTIONS.map(({ action, label }) => ({
          id: action,
          label: m(label),
          destructive: action === "delete",
        })),
        position,
        source,
      );
      if (clicked === "unarchive" || clicked === "delete")
        await handleThreadAction(clicked, thread);
    });
    reportFailure(result, gt("Archived thread action failed"));
  };
  const renderRow = (thread: ArchivedThread) => {
    const threadKey = keyOfThread(threadRef(thread.id));
    return (
      <SettingsRow
        key={thread.id}
        className="rounded-none"
        onContextMenu={(event) => {
          event.preventDefault();
          void handleContextMenu(
            thread,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        title={thread.title}
        description={
          <span>
            <T>
              Archived <RelativeTime timestamp={thread.archivedAt ?? thread.createdAt} />
              {" \u00b7 Created "}
              <RelativeTime timestamp={thread.createdAt} />
            </T>
          </span>
        }
        control={
          <div className="flex shrink-0 items-center gap-2">
            {ARCHIVE_ACTIONS.map(({ action, label, threadLabel, Icon }) => (
              <Tooltip key={action}>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant={action === "delete" ? "destructive-outline" : "outline"}
                      size="icon-sm"
                      aria-label={m(threadLabel, { title: thread.title })}
                      disabled={pendingKeys.has(threadKey)}
                      onClick={() => void handleThreadAction(action, thread)}
                    />
                  }
                >
                  <Icon className="size-3.5" />
                </TooltipTrigger>
                <TooltipPopup>{m(label)}</TooltipPopup>
              </Tooltip>
            ))}
          </div>
        }
      />
    );
  };
  return (
    <SettingsPageContainer>
      {archivedGroups.length === 0 ? (
        <SettingsSection
          id={isLoadingArchive ? undefined : searchableSetting("archive").id}
          title={searchableSetting("archive").title}
        >
          <SettingsRow
            title={
              <span className="inline-flex items-center gap-2">
                {isLoadingArchive ? (
                  <Spinner size="sm" tone="muted" />
                ) : (
                  <ArchiveIcon className="size-3.5 text-muted-foreground" />
                )}
                {isLoadingArchive
                  ? gt("Loading archived threads")
                  : archiveError
                    ? gt("Could not load archived threads")
                    : gt("No archived threads")}
              </span>
            }
            description={
              isLoadingArchive
                ? gt("Checking connected environments.")
                : (archiveError ?? gt("Archived threads will appear here."))
            }
          />
        </SettingsSection>
      ) : (
        archivedGroups.map(({ key, project, title, firstRow, threads: projectThreads }, index) => (
          <SettingsSection
            key={key}
            id={index === 0 ? searchableSetting("archive").id : undefined}
            title={title}
            icon={<ProjectFavicon project={project} />}
          >
            {Array.from(
              { length: Math.ceil(projectThreads.length / ARCHIVED_ROW_CHUNK_SIZE) },
              (_, chunkIndex) => {
                const start = chunkIndex * ARCHIVED_ROW_CHUNK_SIZE;
                const rows = projectThreads.slice(start, start + ARCHIVED_ROW_CHUNK_SIZE);
                return (
                  <ArchivedThreadChunk
                    key={chunkIndex}
                    rowCount={rows.length}
                    initiallyMounted={firstRow + start < ARCHIVED_ROW_CHUNK_SIZE}
                    renderRows={() => rows.map(renderRow)}
                  />
                );
              },
            )}
          </SettingsSection>
        ))
      )}
    </SettingsPageContainer>
  );
}
