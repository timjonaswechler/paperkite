import { ChatDocumentProvider } from "./documents/ChatDocumentReview";
import { useDiscardGuard } from "./documents/useDiscardGuard";
import { useApplicationLeave } from "./useApplicationLeave";
import {
  NewApplicationTemplates,
  useApplicationTemplates,
} from "./documents/NewApplicationTemplates";
import { DocumentSetup } from "./documents/TemplateImport";
import { Dialog, DialogPopup } from "../components/ui/dialog";
import { projectRef } from "@t3tools/client-runtime/single-server/references";
import { ProjectId } from "@t3tools/contracts/single-server";
import {
  Application,
  ApplicationInput,
  type ApplicationSave,
  ApplicationSaveResult,
  type AnalysisCommand,
  type PostingDraft,
  isAnalyzing,
  applicationProject,
  isApplicationProject,
} from "@t3tools/contracts/single-server/applications";
import { Link, useLocation, useMatches, useNavigate, useRouter } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  ClipboardPenLineIcon,
  MessagesSquareIcon,
  PencilIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import {
  useRef,
  useEffect,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import { readLocalApi } from "../localApi";
import { toastManager } from "../components/ui/toast";
import { useStableCallback } from "../hooks/useStableCallback";
import { usePostingAnalyses } from "./usePostingAnalyses";
import {
  PostingPreparations,
  PreparationControls,
  PreparationIndicator,
  Suggestion,
} from "./PostingPreparations";
import { ApplicationStages } from "./ApplicationStages";
import { ApplicationSubmissions } from "./ApplicationSubmissions";
import { ApplicationNavigation } from "./ApplicationNavigation";
import { ApplicationPicker, WorkspaceSidebar } from "./ApplicationSidebar";
import { SidebarGroup, SidebarInset, useSidebar } from "../components/ui/sidebar";
import { SidebarHeaderIconButton } from "../components/sidebar/SidebarThreadHeader";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { useScratchProject } from "../hooks/useScratchProject";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { Input } from "../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";
import { useComposerDraftStore } from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { getLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";
import { runtime } from "../lib/runtime";
import { randomUUID } from "../lib/utils";
import {
  readProject,
  useServerShellBootstrapped,
  useVisibleThreadShells,
  waitForProject,
} from "../state/entities";
import { projectCommands } from "../state/projects";
import { useAtomCommand } from "../state/use-atom-command";
import { serverConnection } from "../connection/catalog";

import { ApplicationPanel, ApplicationPanelControls, type PanelRequest } from "./ApplicationPanel";
const endpoint = "/api/paperkite/applications";
const selectionKey = "paperkite:selected-application";

declare module "@tanstack/react-router" {
  interface HistoryState {
    paperkiteApplication?: { id: string; area: string };
  }
}

const load = HttpClient.get(endpoint).pipe(
  Effect.flatMap(HttpClientResponse.filterStatusOk),
  Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Array(Application))),
);
function save(record: ApplicationSave) {
  return runtime.runPromise(
    HttpClientRequest.post(endpoint).pipe(
      HttpClientRequest.bodyJson(record),
      Effect.flatMap(HttpClient.execute),
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(ApplicationSaveResult)),
    ),
  );
}

function blank(id: string = randomUUID()): ApplicationInput {
  return {
    id,
    revision: 0,
    company: "",
    position: "",
    contact: "",
    deadline: "",
    status: "draft",
    posting: "",
    notes: "",
  };
}

