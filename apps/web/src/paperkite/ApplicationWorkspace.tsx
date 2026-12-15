import { useDiscardGuard } from "./documents/useDiscardGuard";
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
  PostingResult,
  applicationProject,
  isApplicationProject,
} from "@t3tools/contracts/single-server/applications";
import { useNavigate } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useGT } from "gt-react";
import { ClipboardPenLineIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useRef, useEffect, useState, type ReactNode } from "react";
import { ApplicationStages } from "./ApplicationStages";
import { ApplicationNavigation } from "./ApplicationNavigation";
import { ApplicationPicker, ApplicationSidebar } from "./ApplicationSidebar";
import { SidebarGroup, useSidebar } from "../components/ui/sidebar";
import { ThreadRouteView, useOpenThreadFamily } from "../components/ThreadRouteView";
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
  useQuietThreadShell,
  useServerShellBootstrapped,
  useVisibleThreadShells,
  waitForProject,
} from "../state/entities";
import { projectCommands } from "../state/projects";
import { useAtomCommand } from "../state/use-atom-command";
import { useServerShellStatus } from "../state/shell";
import { isThreadRouteSnapshotAuthoritative, type ThreadRouteTarget } from "../threadRoutes";

import { ApplicationPanel, ApplicationPanelControls, type PanelRequest } from "./ApplicationPanel";
const endpoint = "/api/paperkite/applications";
const selectionKey = "paperkite:selected-application";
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
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.NullOr(Application))),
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
  target,
  background,
}: {
  target: ThreadRouteTarget | null;
  background: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const [records, setRecords] = useState<readonly Application[] | null>(null);
  const [selection, setSelection] = useState(() =>
    getLocalStorageItem(selectionKey, Schema.String),
  );
  const dirtyRef = useRef<boolean | null>(null);
  const { guard, confirmation } = useDiscardGuard();
  const editingGuard = useDiscardGuard();
  const postingUrlInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<ApplicationInput | null>(null);
  const templates = useApplicationTemplates(editing?.revision === 0 ? editing.id : null);
  const [step, setStep] = useState<"position" | "details">("position");
  const [postingUrl, setPostingUrl] = useState("");
  const [importRequest, setImportRequest] = useState<AbortController | null>(null);
  const [imported, setImported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panelRequest = useRef<PanelRequest | null>(null);
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [area, setArea] = useState("overview");
  const [request, setRequest] = useState(() => load);
  const createProject = useAtomCommand(projectCommands.create, { reportFailure: false });
  const openDraft = useNewThreadHandler();
  const ready = useServerShellBootstrapped();
  const threads = useVisibleThreadShells();
  // Promotion removes the draft before ThreadRouteView redirects to the server URL.
  // Keep the route mounted through that handoff so its panel and composer survive.
  const redirect = useComposerDraftStore((store) =>
    target?.kind === "draft" ? store.getPromotedDraftRedirect(target.draftId) : null,
  );
  const serverThread = target?.kind === "server" ? target.threadRef : null;
  const shell = useQuietThreadShell(serverThread ?? redirect);
  // An older settled thread can be absent from the initial shell. Hold its family
  // across the switch between the ordinary and application thread surfaces.
  const starting = useComposerDraftStore(
    (store) => serverThread !== null && store.getDraftThreadByRef(serverThread) !== null,
  );
  const authoritative = isThreadRouteSnapshotAuthoritative(useServerShellStatus());
  useOpenThreadFamily(serverThread, authoritative && shell === null && !starting);
  const draftProject = useComposerDraftStore((store) =>
    target?.kind === "draft" ? store.getDraftSession(target.draftId)?.projectId : undefined,
  );
  const routeProject = shell?.projectId ?? draftProject;
  const active = routeProject
    ? records?.find((row) => applicationProject(row.id) === routeProject)
    : (records?.find((row) => row.id === selection) ?? records?.[0]);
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
  }, [request]);

  function rememberApplication(id: string) {
    setSelection(id);
    setLocalStorageItem(selectionKey, id, Schema.String);
  }
  function select(id: string) {
    setArea("overview");
    panelRequest.current = null;
    rememberApplication(id);
    setError("");
    if (target) void navigate({ to: "/" });
  }
  async function fillFromPosting() {
    if (!editing || busy || importRequest || !postingUrl.trim()) return;
    const controller = new AbortController();
    setImportRequest(controller);
    setError("");
    try {
      const result = await runtime.runPromise(
        HttpClientRequest.post(endpoint + "/import").pipe(
          HttpClientRequest.bodyJson({ url: postingUrl.trim() }),
          Effect.flatMap(HttpClient.execute),
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(PostingResult)),
        ),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (result === "unavailable") {
        setError(
          gt(
            "Could not read the posting. Check the public HTTPS link or enter the details manually.",
          ),
        );
      } else if (result === "failed") {
        setError(gt("Codex could not fill in the form. Try again or enter the details manually."));
      } else {
        setEditing({
          ...editing,
          company: editing.company.trim() ? editing.company : result.company,
          position: editing.position.trim() ? editing.position : result.position,
          contact: editing.contact.trim() ? editing.contact : result.contact,
          deadline: editing.deadline || result.deadline,
          posting: editing.posting.trim() ? editing.posting : result.posting,
        });
        setImported(true);
      }
    } catch {
      if (!controller.signal.aborted)
        setError(gt("Codex could not fill in the form. Try again or enter the details manually."));
    }
    if (!controller.signal.aborted) setImportRequest(null);
  }
  async function submit(record: ApplicationSave) {
    setBusy(true);
    setError("");
    try {
      const row = await save(record);
      if (!row) {
        if (record.templates) {
          templates.refresh();
          setError(gt("Check your template selection and try again."));
        } else setError(gt("This application was changed elsewhere. Reload before saving."));
      } else {
        setRecords((current) =>
          record.revision && current
            ? current.map((item) => (item.id === row.id ? row : item))
            : [row, ...(current ?? [])],
        );
        setEditing(null);
        if (!record.revision) {
          setScopeId(null);
          select(row.id);
        }
      }
    } catch {
      setError(gt("Could not save the application."));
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
    guard(!!dirtyRef.current, () => {
      if (dirtyRef.current) setArea("overview");
      startApplication();
    });
  }
  function startApplication() {
    setError("");
    setStep("position");
    setPostingUrl("");
    setImported(false);
    templates.refresh();
    setEditing(blank());
    if (isMobile) setOpenMobile(false);
  }
  function cancelEditing() {
    if (busy) return;
    if (!editing) return;
    const original = editing.revision === 0 ? blank(editing.id) : active;
    const changed =
      (editing.revision === 0 && !!postingUrl) ||
      (Object.keys(editing) as (keyof ApplicationInput)[]).some(
        (key) => editing[key] !== original?.[key],
      );
    editingGuard.guard(changed, () => {
      importRequest?.abort();
      setImportRequest(null);
      setEditing(null);
      setError("");
    });
  }
  const scope = active?.id === scopeId ? scopeId : null;
  const navigation = records && (
    <>
      <ApplicationPicker
        records={records}
        disabled={busy || !!editing}
        scope={scope}
        onAdd={addApplication}
        onScope={(id) => {
          guard(!!dirtyRef.current && !!id && id !== active?.id, () => {
            setScopeId(id);
            if (id && id !== active?.id) select(id);
            if (id && isMobile) setOpenMobile(false);
          });
        }}
      />
      <ApplicationSidebar>
        <SidebarGroup className="grow" role="navigation" aria-label={gt("Applications")}>
          <ApplicationStages
            records={scope ? records.filter((row) => row.id === scope) : records}
            labels={statuses}
            selected={active?.id}
            disabled={busy || !!editing}
            onSelect={(id) => {
              if (isMobile) setOpenMobile(false);
              if (active?.id !== id || target) guard(!!dirtyRef.current, () => select(id));
            }}
            onChange={({ workspaceRoot: _, ...input }, status) => {
              void submit({ ...input, status });
            }}
          />
          {records.length === 0 && (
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
      </ApplicationSidebar>
    </>
  );
  const creating = editing?.revision === 0;
  const firstStep = creating && step === "position";
  const mounted = target && active && routeProject === applicationProject(active.id);
  const form = editing && (
    <form
      className={creating ? "flex min-h-0 flex-col" : "space-y-6"}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || importRequest || !editing.company.trim() || !editing.position.trim()) return;
        if (firstStep) {
          setStep("details");
          return;
        }
        if (creating && !templates.options) return;
        void submit(
          creating && templates.options
            ? { ...editing, templates: templates.options.picks }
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
              {firstStep
                ? gt(
                    "Paste a job link for Codex to fill in missing details, or enter them manually.",
                  )
                : gt("These details are optional. You can add them later.")}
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
        {firstStep && (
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
                  disabled={!!importRequest}
                  value={postingUrl}
                  onChange={(event) => {
                    setPostingUrl(event.target.value);
                    setImported(false);
                    setError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !imported) {
                      event.preventDefault();
                      void fillFromPosting();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!postingUrl.trim() || !!importRequest || imported}
                onClick={() => void fillFromPosting()}
              >
                {importRequest ? <Spinner /> : <ClipboardPenLineIcon />}
                {importRequest ? gt("Reading posting…") : gt("Fill with AI")}
              </Button>
            </div>
            {imported && (
              <p role="status" className="text-xs text-muted-foreground">
                {gt("Check the suggested details in both steps before saving.")}
              </p>
            )}
          </div>
        )}
        <fieldset
          disabled={busy || !!importRequest}
          className={
            creating ? "grid min-w-0 gap-3 text-sm sm:grid-cols-2" : "grid min-w-0 gap-4 text-sm"
          }
        >
          {(["company", "position", "contact", "deadline"] as const).map((key) => {
            const required = key === "company" || key === "position";
            if (creating && required !== firstStep) return null;
            return (
              <label key={key} className="grid gap-2">
                {
                  {
                    company: gt("Company"),
                    position: gt("Position"),
                    contact: gt("Contact person"),
                    deadline: gt("Application deadline"),
                  }[key]
                }
                <Input
                  type={key === "deadline" ? "date" : "text"}
                  required={required}
                  autoFocus={creating && key === "contact"}
                  maxLength={key === "contact" ? 300 : 160}
                  value={editing[key]}
                  onChange={(event) => setEditing({ ...editing, [key]: event.target.value })}
                />
              </label>
            );
          })}
          {!firstStep && (
            <div className="grid gap-2 col-span-full">
              {gt("Status")}
              <Select
                value={editing.status}
                onValueChange={(value) => {
                  if (value) setEditing({ ...editing, status: value });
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
              <label key={key} className="col-span-full grid gap-2">
                {key === "posting" ? gt("Job posting") : gt("Notes")}
                <Textarea
                  rows={key === "posting" ? (creating ? 4 : 6) : 3}
                  maxLength={key === "posting" ? 24000 : 12000}
                  value={editing[key]}
                  onChange={(event) => setEditing({ ...editing, [key]: event.target.value })}
                />
              </label>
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
          {gt("Cancel")}
        </Button>
        <Button
          type="submit"
          disabled={
            (creating && !firstStep && !templates.options) ||
            busy ||
            !!importRequest ||
            !editing.company.trim() ||
            !editing.position.trim()
          }
        >
          {firstStep ? gt("Continue") : creating ? gt("Create application") : gt("Save")}
        </Button>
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
        initialFocus={postingUrlInput}
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="max-w-xl overflow-hidden"
      >
        {creating ? form : null}
        {creating && editingGuard.confirmation}
      </DialogPopup>
    </Dialog>
  );
  if (target && (!routeProject || !isApplicationProject(routeProject))) {
    return (
      <>
        {navigation}
        {createDialog}
        <ThreadRouteView target={target} background={background} />
      </>
    );
  }
  if (!records)
    return (
      <div className="m-auto text-sm text-muted-foreground">
        {error ? (
          <Button
            onClick={() => {
              setError("");
              setRequest(() => Effect.suspend(() => load));
            }}
          >
            {gt("Try again")}
          </Button>
        ) : (
          gt("Loading…")
        )}
      </div>
    );
  const overview = (details: ReactNode) => (
    <main className="min-h-0 min-w-0 flex-1">
      {active && (!editing || creating) ? (
        <ApplicationNavigation
          applicationId={active.id}
          key={active.id}
          selected={area}
          dirtyRef={dirtyRef}
          setSelected={(next) => {
            if (next !== area) guard(!!dirtyRef.current, () => setArea(next));
          }}
          controls={
            mounted ? (
              details
            ) : (
              <ApplicationPanelControls
                available={ready && !busy}
                open={(request) => guard(!!dirtyRef.current, () => void openPanel(active, request))}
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
                  const { workspaceRoot: _, ...input } = active;
                  setEditing(input);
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
      {mounted && target && active ? (
        <ApplicationPanel
          value={{
            projectId: applicationProject(active.id),
            guardNavigation: (action) =>
              guard(!!dirtyRef.current, () => {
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
          <ThreadRouteView target={target} background={background} />
        </ApplicationPanel>
      ) : (
        overview(null)
      )}
    </div>
  );
}
