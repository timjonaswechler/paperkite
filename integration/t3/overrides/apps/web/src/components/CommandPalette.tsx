import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { decodeMsg, msg, T, useGT, useMessages, Var } from "gt-react";
import { m, type MessageResolver } from "../i18n/messages";
import { ThreadContextDragGhost } from "./chat/ThreadContextDragGhost";
import { openUseInAnotherApp } from "./mcp/UseInAnotherAppDialog";
import {
  projectRef as makeProjectRef,
  threadRef as makeThreadRef,
} from "@t3tools/client-runtime/single-server/references";
import { threadChipCopyTarget } from "../lib/threadReference";
import {
  createBrowseNavigationCoordinator,
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
  getFilesystemBrowseTabCompletion,
} from "@t3tools/client-runtime/single-server/state/filesystem";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import {
  AuthOrchestrationOperateScope,
  AuthFilesystemReadScope,
  type FilesystemBrowseResult,
} from "@t3tools/contracts/single-server";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ChartNoAxesColumnIcon,
  CornerLeftUpIcon,
  FileSearchIcon,
  FolderIcon,
  FolderPlusIcon,
  MessageSquareDashedIcon,
  LinkIcon,
  MessageSquareIcon,
  PaletteIcon,
  RotateCcwIcon,
  SettingsIcon,
  MonitorIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  TextSearchIcon,
  WorkflowIcon,
} from "lucide-react";
import { openThreadFind } from "./chat/threadFindStore";
import { dispatchPreviewAction } from "./preview/previewActionBus";
import { previewBridge } from "./preview/previewBridge";
import {
  useDeferredValue,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { LegendListRef } from "@legendapp/list/react";
import { useAtomValue } from "@effect/atom-react";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { copyThreadReference } from "../lib/copyThreadReference";
import {
  queueWorkspaceFocusFromPalette,
  restoreWorkspaceFocusFromPalette,
} from "../lib/workspaceFocus";
import { composerPromptLink, copyPromptLink } from "./promptLinks/copyPromptLink";
import { useClientSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import { readLocalApi } from "../localApi";
import { filesystem, useFilesystemReadAccess } from "../state/filesystem";
import { projectCommands } from "../state/projects";
import { useServerQuery } from "../state/query";
import { server } from "../state/server";
import { threadCommands } from "../state/threads";
import { readServerScope, useServerScope } from "~/state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useScratchProject } from "../hooks/useScratchProject";
import { useWorkflowsAvailable } from "./workflows/useWorkflowsAvailable";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { reportProjectFailure, useProjectPin } from "../hooks/useProjectGroupUpdate";
import { useServerProviders, useServer, readServer } from "../state/environments";
import {
  useServerHiding,
  useDelegatedUnderParent,
  useHiddenThreadKeys,
  useThreadRefs,
  useProjects,
  useVisibleThreadShells,
} from "../state/entities";
import { isShownUnderParent } from "../state/threadShells";
import {
  resolveThreadActionProjectRef,
  startNewThreadFromContext,
  threadHasStarted,
} from "../lib/chatThreadActions";
import {
  appendBrowsePathSegment,
  getAddProjectInitialQuery,
  findProjectByPath,
  getBrowseDirectoryPath,
  hasTrailingPathSeparator,
  inferProjectTitleFromPath,
  isExplicitRelativeProjectPath,
  isFilesystemBrowseQuery,
  isScratchProject,
  isUnsupportedWindowsProjectPath,
  resolveProjectPathForDispatch,
} from "@t3tools/client-runtime/single-server/state/projects";
import { resolvePastedPath } from "@t3tools/shared/path";
import {
  dispatchCommandPalette,
  getCommandPaletteReturnFocus,
  useCommandPaletteMount,
  useCommandPaletteStore,
} from "../commandPaletteStore";
import { selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import {
  getLatestThreadForProject,
  sortThreads,
} from "@t3tools/client-runtime/single-server/state/thread-sort";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { cn, getLocalFileManagerName, isMacPlatform, newProjectId } from "../lib/utils";
import { buildThreadRouteParams } from "../threadRoutes";
import { useAvailableSettingsSearchItems } from "./settings/useAvailableSettingsSearchItems";
import {
  visibleLinkedThreads,
  resolveCommandPaletteProject,
  ADDON_ICON_CLASS,
  browseInputEndPaddingClass,
  buildBrowseGroups,
  buildRootGroups,
  buildLinkedThreadActionItems,
  buildCommandPaletteRows,
  enumerateCommandPaletteItems,
  newThreadNoProjectIndex,
  findHighlightedCommandPaletteItem,
  filterCommandPaletteGroups,
  buildNestedSearchItems,
  getCommandPaletteInputPlaceholder,
  getCommandPaletteMode,
  ITEM_ICON_CLASS,
  RECENT_THREAD_LIMIT,
  createCommandPaletteSearchState,
  getEnvironmentBrowsePlatform,
  reduceCommandPaletteSearchState,
  type CommandPaletteActionItem,
  type CommandPaletteOpenIntent,
  type CommandPaletteProject,
  type CommandPaletteReturnContext,
  type CommandPaletteSubmenuItem,
  type CommandPaletteView,
  type CommandPaletteGroup,
  type SearchOverlayMode,
} from "./CommandPalette.logic";
import { CommandPaletteContent, type PendingInputSelection } from "./CommandPaletteContent";
import {
  selectCommandPaletteClientSettings,
  useProjectLookups,
  useSortedProjectGroups,
} from "./CommandPaletteLookups";
import {
  buildNewThreadInProjectItems,
  buildProjectSearchItems,
} from "./CommandPaletteProjectItems";
import { CommandPaletteSubmitButton } from "./CommandPaletteAddProject";
import { useCommandPaletteThreadItems } from "./CommandPaletteThreadItems";
import { useCommandPaletteThemeItems } from "./CommandPaletteThemeItems";
import {
  CommandPaletteVirtualizedResults,
  scrollCommandPaletteRowIntoView,
} from "./CommandPaletteResults";
import { ProjectFilePicker } from "./files/ProjectFilePicker";
import { ProjectContentSearchDialog } from "./search/ProjectContentSearchDialog";
import { settingsForThisPlatform, SETTINGS_SECTION_LABELS } from "./settings/settingsSearch";
import { primaryServerKeybindingsAtom as serverKeybindingsAtom } from "../state/server";
import { resolveShortcutCommand, threadJumpIndexFromCommand } from "../keybindings";
import { CommandDialog, CommandDialogPopup, CommandFooterAction } from "./ui/command";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { ComposerHandleContext, useComposerHandleContext } from "../composerHandleContext";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import {
  isPickableProjectMember,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import { buildSidebarProjectPickerEntries } from "../sidebarProjectGrouping";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { threadRecentUse } from "@t3tools/shared/paletteSearch";
const EMPTY_BROWSE_ENTRIES: FilesystemBrowseResult["entries"] = [];
const ADD_PROJECT_ENTRY_GROUP = "add-project";
const NEW_THREAD_IN_GROUP = "projects";

/** The submenu an open intent starts in; its groups resolve while rendering. */
function openIntentView(
  intent: CommandPaletteOpenIntent | null,
  resolve: MessageResolver,
): CommandPaletteView | null {
  switch (intent?.kind) {
    case "add-project":
      return {
        addonIcon: <FolderPlusIcon className={ADDON_ICON_CLASS} />,
        groups: [
          {
            value: ADD_PROJECT_ENTRY_GROUP,
            label: "",
            items: [],
          },
        ],
      };
    case "new-thread-in":
      return {
        addonIcon: <SquarePenIcon className={ADDON_ICON_CLASS} />,
        groups: [
          {
            value: NEW_THREAD_IN_GROUP,
            label: resolve(msg("Projects")),
            items: [],
          },
        ],
      };
    case "change-theme":
      return {
        addonIcon: <PaletteIcon className={ADDON_ICON_CLASS} />,
        groups: [
          {
            value: "themes",
            label: resolve(msg("Change theme")),
            items: [],
          },
        ],
      };
    case "search":
    case undefined:
      return null;
  }
}
const NEW_THREAD_NO_PROJECT_VALUE = "new-thread-in:no-project";
export function CommandPalette({ children }: { children: ReactNode }) {
  useCommandPaletteMount();
  const state = useCommandPaletteStore();
  const setOpen = (open: boolean) =>
    dispatchCommandPalette({
      _tag: "SetOpen",
      open,
    });
  const openChildSearch = (mode: "files" | "content", context: CommandPaletteReturnContext) =>
    dispatchCommandPalette({
      _tag: "OpenChildSearch",
      mode,
      context,
    });
  const composerHandleRef = useRef<ChatComposerHandle | null>(null);
  return (
    <ComposerHandleContext value={composerHandleRef}>
      <ThreadContextDragGhost />
      <CommandDialog
        open={state.open}
        onOpenChange={(open, eventDetails) => {
          if (!open && eventDetails.reason === "escape-key" && state.mode !== "command") {
            eventDetails.cancel();
            dispatchCommandPalette({
              _tag: "BackToCommand",
            });
            return;
          }
          setOpen(open);
        }}
      >
        <div className="contents" inert={state.open}>
          {children}
        </div>
        <CommandPaletteDialog
          mode={state.mode}
          session={state.session}
          openIntent={state.openIntent}
          setOpen={setOpen}
          openChildSearch={openChildSearch}
          initialContext={state.restoredSearch}
        />
      </CommandDialog>
    </ComposerHandleContext>
  );
}
function CommandPaletteDialog(props: {
  readonly mode: SearchOverlayMode;
  readonly session: number;
  readonly openIntent: CommandPaletteOpenIntent | null;
  readonly setOpen: (open: boolean) => void;
  readonly openChildSearch: (
    mode: "files" | "content",
    context: CommandPaletteReturnContext,
  ) => void;
  readonly initialContext: CommandPaletteReturnContext | undefined;
}) {
  const gt = useGT();
  const composerHandleRef = useComposerHandleContext();
  return (
    <CommandDialogPopup
      aria-label={
        props.mode === "files"
          ? gt("File picker")
          : props.mode === "content"
            ? gt("Search project contents")
            : gt("Command palette")
      }
      className={cn("overflow-hidden", props.mode === "content" && "h-105")}
      data-command-palette="true"
      data-palette-mode={props.mode}
      data-testid="command-palette"
      finalFocus={() => {
        if (restoreWorkspaceFocusFromPalette()) return false;
        const returnFocus = getCommandPaletteReturnFocus();
        if (returnFocus === false) return false;
        const composer = composerHandleRef?.current;
        // Behind the Settings modal the composer is inert and cannot take focus.
        if (!composer || document.querySelector("[data-app-modal]")) return returnFocus;
        composer.focusAtEnd();
        return false;
      }}
      onBackdropPointerDown={() => {
        props.setOpen(false);
      }}
    >
      {props.mode === "files" ? (
        <ProjectFilePicker setOpen={props.setOpen} />
      ) : props.mode === "content" ? (
        <ProjectContentSearchDialog onOpenChange={props.setOpen} />
      ) : (
        <OpenCommandPaletteDialog
          key={props.session}
          openIntent={props.openIntent}
          setOpen={props.setOpen}
          openChildSearch={props.openChildSearch}
          initialContext={props.initialContext}
        />
      )}
    </CommandDialogPopup>
  );
}
function OpenCommandPaletteDialog(props: {
  readonly openIntent: CommandPaletteOpenIntent | null;
  readonly setOpen: (open: boolean) => void;
  readonly openChildSearch: (
    mode: "files" | "content",
    context: CommandPaletteReturnContext,
  ) => void;
  readonly initialContext: CommandPaletteReturnContext | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const pathname = useLocation({
    select: (location) => location.pathname,
  });
  const { openChildSearch, setOpen } = props;
  // Keyed by palette session: the intent and restored search only seed this
  // mount, and closing must not change what the closing palette shows.
  const [initialSearch] = useState(
    () =>
      props.initialContext ?? {
        query: props.openIntent?.kind === "search" ? props.openIntent.query : "",
        linkedThreadSearch: props.openIntent?.kind === "search" ? props.openIntent : null,
      },
  );
  const linkedThreadSearch = initialSearch.linkedThreadSearch;
  // Rows were captured when the palette opened; drop any hidden since then.
  const hiddenKeys = useHiddenThreadKeys();
  const hidingAnywhere = useServerHiding();
  const linkedThreadRefs = useThreadRefs();
  const [searchState, dispatchSearch] = useReducer(reduceCommandPaletteSearchState, null, () => {
    const view = props.initialContext ? null : openIntentView(props.openIntent, messages);
    return view
      ? {
          query: "",
          views: [
            {
              view,
              parentQuery: "",
            },
          ],
        }
      : createCommandPaletteSearchState(initialSearch.query);
  });
  const { query, views: viewStack } = searchState;
  const setQuery = (query: string) =>
    dispatchSearch({
      type: "query",
      query,
    });
  const deferredQuery = useDeferredValue(query);
  const isActionsOnly = deferredQuery.startsWith(">");
  const [highlightedItemValue, setHighlightedItemValue] = useState<string | null>(null);
  const resultListRef = useRef<LegendListRef | null>(null);
  // A pushed view drops the typed highlight until the user moves it again.
  const highlightClearedRef = useRef(viewStack.length > 0);
  // Entering or leaving browse mode remounts the input; carry the caret across it.
  const remountSelectionRef = useRef<PendingInputSelection | null>(null);
  function clearTypedHighlight(): void {
    highlightClearedRef.current = true;
    setHighlightedItemValue(null);
  }
  const clientSettings = useClientSettings(selectCommandPaletteClientSettings);
  const createProject = useAtomCommand(projectCommands.create, {
    reportFailure: false,
  });
  const updateProject = useOrchestrationCommand(projectCommands.update, {
    label: "project unarchive",
  });
  const { scratchWorkspaceRootFor, startScratchThread } = useScratchProject();
  const loadBrowsePath = useAtomQueryRunner(filesystem.browse, {
    reportFailure: false,
    reportDefect: false,
  });
  const stopThreadSession = useAtomCommand(threadCommands.stopSession, {
    reportFailure: false,
  });
  const refreshProviders = useAtomCommand(server.refreshProviders, {
    reportFailure: false,
  });
  const currentServer = useServer();
  const availableSettingsSearchItems = useAvailableSettingsSearchItems();
  const { activeDraftThread, activeThread, defaultProjectRef, handleNewThread } =
    useHandleNewThread();
  const paletteRouteTarget = useThreadRouteTarget();
  const projects = useProjects();
  const referenceThreadRef = activeThread ? makeThreadRef(activeThread.id) : null;
  const workflowsReachable = useWorkflowsAvailable();
  const activeThreadReferenceCopyTarget =
    referenceThreadRef === null
      ? null
      : threadChipCopyTarget(
          referenceThreadRef,
          activeThread?.title ?? "",
          window.location.origin,
          messages,
        );
  const copyActiveThreadReference = async () => {
    if (activeThreadReferenceCopyTarget === null) return;
    await copyThreadReference(activeThreadReferenceCopyTarget);
  };
  // Threads the sidebar shows under their parent open there, so opening a project never lands on one.
  const delegatedUnderParent = useDelegatedUnderParent();
  const threads = useVisibleThreadShells().filter(
    (thread) =>
      !isShownUnderParent(
        {
          threadId: thread.id,
        },
        thread.lineage,
        delegatedUnderParent,
      ),
  );
  const keybindings = useAtomValue(serverKeybindingsAtom);
  const serverProviders = useServerProviders();
  const { changeThemeItem, changeAppearanceItem, themeEditorItem } = useCommandPaletteThemeItems();
  const currentView = viewStack.at(-1)?.view ?? null;
  const threadSearchQuery = currentView === null && !isActionsOnly ? deferredQuery : "";
  const [browseGeneration, setBrowseGeneration] = useState(0);
  const [browseNavigation] = useState(createBrowseNavigationCoordinator);
  const [isPickingProjectFolder, setIsPickingProjectFolder] = useState(false);
  const projectGroups = useSortedProjectGroups();
  const contextualProjectRef = resolveThreadActionProjectRef({
    activeDraftThread,
    activeThread: activeThread ?? undefined,
    defaultProjectRef,
    handleNewThread,
  });
  const projectPickerEntries = buildSidebarProjectPickerEntries({
    groups: pickableProjectGroups(projectGroups),
    preferredProjectRef: contextualProjectRef,
  });
  const pickerProjects = projectPickerEntries.map(({ group, targetProject }) => ({
    ...targetProject,
    displayName: group.displayName,
  }));
  const projectGroupByTargetKey = new Map(
    projectPickerEntries.map(({ group, targetProject }) => [`${targetProject.id}`, group]),
  );
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();
  // A row's target record can change when another machine's copy loads, so the kept
  // order follows the project group instead.
  const rowOrderKey = (prefix: string) => (item: CommandPaletteActionItem) =>
    projectGroupByTargetKey.get(item.value.slice(prefix.length + 1))?.projectKey ?? item.value;
  const projectPin = (project: CommandPaletteProject) => {
    const group = projectGroupByTargetKey.get(`${project.id}`);
    return group && canPinProjectGroup(group)
      ? {
          name: group.displayName,
          pinned: group.pinned,
          toggle: () => toggleProjectGroupPin(group),
        }
      : null;
  };
  const canCreateProject = useServerScope(AuthOrchestrationOperateScope);
  const browseEnvironment = currentServer;
  const browseEnvironmentPlatform = getEnvironmentBrowsePlatform(
    browseEnvironment?.serverConfig?.environment.platform.os,
  );
  const canBrowsePaths = true;
  const browsePath = getFilesystemBrowsePath(query, browseEnvironmentPlatform, canBrowsePaths);
  const isBrowsing = browsePath.isBrowsing;
  const browseDirectoryPath = browsePath.directoryPath;
  const paletteMode = getCommandPaletteMode({
    currentView,
    isBrowsing,
  });
  const { projectByKey } = useProjectLookups();
  const activeThreadKey = activeThread ? activeThread.id : null;
  const previewPanelThreadRef = activeThread
    ? makeThreadRef(activeThread.id)
    : activeDraftThread
      ? makeThreadRef(activeDraftThread.threadId)
      : null;
  const activeThreadPreviewOpen = useRightPanelStore(
    (state) => selectActiveRightPanel(state.byThreadKey, previewPanelThreadRef) === "preview",
  );
  const supportsThreadFind = currentServer?.serverConfig?.threadFind === true;
  const currentProjectId = activeThread?.projectId ?? activeDraftThread?.projectId ?? null;
  const currentProject = resolveCommandPaletteProject(projectByKey, currentProjectId);
  const currentProjectCwd = currentProject?.workspaceRoot ?? null;
  const currentProjectCwdForBrowse = currentProjectCwd;
  const relativePathNeedsActiveProject =
    isExplicitRelativeProjectPath(query.trim()) && currentProjectCwdForBrowse === null;
  const browseAccess = useFilesystemReadAccess(messages);
  const hasBrowseTarget =
    isBrowsing && browsePath.directoryPath.length > 0 && !relativePathNeedsActiveProject;
  const browseQuery = useServerQuery(
    browseAccess.canReadFiles && hasBrowseTarget
      ? filesystem.browse({
          partialPath: browsePath.directoryPath,
          ...(currentProjectCwdForBrowse
            ? {
                cwd: currentProjectCwdForBrowse,
              }
            : {}),
        })
      : null,
  );
  const browseResult = browseQuery.data;
  const isBrowsePending = hasBrowseTarget && (browseAccess.isPending || browseQuery.isPending);
  const browseAccessError =
    hasBrowseTarget && !browseAccess.isPending && !browseAccess.canReadFiles
      ? (browseAccess.error ?? gt("This connection cannot browse host folders."))
      : null;
  const browseEntries = browseResult?.entries ?? EMPTY_BROWSE_ENTRIES;
  const { visibleEntries: visibleBrowseEntries, exactEntry: exactBrowseEntry } =
    filterFilesystemBrowseEntries(browseEntries, browsePath.filterQuery);
  const prefetchBrowsePath = async (
    partialPath: string,
    cwd: string | null = currentProjectCwdForBrowse,
  ): Promise<void> => {
    const environment = readServer();
    if (
      !readServerScope(AuthFilesystemReadScope) ||
      !(environment?.connection.phase === "connected")
    ) {
      return;
    }
    await loadBrowsePath({
      partialPath,
      ...(cwd
        ? {
            cwd,
          }
        : {}),
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates the browse navigation coordinator when the palette session unmounts
  useEffect(
    () => () => {
      browseNavigation.invalidate();
    },
    [browseNavigation],
  );
  const openProjectFromSearch = async (project: (typeof projects)[number]) => {
    const group = projectGroupByTargetKey.get(`${project.id}`);
    const groupedProjectKeys = group
      ? new Set(group.memberProjectRefs.map((projectRef) => `${projectRef.projectId}`))
      : null;
    // oxlint-disable-next-line react/purity -- runs in an event handler (oxc#27309)
    const now = new Date().toISOString();
    const openableThreads = threads.filter(
      (thread) =>
        thread.settledOverride !== "settled" &&
        !effectiveSnoozed(thread, {
          now,
        }),
    );
    const latestThread = groupedProjectKeys
      ? (sortThreads(
          openableThreads.filter(
            (thread) => thread.archivedAt === null && groupedProjectKeys.has(`${thread.projectId}`),
          ),
          clientSettings.sidebarThreadSortOrder,
        )[0] ?? null)
      : getLatestThreadForProject(
          openableThreads,
          project.id,
          clientSettings.sidebarThreadSortOrder,
        );
    if (latestThread) {
      await navigate({
        to: "/threads/$threadId",
        params: buildThreadRouteParams(makeThreadRef(latestThread.id)),
      });
      return;
    }
    await handleNewThread(makeProjectRef(project.id));
  };

  // Pinning from a row keeps rows in place while the palette is open.
  const projectSearchItems = useOrderWhileOpen(
    buildProjectSearchItems({
      projects: pickerProjects,
      projectGroupByTargetKey,
      runProject: openProjectFromSearch,
      pin: projectPin,
    }),
    rowOrderKey("project"),
    true,
  );
  const openingOrderThreadItems = useOrderWhileOpen(
    (() => {
      const isScratch = (project: CommandPaletteProject) =>
        isScratchProject(project, scratchWorkspaceRootFor());
      const currentEntry =
        currentProjectId === null
          ? undefined
          : projectPickerEntries.find((entry) => entry.isPreferred);
      const projectItems = buildNewThreadInProjectItems({
        projects: pickerProjects.filter((project) => !isScratch(project)),
        currentProjectKey: currentEntry ? `${currentEntry.targetProject.id}` : null,
        projectGroupByTargetKey,
        pin: projectPin,
        runProject: async (project) => {
          const group = projectGroupByTargetKey.get(`${project.id}`);
          const contextualProjectIsEligible =
            contextualProjectRef !== null &&
            group?.memberProjects.some(
              (member) =>
                member.id === contextualProjectRef.projectId && isPickableProjectMember(member),
            );
          await handleNewThread(
            contextualProjectIsEligible ? contextualProjectRef : makeProjectRef(project.id),
          );
        },
      });
      const noProjectIndex = newThreadNoProjectIndex(
        projectPickerEntries.map(({ group, targetProject, isPreferred }) => ({
          isScratch: isScratchProject(targetProject, scratchWorkspaceRootFor()),
          pinned: group.pinned,
          isPreferred,
        })),
      );
      return [
        ...projectItems.slice(0, noProjectIndex),
        {
          kind: "action" as const,
          value: NEW_THREAD_NO_PROJECT_VALUE,
          searchTerms: ["no project", "without project", "none"],
          title: gt("No project"),
          icon: <MessageSquareDashedIcon className={ITEM_ICON_CLASS} />,
          shortcutCommand: "chat.newWithoutProject" as const,
          run: () => startScratchThread(),
        },
        ...projectItems.slice(noProjectIndex),
      ];
    })(),
    rowOrderKey("new-thread-in"),
    true,
  );
  // Root search suggestions copy these numbers; the picker renumbers its shown rows below.
  const projectJumpItems = new Map(
    enumerateCommandPaletteItems(
      openingOrderThreadItems.filter((item) => item.value !== NEW_THREAD_NO_PROJECT_VALUE),
    ).map((item) => [item.value, item] as const),
  );
  const projectThreadItems = openingOrderThreadItems.map(
    (item) => projectJumpItems.get(item.value) ?? item,
  );
  const {
    threadItems: allThreadItems,
    threadMessageItems,
    now: searchNow,
    isSearchPending: isThreadSearchPending,
    isSearchFailed: isThreadSearchFailed,
  } = useCommandPaletteThreadItems({
    activeThread: activeThread ?? null,
    threadSearchQuery,
  });
  // Recent means used recently: written in or opened, whichever is later. The
  // open thread would always lead that list, so it is left out.
  const activeThreadValue = activeThread ? `thread:${activeThread.id}` : null;
  const recentThreadItems = allThreadItems
    .filter((item) => item.value !== activeThreadValue)
    .toSorted(
      (left, right) =>
        (right.threadSearch ? threadRecentUse(right.threadSearch) : 0) -
        (left.threadSearch ? threadRecentUse(left.threadSearch) : 0),
    )
    .slice(0, RECENT_THREAD_LIMIT);
  const pushPaletteView = useStableCallback((view: CommandPaletteView): void => {
    browseNavigation.invalidate();
    dispatchSearch({
      type: "push",
      view,
    });
    highlightClearedRef.current = true;
    setHighlightedItemValue(null);
  });
  function popView(): void {
    browseNavigation.invalidate();
    dispatchSearch({
      type: "back",
    });
    setHighlightedItemValue(null);
  }
  function handleQueryChange(nextQuery: string, source: EventTarget | null): void {
    browseNavigation.invalidate();
    clearTypedHighlight();
    const resolvedQuery = canBrowsePaths ? resolvePastedPath(query, nextQuery) : nextQuery;
    // A rewritten paste has no matching offsets, so its caret lands at the end.
    if (
      source instanceof HTMLInputElement &&
      resolvedQuery === nextQuery &&
      (canBrowsePaths && isFilesystemBrowseQuery(resolvedQuery, browseEnvironmentPlatform)) !==
        isBrowsing
    ) {
      remountSelectionRef.current = {
        value: resolvedQuery,
        start: source.selectionStart,
        end: source.selectionEnd,
        direction: source.selectionDirection,
      };
    }
    setQuery(resolvedQuery);
    if (nextQuery === "" && currentView?.initialQuery) {
      popView();
    }
  }
  const startAddProjectBrowse = async (): Promise<void> => {
    const server = readServer();
    if (
      !(server?.connection.phase === "connected") ||
      !readServerScope(AuthOrchestrationOperateScope)
    )
      return;
    const initialQuery = getAddProjectInitialQuery(
      server?.serverConfig?.settings.addProjectBaseDirectory,
    );
    const initialBrowsePath = getBrowseDirectoryPath(initialQuery);
    const view: CommandPaletteView = {
      addonIcon: <FolderPlusIcon className={ADDON_ICON_CLASS} />,
      groups: [],
      initialQuery,
    };
    await browseNavigation.run(
      () =>
        initialBrowsePath.length > 0
          ? prefetchBrowsePath(initialBrowsePath, currentProjectCwdForBrowse)
          : Promise.resolve(),
      () => {
        pushPaletteView(view);
      },
    );
  };
  const addProjectEntryGroups = (): ReadonlyArray<CommandPaletteGroup> => [
    {
      value: ADD_PROJECT_ENTRY_GROUP,
      label: "",
      items: [
        {
          kind: "action",
          value: "action:add-project:folder",
          searchTerms: ["local", "folder", "directory", "browse"],
          title: gt("Local folder"),
          description: gt("Browse a folder on disk"),
          icon: <FolderPlusIcon className={ITEM_ICON_CLASS} />,
          keepOpen: true,
          disabled: !canCreateProject || currentServer?.connection.phase !== "connected",
          run: startAddProjectBrowse,
        },
      ],
    },
  ];
  const actionItems: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [
    {
      kind: "action",
      value: "action:use-in-another-app",
      searchTerms: ["mcp", "another app", "connect"],
      title: gt("Use Paperkite in another app (MCP)"),
      icon: <LinkIcon className={ITEM_ICON_CLASS} />,
      disabled:
        currentServer?.connection.phase !== "connected" ||
        currentServer.serverConfig?.settings.publicMcpEnabled !== true,
      run: async () => openUseInAnotherApp(),
    },
  ];
  if (projects.length > 0) {
    const activeProjectTitle =
      projectPickerEntries.find((entry) => entry.isPreferred)?.group.displayName ??
      currentProject?.title ??
      null;
    if (activeProjectTitle && pathname !== "/chats") {
      actionItems.push({
        kind: "action",
        value: "action:new-thread",
        searchTerms: ["new thread", "chat", "create", "draft"],
        title: (
          <T>
            New thread in{" "}
            <span className="font-semibold">
              <Var>{activeProjectTitle}</Var>
            </span>
          </T>
        ),
        searchTitle: gt("New thread in {project}", {
          project: activeProjectTitle,
        }),
        icon: <SquarePenIcon className={ITEM_ICON_CLASS} />,
        shortcutCommand: "chat.newLocal",
        run: async () => {
          await startNewThreadFromContext({
            activeDraftThread,
            activeThread: activeThread ?? undefined,
            defaultProjectRef,
            handleNewThread,
          });
        },
      });
    }
    actionItems.push({
      kind: "submenu",
      value: "action:new-thread-in",
      searchTerms: ["new thread", "project", "pick", "choose", "select"],
      title: gt("New thread in..."),
      icon: <SquarePenIcon className={ITEM_ICON_CLASS} />,
      addonIcon: <SquarePenIcon className={ADDON_ICON_CLASS} />,
      groups: [
        {
          value: NEW_THREAD_IN_GROUP,
          label: gt("Projects"),
          items: projectThreadItems,
        },
      ],
    });
  }
  {
    actionItems.push({
      kind: "action",
      value: "action:new-thread-without-project",
      searchTerms: ["new thread", "no project", "without project", "none", "chat"],
      title: gt("New thread without a project"),
      icon: <MessageSquareDashedIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "chat.newWithoutProject",
      run: () => startScratchThread(),
    });
  }
  if (activeThreadKey !== null && supportsThreadFind) {
    actionItems.push({
      kind: "action",
      value: "find-current-thread",
      title: gt("Find in current thread"),
      searchTerms: ["find", "search", "messages", "plans"],
      icon: <TextSearchIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "chat.find",
      run: async () => {
        openThreadFind(activeThreadKey);
      },
    });
  }
  if (activeThreadPreviewOpen && previewBridge) {
    actionItems.push({
      kind: "action",
      value: "find-in-browser-page",
      title: gt("Find on page in browser"),
      searchTerms: ["find", "search", "browser", "preview", "page"],
      icon: <TextSearchIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "preview.find",
      run: async () => {
        dispatchPreviewAction("find");
      },
    });
  }
  const promptLinkTarget = paletteRouteTarget
    ? paletteRouteTarget.kind === "server"
      ? paletteRouteTarget.threadRef
      : paletteRouteTarget.draftId
    : null;
  const promptLinkProjectRef = activeThread ?? activeDraftThread;
  const promptLinkInput =
    promptLinkTarget === null || promptLinkProjectRef === null
      ? null
      : {
          target: promptLinkTarget,
          project: projects.find((project) => project.id === promptLinkProjectRef.projectId),
          providers: serverProviders,
          threadModelSelection: activeThread?.modelSelection ?? null,
          threadStarted: threadHasStarted(activeThread),
        };
  const plainPromptLink = promptLinkInput
    ? composerPromptLink({
        ...promptLinkInput,
        withContext: false,
      })
    : null;
  if (promptLinkInput !== null && plainPromptLink !== null) {
    actionItems.push({
      kind: "action",
      value: "action:copy-prompt-link",
      searchTerms: ["copy", "share", "prompt", "link"],
      title: gt("Copy prompt link"),
      icon: <LinkIcon className={ITEM_ICON_CLASS} />,
      run: () => copyPromptLink(plainPromptLink),
    });
  }
  if (activeThreadReferenceCopyTarget !== null) {
    actionItems.push({
      kind: "action",
      value: "action:copy-thread-reference",
      searchTerms: ["copy", "thread", "thread id", "reference"],
      title: gt("Copy thread"),
      description: activeThreadReferenceCopyTarget.description,
      icon: <LinkIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "thread.copyReference",
      run: copyActiveThreadReference,
    });
  }
  if (activeThread !== null) {
    const thread = activeThread;
    actionItems.push({
      kind: "action",
      value: "action:restart-agent-session",
      searchTerms: ["restart", "reset", "reload", "agent", "session", "skills", "plugins", "mcp"],
      title: gt("Restart agent session"),
      icon: <RotateCcwIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        if (thread.runtime !== null) {
          const stopped = await stopThreadSession({
            threadId: thread.id,
          });
          if (stopped._tag === "Failure") throw squashAtomCommandFailure(stopped);
        }
        toastManager.add({
          type: "success",
          title: gt("Agent session will restart"),
          description: gt("Your next message starts a fresh session."),
        });
        const project = projectByKey.get(thread.projectId);
        if (!project) return;
        const refreshed = await refreshProviders({
          instanceId: thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId,
          cwd: thread.worktreePath ?? project.workspaceRoot,
          fresh: true,
        });
        if (refreshed._tag === "Failure") throw squashAtomCommandFailure(refreshed);
      },
    });
  }
  actionItems.push({
    kind: "action",
    value: "action:open-file-picker",
    searchTerms: ["go to file", "open file", "file picker", "find file", "quick open"],
    title: gt("Go to file"),
    icon: <FileSearchIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    shortcutCommand: "filePicker.toggle",
    run: async () => {
      openChildSearch("files", {
        query,
        linkedThreadSearch,
      });
    },
  });
  actionItems.push({
    kind: "action",
    value: "action:search-project-contents",
    searchTerms: ["search project", "find in files", "grep", "content search", "text search"],
    title: gt("Search project contents"),
    icon: <TextSearchIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    shortcutCommand: "projectSearch.toggle",
    run: async () => {
      openChildSearch("content", {
        query,
        linkedThreadSearch,
      });
    },
  });
  const addProjectAction: CommandPaletteActionItem = {
    kind: "action",
    value: "action:add-project",
    searchTerms: ["add project", "folder", "directory", "browse"],
    title: gt("Add project"),
    icon: <FolderPlusIcon className={ITEM_ICON_CLASS} />,
    keepOpen: true,
    disabled: !canCreateProject || !(currentServer?.connection.phase === "connected"),
    run: startAddProjectBrowse,
  };
  actionItems.push(addProjectAction);
  actionItems.push(changeThemeItem);
  actionItems.push(changeAppearanceItem);
  actionItems.push(themeEditorItem);
  if (workflowsReachable) {
    actionItems.push({
      kind: "action",
      value: "action:workflows",
      searchTerms: ["workflows", "workflow", "runs", "automation", "definitions", "schedule"],
      title: gt("Open workflows"),
      icon: <WorkflowIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({
          to: "/workflows",
        });
      },
    });
  }
  actionItems.push({
    kind: "action",
    value: "action:usage",
    searchTerms: ["usage", "use", "tokens", "cost", "spend", "limits", "stats", "analytics"],
    title: gt("Open usage"),
    icon: <ChartNoAxesColumnIcon className={ITEM_ICON_CLASS} />,
    shortcutCommand: "usage.open",
    run: async () => {
      await navigate({
        to: "/usage",
      });
    },
  });
  for (const direction of [1, -1] as const) {
    const title =
      direction === 1 ? gt("Focus Next Workspace Area") : gt("Focus Previous Workspace Area");
    actionItems.push({
      kind: "action",
      value: `action:workspace-focus:${direction}`,
      title,
      searchTerms: [title, "accessibility", "navigation", "focus", "F6"],
      icon: <MonitorIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: direction === 1 ? "workspace.focusNext" : "workspace.focusPrevious",
      run: async () => {
        queueWorkspaceFocusFromPalette(direction);
      },
    });
  }
  actionItems.push({
    kind: "action",
    value: "action:settings",
    searchTerms: ["settings", "preferences", "configuration", "keybindings"],
    title: gt("Open settings"),
    icon: <SettingsIcon className={ITEM_ICON_CLASS} />,
    run: async () => {
      await navigate({
        to: "/settings",
      });
    },
  });

  // Every group, so an archived project's thread still opens its own settings.
  const currentProjectGroup =
    (contextualProjectRef
      ? projectGroups.find((group) =>
          group.memberProjectRefs.some((ref) => ref.projectId === contextualProjectRef.projectId),
        )
      : null) ?? null;
  if (currentProjectGroup && canPinProjectGroup(currentProjectGroup)) {
    actionItems.push({
      kind: "action",
      value: "action:project-pin",
      searchTerms: ["pin", "unpin", "project", "favorite"],
      title: currentProjectGroup.pinned ? gt("Unpin project") : gt("Pin project"),
      description: currentProjectGroup.displayName,
      icon: currentProjectGroup.pinned ? (
        <PinOffIcon className={ITEM_ICON_CLASS} />
      ) : (
        <PinIcon className={ITEM_ICON_CLASS} />
      ),
      run: async () => toggleProjectGroupPin(currentProjectGroup),
    });
  }
  const contextualProjectGroup = currentProjectGroup ?? projectGroups[0] ?? null;
  if (contextualProjectGroup) {
    actionItems.push({
      kind: "action",
      value: "action:project-settings",
      searchTerms: [
        "project",
        "settings",
        "name",
        "icon",
        "scripts",
        "model",
        "workspace",
        "grouping",
        "remove",
        "t3.json",
      ],
      title: gt("Project settings"),
      description: contextualProjectGroup.displayName,
      icon: <FolderIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({
          to: "/projects/$projectKey",
          params: {
            projectKey: contextualProjectGroup.id,
          },
        });
      },
    });
  }
  const rootGroups = buildRootGroups(
    {
      actionItems,
      recentThreadItems,
    },
    messages,
  );
  // Every setting goes to the palette's own matcher, so settings get the same
  // word starts and typo tolerance as threads.
  const settingsSearchItems: CommandPaletteActionItem[] = settingsForThisPlatform(
    availableSettingsSearchItems,
  ).map((item) => ({
    kind: "action",
    value: `setting:${item.id}`,
    // Matches the English and the displayed language, like the settings search.
    searchTerms: [
      item.title,
      SETTINGS_SECTION_LABELS[item.to],
      ...(item.searchTerms ?? []),
    ].flatMap((term) => [messages(term), decodeMsg(term)]),
    title: messages(item.title),
    description: gt("Settings · {section}", {
      section: messages(SETTINGS_SECTION_LABELS[item.to]),
    }),
    ...(item.secondary
      ? {
          secondary: true,
        }
      : {}),
    icon: <SettingsIcon className={ITEM_ICON_CLASS} />,
    run: async () => {
      await navigate({
        to: item.to,
        hash: item.targetId ?? item.id,
        replace: pathname === item.to,
        hashScrollIntoView: false,
      });
    },
  }));
  const activeGroups =
    currentView?.groups[0]?.value === ADD_PROJECT_ENTRY_GROUP
      ? addProjectEntryGroups()
      : currentView?.groups[0]?.value === NEW_THREAD_IN_GROUP
        ? [
            {
              value: NEW_THREAD_IN_GROUP,
              label: gt("Projects"),
              // Every project archived and no "No project" home leaves only adding one.
              items: projectThreadItems.length > 0 ? projectThreadItems : [addProjectAction],
            },
          ]
        : currentView?.groups[0]?.value === "themes"
          ? changeThemeItem.groups
          : currentView?.groups[0]?.value === "appearance"
            ? changeAppearanceItem.groups
            : (currentView?.groups ?? rootGroups);
  const isLinkedThreadSearch =
    linkedThreadSearch?.linkedThreads !== undefined && deferredQuery === linkedThreadSearch.query;
  const searchedGroups = filterCommandPaletteGroups(
    {
      activeGroups,
      query: deferredQuery,
      isInSubmenu: currentView !== null,
      ...(deferredQuery.trim().length > 0
        ? {
            allOptions: {
              rootGroups,
              nestedItems: buildNestedSearchItems(actionItems, deferredQuery),
            },
          }
        : {}),
      projectSearchItems: projectSearchItems,
      settingsSearchItems,
      threadSearchItems:
        isLinkedThreadSearch && linkedThreadSearch?.linkedThreads
          ? buildLinkedThreadActionItems(
              {
                ...linkedThreadSearch.linkedThreads,
                threads: visibleLinkedThreads(
                  linkedThreadSearch.linkedThreads.threads,
                  linkedThreadRefs,
                  hiddenKeys,
                  hidingAnywhere,
                ),
                query: linkedThreadSearch.query,
                icon: <MessageSquareIcon className={ITEM_ICON_CLASS} />,
                runThread: async (thread) => {
                  await navigate({
                    to: "/threads/$threadId",
                    params: buildThreadRouteParams(makeThreadRef(thread.id)),
                  });
                },
              },
              messages,
            )
          : allThreadItems,
      threadMessageItems: isLinkedThreadSearch ? [] : threadMessageItems,
      now: searchNow,
    },
    messages,
  );
  // Jump shortcuts number the project rows as shown, so a pin cannot move a number to another row.
  const filteredGroups = searchedGroups.map((group) => {
    if (group.value !== NEW_THREAD_IN_GROUP) return group;
    const jumpItems = new Map(
      enumerateCommandPaletteItems(
        group.items.filter(
          (item): item is CommandPaletteActionItem =>
            item.kind === "action" &&
            item.value !== NEW_THREAD_NO_PROJECT_VALUE &&
            item.value !== addProjectAction.value,
        ),
      ).map((item) => [item.value, item] as const),
    );
    return {
      ...group,
      items: group.items.map((item) => jumpItems.get(item.value) ?? item),
    };
  });
  const handleAddProjectForEnvironment = async (input: {
    readonly rawCwd: string;
    readonly platform: string;
    readonly currentProjectCwd: string | null;
  }) => {
    const environment = readServer();
    if (!(environment?.connection.phase === "connected")) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to add project"),
          description: gt("This connection cannot add projects."),
        }),
      );
      return;
    }
    const rawCwd = input.rawCwd;
    if (isUnsupportedWindowsProjectPath(rawCwd.trim(), input.platform)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to add project"),
          description: gt("Windows-style paths are only supported on Windows."),
        }),
      );
      return;
    }
    if (isExplicitRelativeProjectPath(rawCwd.trim()) && !input.currentProjectCwd) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to add project"),
          description: gt("Relative paths require an active project."),
        }),
      );
      return;
    }
    const cwd = resolveProjectPathForDispatch(rawCwd, input.currentProjectCwd);
    if (cwd.length === 0) return;
    const existing = findProjectByPath(projects, cwd);
    if (existing) {
      // Adding an archived project's folder again brings the project back.
      if (existing.archivedAt != null) {
        void updateProject({
          projectId: existing.id,
          archived: false,
        }).then((result) => reportProjectFailure(gt("Failed to unarchive project"), result));
      }
      const latestThread = getLatestThreadForProject(
        threads,
        existing.id,
        clientSettings.sidebarThreadSortOrder,
      );
      if (latestThread && latestThread.settledOverride !== "settled") {
        await navigate({
          to: "/threads/$threadId",
          params: buildThreadRouteParams(makeThreadRef(latestThread.id)),
        });
      } else {
        const navigationResult = await settlePromise(() =>
          handleNewThread(makeProjectRef(existing.id)),
        );
        if (navigationResult._tag === "Failure") {
          const error = squashAtomCommandFailure(navigationResult);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt("Failed to open project"),
              description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
            }),
          );
          return;
        }
      }
      setOpen(false);
      return;
    }
    if (!readServerScope(AuthOrchestrationOperateScope)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Cannot add project"),
          description: gt("This connection cannot add projects."),
        }),
      );
      return;
    }
    const projectId = newProjectId();
    const createResult = await createProject({
      projectId,
      title: inferProjectTitleFromPath(cwd),
      workspaceRoot: cwd,
      createWorkspaceRootIfMissing: true,
      defaultModelSelection: null,
    });
    if (createResult._tag === "Failure") {
      if (!isAtomCommandInterrupted(createResult)) {
        const error = squashAtomCommandFailure(createResult);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to add project"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
      return;
    }
    const navigationResult = await settlePromise(() => handleNewThread(makeProjectRef(projectId)));
    if (navigationResult._tag === "Failure") {
      const error = squashAtomCommandFailure(navigationResult);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to add project"),
          description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
        }),
      );
      return;
    }
    setOpen(false);
  };
  const handleAddProject = async (rawCwd: string) => {
    await handleAddProjectForEnvironment({
      rawCwd,
      platform: browseEnvironmentPlatform,
      currentProjectCwd: currentProjectCwdForBrowse,
    });
  };
  const browseTo = async (name: string): Promise<void> => {
    const nextQuery = appendBrowsePathSegment(browsePath.directoryPath, name);
    await browseNavigation.run(
      () => prefetchBrowsePath(getBrowseDirectoryPath(nextQuery)),
      () => {
        setHighlightedItemValue(null);
        setQuery(nextQuery);
        setBrowseGeneration((generation) => generation + 1);
      },
    );
  };
  const browseUp = async (): Promise<void> => {
    const parentPath = browsePath.parentPath;
    if (parentPath === null) {
      return;
    }
    await browseNavigation.run(
      () => prefetchBrowsePath(parentPath),
      () => {
        setHighlightedItemValue(null);
        setQuery(parentPath);
        setBrowseGeneration((generation) => generation + 1);
      },
    );
  };
  const resolvedAddProjectPath = hasTrailingPathSeparator(query)
    ? (browseResult?.parentPath ?? query.trim())
    : (exactBrowseEntry?.fullPath ?? query.trim());
  const canBrowseUp = !relativePathNeedsActiveProject && browsePath.canBrowseUp;
  const browseGroups = buildBrowseGroups(
    {
      browseEntries: visibleBrowseEntries,
      browseQuery: query,
      canBrowseUp,
      upIcon: <CornerLeftUpIcon className={ITEM_ICON_CLASS} />,
      directoryIcon: <FolderIcon className={ITEM_ICON_CLASS} />,
      browseUp,
      browseTo,
    },
    messages,
  );
  const displayedGroups = isBrowsing
    ? relativePathNeedsActiveProject
      ? []
      : browseGroups
    : filteredGroups;
  const resultRows = buildCommandPaletteRows(displayedGroups);
  const autoHighlightsFirstRow = !isBrowsing;
  const inputPlaceholder = getCommandPaletteInputPlaceholder(paletteMode, messages);
  const isSubmenu = paletteMode === "submenu" || paletteMode === "submenu-browse";
  const hasHighlightedBrowseItem = highlightedItemValue?.startsWith("browse:") ?? false;
  const canSubmitBrowsePath =
    isBrowsing &&
    !relativePathNeedsActiveProject &&
    canCreateProject &&
    browseEnvironment?.connection.phase === "connected";
  const willCreateProjectPath =
    canSubmitBrowsePath &&
    !isBrowsePending &&
    browseAccessError === null &&
    query.trim().length > 0 &&
    !hasHighlightedBrowseItem &&
    (hasTrailingPathSeparator(query) ? !browseResult : exactBrowseEntry === null);
  const useMetaForMod = isMacPlatform(navigator.platform);
  const submitModifierLabel = useMetaForMod ? "\u2318" : "Ctrl";
  const submitActionLabel = willCreateProjectPath ? gt("Create & Add") : gt("Add");
  const addShortcutLabel = hasHighlightedBrowseItem ? `${submitModifierLabel} Enter` : "Enter";
  const fileManagerName = getLocalFileManagerName(navigator.platform, messages);
  const canOpenProjectFromFileManager =
    isBrowsing && typeof window !== "undefined" && window.desktopBridge !== undefined;
  const fileManagerInitialPath = (() => {
    if (!canOpenProjectFromFileManager) {
      return undefined;
    }
    const trimmedQuery = query.trim();
    if (trimmedQuery.length === 0) {
      return undefined;
    }
    const initialPath = hasTrailingPathSeparator(query)
      ? (browseResult?.parentPath ?? trimmedQuery)
      : browseDirectoryPath || trimmedQuery;
    const resolvedPath = resolveProjectPathForDispatch(initialPath, currentProjectCwdForBrowse);
    return resolvedPath.length > 0 ? resolvedPath : undefined;
  })();
  function isPrimaryModifierPressed(event: KeyboardEvent<HTMLInputElement>): boolean {
    return useMetaForMod ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  }
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      // Confirming an IME candidate must not submit a path or select a row.
      (
        event as typeof event & {
          preventBaseUIHandler?: () => void;
        }
      ).preventBaseUIHandler?.();
      return;
    }
    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      context: {
        modelPickerOpen: false,
        editableFocus: true,
      },
    });
    if (command === "thread.pin") {
      const highlightedItem = findHighlightedCommandPaletteItem(
        displayedGroups,
        highlightedItemValue ??
          (autoHighlightsFirstRow ? (resultRows.itemValues[0] ?? null) : null),
      );
      if (highlightedItem?.kind === "action" && highlightedItem.pin) {
        event.preventDefault();
        event.stopPropagation();
        highlightedItem.pin.toggle();
        return;
      }
    }
    // Global new-thread handlers ignore shortcuts while the palette is open.
    const isJump = threadJumpIndexFromCommand(command ?? "") !== null;
    const isNewThread =
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229 &&
      (command === "chat.new" ||
        command === "chat.newLocal" ||
        command === "chat.newWithoutProject");
    const matchingItem =
      isJump || isNewThread
        ? displayedGroups
            .flatMap((group) => group.items)
            .find((item) => item.shortcutCommand === command)
        : undefined;
    if (isJump || matchingItem) {
      (
        event as typeof event & {
          preventBaseUIHandler?: () => void;
        }
      ).preventBaseUIHandler?.();
      event.preventDefault();
      event.stopPropagation();
      if (matchingItem) {
        executeItem(matchingItem);
      }
      return;
    }
    if (command === "thread.copyReference") {
      event.preventDefault();
      event.stopPropagation();
      if (activeThreadReferenceCopyTarget === null) return;
      setOpen(false);
      void copyActiveThreadReference();
      return;
    }
    // ChatView ignores shortcuts while the palette is open, so intercept find here.
    if (command === "chat.find" && activeThreadKey !== null && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      if (supportsThreadFind) openThreadFind(activeThreadKey);
      else
        toastManager.add({
          id: "thread-find-unavailable",
          title: gt("Thread search is unavailable on this server."),
          description: gt("Update the server to enable it."),
        });
      return;
    }
    const shouldSubmitBrowsePath =
      canSubmitBrowsePath &&
      event.key === "Enter" &&
      (!hasHighlightedBrowseItem || isPrimaryModifierPressed(event));
    if (shouldSubmitBrowsePath) {
      event.preventDefault();
      void handleAddProject(resolvedAddProjectPath);
      return;
    }
    if (event.key === "Backspace" && query === "" && isSubmenu) {
      event.preventDefault();
      popView();
      return;
    }
    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
    if (event.key === "Tab" && isBrowsing && !relativePathNeedsActiveProject) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      (
        event as typeof event & {
          preventBaseUIHandler?: () => void;
        }
      ).preventBaseUIHandler?.();
      event.preventDefault();
      if (highlightedItemValue === "browse:up") {
        void browseUp();
        return;
      }
      const highlightedEntry = visibleBrowseEntries.find(
        (entry) => `browse:${entry.fullPath}` === highlightedItemValue,
      );
      const completion = highlightedEntry
        ? {
            name: highlightedEntry.name,
            isComplete: true,
          }
        : getFilesystemBrowseTabCompletion(visibleBrowseEntries, browsePath.filterQuery);
      if (completion?.isComplete) {
        void browseTo(completion.name);
      } else if (completion) {
        setHighlightedItemValue(null);
        setQuery(`${browsePath.directoryPath}${completion.name}`);
      }
      return;
    }
    const firstItemValue = autoHighlightsFirstRow ? resultRows.itemValues[0] : undefined;
    if (
      event.key === "ArrowDown" &&
      highlightClearedRef.current &&
      firstItemValue &&
      !event.nativeEvent.isComposing
    ) {
      (
        event as typeof event & {
          preventBaseUIHandler?: () => void;
        }
      ).preventBaseUIHandler?.();
      event.preventDefault();
      highlightClearedRef.current = false;
      setHighlightedItemValue(firstItemValue);
      scrollCommandPaletteRowIntoView(
        resultListRef.current,
        resultRows.rowIndexByItemIndex[0] ?? 0,
        true,
      );
      return;
    }

    // Virtualization may unmount the highlighted row; handle Enter directly instead of Base UI's click.
    if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      const highlightedItem = findHighlightedCommandPaletteItem(
        displayedGroups,
        highlightedItemValue ?? firstItemValue ?? null,
      );
      if (highlightedItem) {
        (
          event as typeof event & {
            preventBaseUIHandler?: () => void;
          }
        ).preventBaseUIHandler?.();
        event.preventDefault();
        event.stopPropagation();
        executeItem(highlightedItem);
      }
    }
  }
  function executeItem(item: CommandPaletteActionItem | CommandPaletteSubmenuItem): void {
    if (item.disabled) {
      return;
    }
    if (item.kind === "submenu") {
      pushPaletteView(item);
      return;
    }
    if (!item.keepOpen) {
      setOpen(false);
    }
    void item.run().catch((error: unknown) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Unable to run command"),
          description: thrownErrorMessage(error, m) ?? gt("An unexpected error occurred."),
        }),
      );
    });
  }
  const handleOpenProjectFromFileManager = async () => {
    if (!canOpenProjectFromFileManager || isPickingProjectFolder) {
      return;
    }
    const api = readLocalApi();
    if (!api) {
      return;
    }
    setIsPickingProjectFolder(true);
    let pickedPath: string | null = null;
    try {
      pickedPath = await api.dialogs.pickFolder(
        fileManagerInitialPath
          ? {
              initialPath: fileManagerInitialPath,
            }
          : undefined,
      );
    } catch {
      setIsPickingProjectFolder(false);
      return;
    }
    setIsPickingProjectFolder(false);
    if (!pickedPath) return;
    await handleAddProject(pickedPath);
  };
  const submitButtonId = useId();
  const browseSubmitLabel = canCreateProject
    ? `${submitActionLabel} (${addShortcutLabel})`
    : gt("This connection cannot add projects.");
  const inputAccessory = isBrowsing ? (
    <CommandPaletteSubmitButton
      id={submitButtonId}
      label={submitActionLabel}
      shortcutLabel={addShortcutLabel}
      ariaLabel={browseSubmitLabel}
      tooltip={browseSubmitLabel}
      disabled={
        !canCreateProject ||
        !(browseEnvironment?.connection.phase === "connected") ||
        relativePathNeedsActiveProject
      }
      onSubmit={() => {
        if (relativePathNeedsActiveProject) {
          return;
        }
        void handleAddProject(resolvedAddProjectPath);
      }}
    />
  ) : null;
  const footerActionLabel =
    !canSubmitBrowsePath || hasHighlightedBrowseItem ? gt("Select") : undefined;
  const footerTrailing = canOpenProjectFromFileManager ? (
    <CommandFooterAction
      disabled={isPickingProjectFolder}
      onClick={() => {
        void handleOpenProjectFromFileManager();
      }}
    >
      {gt("Open in {app}", {
        app: fileManagerName,
      })}
    </CommandFooterAction>
  ) : isThreadSearchPending && !isLinkedThreadSearch && !isBrowsing ? (
    // In the footer, so the list keeps its height while message results may
    // still arrive below it.
    <span className="text-muted-foreground text-xs">
      <T>Searching messages…</T>
    </span>
  ) : null;
  return (
    <CommandPaletteContent
      key={`${viewStack.length}-${browseGeneration}-${isBrowsing}`}
      aria-label={gt("Command palette")}
      autoHighlight={autoHighlightsFirstRow ? "always" : false}
      footerActionLabel={footerActionLabel}
      footerTrailing={footerTrailing}
      inputAccessory={inputAccessory}
      inputProps={{
        className: isBrowsing
          ? browseInputEndPaddingClass({
              willCreateProjectPath,
              hasHighlightedBrowseItem,
            })
          : undefined,
        placeholder: inputPlaceholder,
        "aria-describedby": inputAccessory ? submitButtonId : undefined,
        ...(isSubmenu
          ? {
              startAddon: (
                <button
                  type="button"
                  className="flex cursor-pointer items-center"
                  aria-label={gt("Back")}
                  onClick={popView}
                >
                  <ArrowLeftIcon />
                </button>
              ),
            }
          : isBrowsing
            ? {
                startAddon: <FolderPlusIcon />,
              }
            : {}),
        onKeyDown: handleKeyDown,
      }}
      mode="none"
      items={resultRows.itemValues}
      virtualized
      onItemHighlighted={(value, eventDetails) => {
        if (eventDetails.reason === "none" && highlightClearedRef.current) return;
        highlightClearedRef.current = false;
        setHighlightedItemValue(typeof value === "string" ? value : null);
        const rowIndex = resultRows.rowIndexByItemIndex[eventDetails.index];
        if (eventDetails.reason === "keyboard" && rowIndex !== undefined) {
          scrollCommandPaletteRowIntoView(
            resultListRef.current,
            rowIndex,
            eventDetails.index === 0,
          );
        }
      }}
      onValueChange={(nextQuery, { event }) => handleQueryChange(nextQuery, event.target)}
      pendingSelectionRef={remountSelectionRef}
      showBackHint={isSubmenu}
      value={query}
    >
      {browseAccessError ? (
        <div role="alert" className="px-4 py-3 text-sm text-muted-foreground">
          {browseAccessError}
        </div>
      ) : isBrowsePending && browseResult === null ? (
        <div role="status" className="px-4 py-3 text-sm text-muted-foreground">
          <T>Loading folders...</T>
        </div>
      ) : null}
      <CommandPaletteVirtualizedResults
        rows={resultRows.rows}
        listRef={resultListRef}
        highlightedItemValue={highlightedItemValue}
        isActionsOnly={isActionsOnly}
        keybindings={keybindings}
        onExecuteItem={executeItem}
        {...(relativePathNeedsActiveProject
          ? {
              emptyStateMessage: gt("Relative paths require an active project."),
            }
          : willCreateProjectPath
            ? {
                emptyStateMessage: gt("Press Enter to create this folder and add it as a project."),
              }
            : isThreadSearchPending
              ? {
                  emptyStateMessage: gt("Searching thread messages…"),
                }
              : isThreadSearchFailed
                ? {
                    emptyStateMessage: gt("Couldn't search thread messages."),
                  }
                : {})}
      />
    </CommandPaletteContent>
  );
}