export function ApplicationWorkspace({
  children: thread,
  routeProject,
  background,
  welcome: Welcome,
}: {
  children?: ReactElement;
  welcome?: ComponentType<{ onCreate: () => void }>;
  routeProject?: ProjectId | undefined;
  background: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const router = useRouter();
  const location = useLocation();
  // The location advances before the next thread or home view has mounted.
  const path = useMatches({ select: (matches) => matches.at(-1)?.pathname });
  const visit = path === location.pathname ? location.state.paperkiteApplication : undefined;
  const chats = path === "/chats" || (!!routeProject && !isApplicationProject(routeProject));
  const { isMobile, setOpenMobile, open, setOpen } = useSidebar();
  const [records, setRecords] = useState<readonly Application[] | null>(null);
  const [selection, setSelection] = useState(() =>
    getLocalStorageItem(selectionKey, Schema.String),
  );
  const discardRef = useRef<(() => void) | null>(null);
  const { guard: confirmDiscard, confirmation } = useDiscardGuard();
  const editingGuard = useDiscardGuard();
  const postingUrlInput = useRef<HTMLInputElement>(null);
  const companyInput = useRef<HTMLInputElement>(null);
  const analyses = usePostingAnalyses(!Welcome);
  const review = analyses.current;
  const [base, setEditing] = useState<ApplicationInput | null>(null);
  const [changes, setChanges] = useState<PostingDraft>({});
  const draft = { ...review?.draft, ...changes };
  const editing = review && base ? { ...base, ...review.proposal, ...draft } : base;
  const analyzing = review && isAnalyzing(review);
  // A successful POST consumes the analysis even if the response never reaches this tab.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const canContinue =
    !analyzing &&
    (!analyses.stale || unconfirmed) &&
    !!editing?.company.trim() &&
    !!editing.position.trim();
  function change(patch: PostingDraft) {
    if (review) setChanges({ ...changes, ...patch });
    else if (editing) setEditing({ ...editing, ...patch });
  }
  const templates = useApplicationTemplates(editing?.revision === 0 ? editing.id : null);
  const [step, setStep] = useState<"position" | "details">("position");
  const [postingUrl, setPostingUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panelRequest = useRef<PanelRequest | null>(null);
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [sections, setSections] = useState<Readonly<Record<string, string>>>({});
  const [submissionRequest, setSubmissionRequest] = useState<string | null>(null);
  const [request, setRequest] = useState(() => load);
  const createProject = useAtomCommand(projectCommands.create, { reportFailure: false });
  const openDraft = useNewThreadHandler();
  const ready = useServerShellBootstrapped();
  const threads = useVisibleThreadShells();
  const active = thread
    ? records?.find((row) => applicationProject(row.id) === routeProject)
    : visit && path === "/"
      ? records?.find((row) => row.id === visit.id)
      : (records?.find((row) => row.id === selection) ?? records?.[0]);
  const visibleId = !chats && !background && path === location.pathname ? active?.id : undefined;
  if (!thread && visibleId && selection !== visibleId) setSelection(visibleId);
  if (visit?.area && visit.id === visibleId && sections[visit.id] === undefined) {
    setSections({ ...sections, [visit.id]: visit.area });
  }
  if (base && base.revision !== 0 && base.id !== active?.id) setEditing(null);
  const area = (active && sections[active.id]) ?? "overview";
  const conversations = threads
    .filter(
      (thread) =>
        active &&
        thread.projectId === applicationProject(active.id) &&
        !thread.archivedAt &&
        !thread.lineage.sideChat &&
        !thread.lineage.parentThreadId,
    )
    // A native panel layout belongs to one route. Sending in another tab must not change its host.
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const statuses = {
    draft: gt("Open", { $context: "application stage" }),
    saved: gt("Saved", { $context: "application stage" }),
    sent: gt("Submitted"),
    interview: gt("Interview"),
    offer: gt("Offer"),
    rejected: gt("Rejected"),
    withdrawn: gt("Withdrawn"),
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load the server application list and cancel it when leaving the workspace
  useEffect(() => {
    if (Welcome) return;
    const controller = new AbortController();
    const signal = controller.signal;
    void runtime.runPromise(request, { signal }).then(
      (rows) => {
        if (!signal.aborted) setRecords(rows);
      },
      () => {
        if (!signal.aborted) setError("load");
      },
    );
    return () => controller.abort();
  }, [request, Welcome]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the current browser entry reloadable without adding a Back step for each section
  useEffect(() => {
    if (!visibleId || router.history.location.state.__TSR_key !== location.state.__TSR_key) return;
    if (location.pathname === "/") setLocalStorageItem(selectionKey, visibleId, Schema.String);
    else if (!visit && area === "overview") return;
    if (visit?.id === visibleId && visit.area === area) return;
    void navigate({
      to: ".",
      replace: true,
      search: true,
      hash: true,
      resetScroll: false,
      state: (previous) => ({ ...previous, paperkiteApplication: { id: visibleId, area } }),
    });
  }, [visibleId, area, visit, location, navigate, router]);

  function rememberApplication(id: string) {
    setSelection(id);
    setLocalStorageItem(selectionKey, id, Schema.String);
  }
  function selectArea(id: string, next: string) {
    setSections((current) => ({ ...current, [id]: next }));
  }
  function select(id: string, next?: string) {
    if (next) selectArea(id, next);
    panelRequest.current = null;
    setError("");
    if (thread || id !== active?.id) {
      void navigate({
        to: "/",
        state: { paperkiteApplication: { id, area: next ?? sections[id] ?? "overview" } },
        replace: !thread && !active,
      });
    }
  }
  function dismiss() {
    setUnconfirmed(false);
    analyses.setCurrent(null);
    setChanges({});
    setEditing(null);
    setError("");
  }
  async function analyze(command: AnalysisCommand) {
    if (busy) return;
    if (command.action === "discard") {
      const api = readLocalApi();
      if (!api) return;
      const confirmed = await settlePromise(() =>
        api.dialogs.confirm(gt("Discard this preparation and all its details?"), {
          variant: "destructive",
        }),
      );
      if (confirmed._tag !== "Success" || !confirmed.value) return;
    }
    function fail(message: string) {
      if (command.action === "read") toastManager.add({ type: "error", title: message });
      else setError(message);
    }
    setBusy(true);
    setError("");
    try {
      const result = await analyses.execute(command);
      if (result === "invalid") fail(gt("Enter a public HTTPS link."));
      else if (result === "duplicate")
        fail(gt("This link is already in preparation. Open it in the sidebar."));
      else if (result === "stale")
        fail(gt("This preparation changed. Reopen it from the sidebar."));
      else if (result === "discarded") {
        analyses.forget(command.id);
        dismiss();
      } else if (command.action === "read") {
        analyses.setCurrent(result);
        setStep("position");
        templates.refresh();
        setEditing(blank(result.id));
        if (isMobile) setOpenMobile(false);
      } else if (command.action === "cancel") {
        analyses.setCurrent(result);
      } else {
        dismiss();
        if (Welcome) await navigate({ to: "/", replace: true });
        else if ((isMobile || !open) && command.action !== "save") {
          const toast = toastManager.add({
            title: gt("In preparation"),
            description: result.company || result.host,
            data: { hideCopyButton: true },
            actionProps: {
              children: gt("Show sidebar"),
              onClick: () => {
                toastManager.close(toast);
                if (isMobile) setOpenMobile(true);
                else setOpen(true);
              },
            },
          });
        }
      }
    } catch {
      fail(gt("Could not confirm the action. Check the sidebar and try again."));
    }
    setBusy(false);
  }
  function startAnalysis() {
    if (!editing || !postingUrl.trim() || review) return;
    const { company, position, posting, contact, deadline, notes, status } = editing;
    void analyze({
      action: "start",
      id: editing.id,
      url: postingUrl.trim(),
      draft: {
        ...(company.trim() && { company }),
        ...(position.trim() && { position }),
        ...(posting.trim() && { posting }),
        ...(contact.trim() && { contact }),
        ...(deadline && { deadline }),
        ...(notes.trim() && { notes }),
        status,
      },
    });
  }
  // The toast can outlive the selected application and its active editor.
  const showSubmission = useStableCallback((id: string) => {
    if (busy || editing) return;
    const show = () => {
      if (isMobile) setOpenMobile(false);
      if (scopeId && id !== scopeId) setScopeId(null);
      if (active?.id !== id || area !== "overview") select(id, "overview");
      setSubmissionRequest(id);
    };
    if (active?.id === id && area === "overview") show();
    else leaveDocument(show);
  });
  async function submit(record: ApplicationSave) {
    setBusy(true);
    setError("");
    try {
      const row = await save(record);
      setUnconfirmed(false);
      if (row === "templates") {
        templates.refresh();
        setError(gt("Check your template selection and try again."));
      } else if (row === "analysis") {
        analyses.reload();
        setError(gt("This preparation changed. Reopen it from the sidebar."));
      } else if (row === "conflict") {
        setError(
          record.revision
            ? gt("This application was changed elsewhere. Reload before saving.")
            : gt(
                "This application already exists with different details. Reload to see the saved version.",
              ),
        );
      } else {
        if (
          row.status === "sent" &&
          records?.find((item) => item.id === row.id)?.status !== "sent"
        ) {
          const toast = toastManager.add({
            title: gt("Submitted"),
            description: row.company + " · " + row.position,
            data: { hideCopyButton: true },
            actionProps: {
              children: gt("Record submission"),
              onClick: () => {
                toastManager.close(toast);
                showSubmission(row.id);
              },
            },
          });
        }
        setRecords((current) =>
          record.revision && current
            ? current.map((item) => (item.id === row.id ? row : item))
            : [row, ...(current ?? []).filter((item) => item.id !== row.id)],
        );
        if (record.analysisVersion !== undefined) analyses.forget(record.id);
        else if (!record.revision) analyses.reload();
        dismiss();
        if (!record.revision) {
          if (discardRef.current && active) rememberApplication(active.id);
          else {
            setScopeId(null);
            select(row.id);
          }
        }
      }
    } catch {
      setUnconfirmed(record.revision === 0);
      setError(
        record.revision
          ? gt("Could not save the application.")
          : gt("Could not confirm the save. Try again with the same details."),
      );
    }
    setBusy(false);
  }
  async function ensureWorkspace(row: Application) {
    const projectId = ProjectId.make(applicationProject(row.id));
    const ref = projectRef(projectId);
    if (!readProject(ref)) {
      const result = await createProject({
        projectId,
        title: row.company + " · " + row.position,
        workspaceRoot: row.workspaceRoot,
        createWorkspaceRootIfMissing: true,
        defaultModelSelection: null,
      });
      if (result._tag === "Failure" && !readProject(ref)) {
        return null;
      }
      await waitForProject(ref);
    }
    return ref;
  }
  async function openPanel(row: Application, panel: PanelRequest) {
    setBusy(true);
    setError("");
    try {
      panelRequest.current = panel;

      const ref = projectRef(ProjectId.make(applicationProject(row.id)));
      const draft = useComposerDraftStore.getState().getDraftThreadByProjectRef(ref);
      if (draft && !draft.promotedTo && draft.projectId === ref.projectId) {
        await navigate({ to: "/draft/$draftId", params: { draftId: draft.draftId } });
      } else if (conversations[0]) {
        await navigate({ to: "/threads/$threadId", params: { threadId: conversations[0].id } });
      } else {
        const workspace = await ensureWorkspace(row);
        if (!workspace || !(await openDraft(workspace)))
          setError(gt("Could not open the assistant."));
      }
    } catch {
      setError(gt("Could not open the assistant."));
    }
    setBusy(false);
  }
  function addApplication() {
    setError("");
    setStep("position");
    setPostingUrl("");
    templates.refresh();
    setEditing(blank());
    if (isMobile) setOpenMobile(false);
  }
  function hasEdits() {
    if (!editing) return false;
    const original = editing.revision === 0 ? blank(editing.id) : active;
    return review
      ? Object.keys(changes).length > 0
      : (editing.revision === 0 && !!postingUrl) ||
          (Object.keys(editing) as (keyof ApplicationInput)[]).some(
            (key) => editing[key] !== original?.[key],
          );
  }
  function cancelEditing() {
    if (!busy && editing) editingGuard.guard(hasEdits(), dismiss);
  }
  function leaveDocument(proceed: () => void, keep?: () => void) {
    const discard = discardRef.current;
    if (!discard) return proceed();
    confirmDiscard(
      true,
      () => {
        // A local action can navigate before React commits the reset. A single
        // confirmation covers both the action and its route change.
        discardRef.current = null;
        discard();
        proceed();
      },
      keep,
    );
  }
  useApplicationLeave(
    () => !!discardRef.current || (!!editing?.revision && hasEdits()),
    (proceed, keep) => {
      if (busy) return keep();
      if (discardRef.current) return leaveDocument(proceed, keep);
      editingGuard.guard(
        true,
        () => {
          dismiss();
          proceed();
        },
        keep,
      );
    },
  );
  const scope = active?.id === scopeId ? scopeId : null;
  function switchArea() {
    leaveDocument(() => {
      if (!chats && active) rememberApplication(active.id);
      if (isMobile) setOpenMobile(false);
      void navigate({ to: chats ? "/" : "/chats" });
    });
  }
  const navigation = (
    <>
      <PreparationIndicator rows={analyses.rows} offline={analyses.offline} />
      <WorkspaceSidebar
        chats={false}
        onSwitch={switchArea}
        disabled={busy || !!editing}
        action={
          <SidebarHeaderIconButton
            label={gt("New application")}
            disabled={!records || busy || !!editing}
            onClick={addApplication}
          >
            <SquarePenIcon />
          </SidebarHeaderIconButton>
        }
      >
        {records && (
          <SidebarGroup className="grow" role="navigation" aria-label={gt("Applications")}>
            <ApplicationPicker
              records={records}
              disabled={busy || !!editing}
              scope={scope}
              onAdd={addApplication}
              onScope={(id) => {
                const apply = () => {
                  setScopeId(id);
                  if (id && id !== active?.id) select(id);
                  if (id && isMobile) setOpenMobile(false);
                };
                if (id && id !== active?.id) leaveDocument(apply);
                else apply();
              }}
            />
            <PostingPreparations
              rows={analyses.rows}
              offline={analyses.offline}
              disabled={busy || !!editing}
              onOpen={(row) => void analyze({ action: "read", id: row.id })}
              onReload={analyses.reload}
            />
            <ApplicationStages
              letters={analyses.letters}
              offline={analyses.offline}
              records={scope ? records.filter((row) => row.id === scope) : records}
              labels={statuses}
              selected={active?.id}
              disabled={busy || !!editing}
              onSelect={(id, next) => {
                if (isMobile) setOpenMobile(false);
                if (active?.id !== id || thread || (next && next !== area))
                  leaveDocument(() => select(id, next));
              }}
              onChange={({ workspaceRoot: _, ...input }, status) => {
                void submit({ ...input, status });
              }}
            />
            {records.length === 0 && analyses.rows.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60">
                <span>{gt("No applications yet")}</span>
                <button
                  type="button"
                  disabled={busy || !!editing}
                  onClick={addApplication}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground disabled:cursor-default disabled:opacity-64"
                >
                  <PlusIcon className="-mx-0.5 size-3" />
                  {gt("Add application")}
                </button>
              </div>
            )}
          </SidebarGroup>
        )}
      </WorkspaceSidebar>
    </>
  );
  const creating = editing?.revision === 0;
  const firstStep = creating && step === "position";
  const mounted = thread && active && routeProject === applicationProject(active.id);
  const form = editing && (
    <form
      className={creating ? "flex min-h-0 flex-col" : "space-y-6"}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !canContinue) return;
        if (firstStep) {
          setStep("details");
          return;
        }
        if (creating && !templates.options) return;
        void submit(
          creating && templates.options
            ? {
                ...editing,
                ...(review && { analysisVersion: review.version }),
                templates: templates.options.picks,
              }
            : editing,
        );
      }}
    >
      <div
        key={creating ? step : "edit"}
        className={
          creating ? "min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5" : "space-y-6"
        }
      >
        {creating ? (
          <header aria-live="polite">
            <p className="mb-2 text-xs text-muted-foreground">
              {gt("New application")} · {gt("Step {step} of 2", { step: firstStep ? 1 : 2 })}
            </p>
            <h1 className="text-lg font-semibold tracking-tight wrap-anywhere">
              {firstStep
                ? gt("What position are you applying for?")
                : editing.position + " · " + editing.company}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {analyses.stale && !unconfirmed
                ? gt("This preparation changed. Reopen it from the sidebar.")
                : !firstStep
                  ? gt("These details are optional. You can add them later.")
                  : !review
                    ? gt(
                        "Start a background analysis with Codex or enter the details yourself. Analysis may incur costs.",
                      )
                    : analyzing
                      ? gt(
                          "You can edit these details or close the dialog. The analysis will continue.",
                        )
                      : review.state === "review"
                        ? gt("Check the suggested details in both steps before saving.")
                        : gt(
                            "Retry the link, analyze pasted job text or enter the details manually.",
                          )}
            </p>
          </header>
        ) : (
          <h2 className="text-xl font-semibold">{gt("Edit application")}</h2>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {firstStep && review && (
          <fieldset disabled={busy || analyses.stale} className="min-w-0">
            <PreparationControls
              job={review}
              offline={analyses.offline}
              hasText={!!editing.posting.trim()}
              onAction={(action) =>
                void analyze(
                  action === "cancel" || action === "discard"
                    ? { action, id: review.id, version: review.version }
                    : { action, id: review.id, version: review.version, draft },
                )
              }
            />
          </fieldset>
        )}
        {firstStep && !review && (
          <div className="grid gap-2 border-b pb-4">
            <label htmlFor="posting-url" className="text-sm">
              {gt("Job posting link")}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <Input
                  ref={postingUrlInput}
                  id="posting-url"
                  inputMode="url"
                  placeholder="https://…"
                  maxLength={4096}
                  disabled={busy}
                  value={postingUrl}
                  onChange={(event) => {
                    setPostingUrl(event.target.value);
                    setError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      startAnalysis();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!postingUrl.trim() || busy}
                onClick={() => startAnalysis()}
              >
                {busy ? <Spinner /> : <ClipboardPenLineIcon />}
                {gt("Start analysis")}
              </Button>
            </div>
          </div>
        )}
        <fieldset
          disabled={busy || analyses.stale}
          className={
            creating ? "grid min-w-0 gap-3 text-sm sm:grid-cols-2" : "grid min-w-0 gap-4 text-sm"
          }
        >
          {(["company", "position", "contact", "deadline"] as const).map((key) => {
            const required = key === "company" || key === "position";
            if (creating && required !== firstStep) return null;
            return (
              <div key={key} className="grid min-w-0 content-start gap-1">
                <label className="grid gap-2">
                  {
                    {
                      company: gt("Company"),
                      position: gt("Position"),
                      contact: gt("Contact person"),
                      deadline: gt("Application deadline"),
                    }[key]
                  }
                  <Input
                    ref={key === "company" ? companyInput : undefined}
                    type={key === "deadline" ? "date" : "text"}
                    required={required}
                    autoFocus={creating && key === "contact"}
                    maxLength={key === "contact" ? 300 : 160}
                    value={editing[key]}
                    onChange={(event) => change({ [key]: event.target.value })}
                  />
                </label>
                {review && (
                  <Suggestion
                    value={editing[key]}
                    proposal={review.proposal?.[key]}
                    apply={(value) => change({ [key]: value })}
                  />
                )}
              </div>
            );
          })}
          {!firstStep && (
            <div className="grid gap-2 col-span-full">
              {gt("Status")}
              <Select
                value={editing.status}
                onValueChange={(value) => {
                  if (value) change({ status: value });
                }}
              >
                <SelectTrigger aria-label={gt("Status")}>
                  <SelectValue>{statuses[editing.status]}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {Object.entries(statuses).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          )}
          {creating && !firstStep && <NewApplicationTemplates {...templates} />}
          {(["posting", "notes"] as const).map((key) => {
            if (creating && (key === "posting") !== firstStep) return null;
            return (
              <div key={key} className="col-span-full grid min-w-0 gap-1">
                <label className="grid gap-2">
                  {key === "posting" ? gt("Job posting") : gt("Notes")}
                  <Textarea
                    rows={key === "posting" ? (creating ? 4 : 6) : 3}
                    maxLength={key === "posting" ? 24000 : 12000}
                    value={editing[key]}
                    onChange={(event) => change({ [key]: event.target.value })}
                  />
                </label>
                {review && (
                  <Suggestion
                    value={editing[key]}
                    proposal={key === "posting" ? review.proposal?.posting : undefined}
                    apply={(value) => change({ [key]: value })}
                  />
                )}
              </div>
            );
          })}
        </fieldset>
      </div>
      <div
        className={
          creating
            ? "flex shrink-0 flex-wrap justify-end gap-2 border-t px-4 py-3"
            : "flex flex-wrap justify-end gap-2"
        }
      >
        {creating && !firstStep && (
          <div className="mr-auto">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setError("");
                setUnconfirmed(false);
                setStep("position");
              }}
            >
              {gt("Back")}
            </Button>
          </div>
        )}
        <Button
          type="button"
          variant={creating ? "ghost" : "outline"}
          disabled={busy}
          onClick={cancelEditing}
        >
          {review ? gt("Close") : gt("Cancel")}
        </Button>
        {firstStep && review && Object.keys(changes).length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || analyses.stale}
            onClick={() =>
              void analyze({ action: "save", id: review.id, version: review.version, draft })
            }
          >
            {gt("Save and close")}
          </Button>
        )}
        {!analyzing && (
          <Button
            type="submit"
            disabled={(creating && !firstStep && !templates.options) || busy || !canContinue}
          >
            {firstStep ? gt("Continue") : creating ? gt("Create application") : gt("Save")}
          </Button>
        )}
      </div>
    </form>
  );
  const createDialog = (
    <Dialog
      open={creating}
      onOpenChange={(open) => {
        if (!open) cancelEditing();
      }}
    >
      <DialogPopup
        aria-label={gt("New application")}
        initialFocus={review ? false : Welcome ? companyInput : postingUrlInput}
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="max-w-xl overflow-hidden"
      >
        {creating ? form : null}
        {creating && editingGuard.confirmation}
      </DialogPopup>
    </Dialog>
  );
  if (Welcome)
    return (
      <>
        <Welcome onCreate={addApplication} />
        {createDialog}
      </>
    );
  if (chats) {
    return (
      <GeneralChats background={background} onSwitch={switchArea}>
        {thread}
      </GeneralChats>
    );
  }
  if (thread && !routeProject) {
    return (
      <>
        {navigation}
        {createDialog}
        {thread}
      </>
    );
  }
  if (!records)
    return (
      <>
        {navigation}
        <SidebarInset className="h-dvh" inert={background}>
          {error ? (
            <WorkspaceError
              reason="load"
              onRetry={() => {
                setError("");
                setRequest(() => Effect.suspend(() => load));
              }}
            />
          ) : (
            <div className="m-auto text-sm text-muted-foreground">{gt("Loading…")}</div>
          )}
        </SidebarInset>
      </>
    );
  const overview = (details: ReactNode) => (
    <main className="min-h-0 min-w-0 flex-1">
      {active && (!editing || creating) ? (
        <ApplicationNavigation
          letter={analyses.letters.get(active.id)}
          refreshLetters={analyses.reload}
          applicationId={active.id}
          key={active.id}
          selected={area}
          discardRef={discardRef}
          setSelected={(next) => {
            if (next !== area) leaveDocument(() => selectArea(active.id, next));
          }}
          controls={
            mounted ? (
              details
            ) : (
              <ApplicationPanelControls
                available={ready && !busy}
                open={(request) => leaveDocument(() => void openPanel(active, request))}
              />
            )
          }
          company={active.company}
          position={active.position}
          error={creating ? "" : error}
        >
          <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{gt("Overview")}</h3>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={gt("Edit")}
                title={gt("Edit")}
                disabled={busy}
                onClick={() => {
                  leaveDocument(() => {
                    const { workspaceRoot: _, ...input } = active;
                    setEditing(input);
                  });
                }}
              >
                <PencilIcon />
              </Button>
            </div>
            {[
              [gt("Status"), statuses[active.status]],
              [gt("Application deadline"), active.deadline],
              [gt("Contact person"), active.contact],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-2">
                <span className="text-muted-foreground">{label}</span>
                <span>{value || gt("Not set")}</span>
              </div>
            ))}
            <ApplicationSubmissions
              key={active.id}
              applicationId={active.id}
              discardRef={discardRef}
              requested={submissionRequest === active.id}
              onRequestHandled={() => setSubmissionRequest(null)}
            />
          </section>
          {[
            [gt("Job posting"), active.posting],
            [gt("Notes"), active.notes],
          ].map(([label, value]) => (
            <section key={label} className="space-y-2">
              <h3 className="font-semibold">{label}</h3>
              <p className="text-sm leading-6 whitespace-pre-wrap text-muted-foreground wrap-anywhere">
                {value || gt("Not set")}
              </p>
            </section>
          ))}
        </ApplicationNavigation>
      ) : (
        <div className="h-full overflow-y-auto scrollbar-gutter-both">
          <div className="mx-auto max-w-3xl space-y-6 px-5 pt-14 pb-5 lg:px-9">
            {editing && !creating ? (
              form
            ) : (
              <div className="space-y-3 py-20 text-center">
                <h2 className="text-xl font-semibold">{gt("Applications")}</h2>
                <p className="text-sm text-muted-foreground">
                  {gt("Create an application for each position you want to apply for.")}
                </p>
                <div className="pt-6 text-left">
                  <DocumentSetup />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
  return (
    <div
      className="flex h-dvh w-full min-w-0 flex-col overflow-hidden bg-background md:flex-row"
      inert={background}
    >
      {navigation}
      {confirmation}
      {!creating && editingGuard.confirmation}
      {createDialog}
      {mounted && active ? (
        <ChatDocumentProvider key={active.id}>
          <ApplicationPanel
            value={{
              projectId: applicationProject(active.id),
              guardNavigation: (action) =>
                leaveDocument(() => {
                  // A direct link need not match the last sidebar selection. Keep the
                  // current application when deleting its last chat returns to the index.
                  rememberApplication(active.id);
                  action();
                }),
              overview,
              takeRequest: () => {
                const request = panelRequest.current;
                panelRequest.current = null;
                return request;
              },
            }}
          >
            {thread}
          </ApplicationPanel>
        </ChatDocumentProvider>
      ) : (thread || visit) && !active ? (
        <SidebarInset className="h-dvh">
          <WorkspaceError reason="application" fromChat={!!thread} />
        </SidebarInset>
      ) : (
        overview(null)
      )}
    </div>
  );
}

export function WorkspaceError(
  props:
    | { reason: "missing" | "unreachable" }
    | { reason: "application"; fromChat: boolean }
    | { reason: "load"; onRetry: () => void },
) {
  const gt = useGT();
  const reconnect = useAtomCommand(serverConnection.retryNow);
  const { title, description, retry } = {
    missing: {
      title: gt("Chat not found"),
      description: gt("Check the link. The chat may have been deleted or archived."),
      retry: null,
    },
    application: {
      title: gt("Application not found"),
      description:
        props.reason === "application" && props.fromChat
          ? gt("The application this chat belongs to is no longer available.")
          : null,
      retry: null,
    },
    unreachable: {
      title: gt("Could not reach the server"),
      description: gt("Check your connection and try again."),
      retry: () => void reconnect(),
    },
    load: {
      title: gt("Could not load applications"),
      description: null,
      retry: props.reason === "load" ? props.onRetry : null,
    },
  }[props.reason];
  return (
    <Empty>
      <EmptyHeader role="alert">
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      <div className="flex flex-wrap justify-center gap-2">
        {retry && <Button onClick={retry}>{gt("Try again")}</Button>}
        {props.reason !== "load" && (
          <Button variant="outline" render={<Link to="/" replace />}>
            <BriefcaseBusinessIcon />
            {gt("Applications")}
          </Button>
        )}
        <Button variant="outline" render={<Link to="/chats" replace />}>
          <MessagesSquareIcon />
          {gt("Chats")}
        </Button>
      </div>
    </Empty>
  );
}

function GeneralChats({
  background,
  onSwitch,
  children,
}: {
  background: boolean;
  onSwitch: () => void;
  children: ReactElement | undefined;
}) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const { startScratchThread, scratchWorkspaceRootFor } = useScratchProject();
  const [starting, setStarting] = useState(false);
  const disabled = starting || scratchWorkspaceRootFor() === null;
  async function start() {
    if (disabled) return;
    setStarting(true);
    if (isMobile) setOpenMobile(false);
    await startScratchThread().finally(() => setStarting(false));
  }
  return (
    <>
      <WorkspaceSidebar
        chats
        disabled={starting}
        onSwitch={onSwitch}
        action={
          <SidebarHeaderIconButton
            label={gt("New chat")}
            onClick={() => void start()}
            disabled={disabled}
          >
            <SquarePenIcon />
          </SidebarHeaderIconButton>
        }
      />
      {children ?? (
        <SidebarInset inert={background} className="h-dvh">
          <WorkspacePageHeader>
            <h1 className="text-sm font-medium">{gt("Chats")}</h1>
          </WorkspacePageHeader>
          <Empty>
            <Button onClick={() => void start()} disabled={disabled}>
              <SquarePenIcon />
              {gt("New chat")}
            </Button>
          </Empty>
        </SidebarInset>
      )}
    </>
  );
}
