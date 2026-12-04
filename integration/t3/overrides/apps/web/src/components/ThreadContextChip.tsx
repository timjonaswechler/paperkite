import type { ThreadContextRecord } from "@t3tools/contracts/single-server";
import type { ProjectId } from "@t3tools/contracts/single-server";
import { projectRef as makeProjectRef } from "@t3tools/client-runtime/single-server/references";
import { Link, useNavigate } from "@tanstack/react-router";
import { MessagesSquareIcon } from "lucide-react";
import { useGT } from "gt-react";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useProject, useThreadShell } from "~/state/entities";
import { orchestration } from "~/state/orchestration";
import { useServerQuery } from "~/state/query";
import { ContextChip, ContextChipLabel } from "./ContextChip";
import { ProjectFavicon } from "./ProjectFavicon";
import { ThreadChipHoverCard } from "./ThreadChipHoverCard";
import { ThreadHoverCardPopup } from "./ThreadHoverCard";
import { Tooltip, TooltipTrigger } from "./ui/tooltip";
export function ThreadContextChip(props: {
  record: Pick<ThreadContextRecord, "threadId" | "title">;
  projectId?: ProjectId | null;
  copyMarkdown?: string;
  unreadable?: boolean;
}) {
  const gt = useGT();
  const { threadId } = props.record;
  const reachable = true;
  const shell = useThreadShell({
    threadId,
  });
  const lookup = useServerQuery(
    reachable && shell === null && props.projectId === undefined
      ? orchestration.threadLinkMetadata({
          threadIds: [threadId],
        })
      : null,
  );
  const metadata = lookup.data?.[threadId];
  const projectId = shell?.projectId ?? props.projectId ?? metadata?.projectId;
  const project = useProject(projectId ? makeProjectRef(projectId) : null);
  const title = shell?.title?.trim() || metadata?.title.trim() || props.record.title;
  const navigate = useNavigate();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ContextChip
            kind="thread"
            {...(props.unreadable
              ? {
                  state: "invalid" as const,
                }
              : {})}
            render={
              reachable ? (
                <Link
                  to="/threads/$threadId"
                  params={{
                    threadId,
                  }}
                  onClick={(event) => {
                    if (shell?.lineage.sideChat !== true || event.button !== 0) return;
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    // A side chat opens as a tab beside its parent, not as its own page.
                    event.preventDefault();
                    void navigate({
                      to: "/threads/$threadId",
                      params: buildThreadRouteParams(
                        resolveThreadOpenRoute(
                          {
                            threadId,
                          },
                          shell,
                        ),
                      ),
                    });
                  }}
                  draggable={false}
                />
              ) : (
                <span />
              )
            }
            aria-label={gt("Thread, {title}", {
              title,
            })}
            data-markdown-copy={props.copyMarkdown}
            className="no-underline"
          >
            {project ? (
              <ProjectFavicon project={project} className="size-[1em] self-center" />
            ) : (
              <MessagesSquareIcon />
            )}
            <ContextChipLabel>{title}</ContextChipLabel>
          </ContextChip>
        }
      />
      <ThreadHoverCardPopup side="top">
        <ThreadChipHoverCard
          title={title}
          project={project}
          shell={shell}
          unreadable={props.unreadable === true}
        />
      </ThreadHoverCardPopup>
    </Tooltip>
  );
}
