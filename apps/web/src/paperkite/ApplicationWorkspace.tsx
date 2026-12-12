import { projectRef } from "@t3tools/client-runtime/single-server/references";
import { ProjectId } from "@t3tools/contracts/single-server";
import {
  Application,
  ApplicationInput,
  PostingResult,
  applicationProject,
} from "@t3tools/contracts/single-server/applications";
import { useNavigate } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  MessageSquareIcon,
  MinusIcon,
  ClipboardPenLineIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { ApplicationNavigation } from "./ApplicationNavigation";
import { ApplicationSidebar } from "./ApplicationSidebar";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../components/ui/sidebar";
import { ThreadRouteView } from "../components/ThreadRouteView";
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
import { threadCommands } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import type { ThreadRouteTarget } from "../threadRoutes";

const ApplicationFiles = lazy(() => import("./ApplicationFiles"));
const endpoint = "/api/paperkite/applications";
const selectionKey = "paperkite:selected-application";
const load = HttpClient.get(endpoint).pipe(
  Effect.flatMap(HttpClientResponse.filterStatusOk),
  Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Array(Application))),
);
function save(record: ApplicationInput) {
  return runtime.runPromise(
    HttpClientRequest.post(endpoint).pipe(
      HttpClientRequest.bodyJson(record),
      Effect.flatMap(HttpClient.execute),
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.NullOr(Application))),
    ),
  );
}

function blank(): ApplicationInput {
  return {
    id: randomUUID(),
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
  const [editing, setEditing] = useState<ApplicationInput | null>(null);
  const [step, setStep] = useState<"position" | "details">("position");
  const [postingUrl, setPostingUrl] = useState("");
  const [importRequest, setImportRequest] = useState<AbortController | null>(null);
  const [imported, setImported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filesFor, setFilesFor] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [request, setRequest] = useState(() => load);
  const createProject = useAtomCommand(projectCommands.create, { reportFailure: false });
  const stopSession = useAtomCommand(threadCommands.stopSession, { reportFailure: false });
  const openDraft = useNewThreadHandler();
  const ready = useServerShellBootstrapped();
  const threads = useVisibleThreadShells();
  const shell = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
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
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const statuses = {
    draft: gt("In progress"),
    sent: gt("Submitted"),
    interview: gt("Interview"),
    offer: gt("Offer"),
    rejected: gt("Rejected"),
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

  function select(id: string) {
    setFilesFor(null);
    setSelection(id);
    setLocalStorageItem(selectionKey, id, Schema.String);
    setError("");
    setCollapsed(false);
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
    } finally {
      if (!controller.signal.aborted) setImportRequest(null);
    }
  }
  async function submit(record: ApplicationInput) {
    setBusy(true);
    setError("");
    try {
      const row = await save(record);
      if (!row) {
        setError(gt("This application was changed elsewhere. Reload before saving."));
        return;
      }
      setRecords((current) => [row, ...(current ?? []).filter((item) => item.id !== row.id)]);
      setEditing(null);
      if (!record.revision) select(row.id);
    } catch {
      setError(gt("Could not save the application."));
    } finally {
      setBusy(false);
    }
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
  async function toggleFiles(row: Application) {
    if (filesFor === row.id) {
      setFilesFor(null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (await ensureWorkspace(row)) {
        setFilesFor(row.id);
      } else {
        setError(gt("Failed to open project"));
      }
    } catch {
      setError(gt("Failed to open project"));
    } finally {
      setBusy(false);
    }
  }
  async function chat(row: Application, fresh = false) {
    setBusy(true);
    setError("");
    try {
      setFilesFor(null);
      setCollapsed(false);
      if (!fresh && target) return;
      if (!fresh && conversations[0]) {
        await navigate({ to: "/threads/$threadId", params: { threadId: conversations[0].id } });
        return;
      }
      const ref = await ensureWorkspace(row);
      if (!ref) {
        setError(gt("Could not open the assistant."));
        return;
      }
      if (!(await openDraft(ref))) setError(gt("Could not open the assistant."));
    } catch {
      setError(gt("Could not open the assistant."));
    } finally {
      setBusy(false);
    }
  }
  async function closeChat() {
    if (!active) return;
    if (target?.kind === "server") {
      setBusy(true);
      const result = await stopSession({ threadId: target.threadRef.threadId });
      setBusy(false);
      if (result._tag === "Failure") {
        setError(gt("Could not disconnect agent session"));
        return;
      }
    }
    select(active.id);
  }

  const navigation = records && (
    <ApplicationSidebar>
      <SidebarGroup role="navigation" aria-label={gt("Applications")}>
        <SidebarMenu>
          {records.map((row) => (
            <SidebarMenuItem key={row.id}>
              <SidebarMenuButton
                size="lg"
                isActive={active?.id === row.id && editing?.revision !== 0}
                aria-current={active?.id === row.id && editing?.revision !== 0 ? "page" : undefined}
                disabled={busy || !!editing}
                onClick={() => {
                  if (isMobile) setOpenMobile(false);
                  if (active?.id !== row.id || target) select(row.id);
                }}
              >
                <BriefcaseBusinessIcon />
                <span className="min-w-0">
                  <span className="block truncate">{row.company}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {row.position}
                  </span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
        <div
          className={`flex flex-col items-center gap-2 px-2 text-center text-xs text-muted-foreground/60 ${records.length === 0 ? "py-6" : "py-2"}`}
        >
          {records.length === 0 && <span>{gt("No applications yet")}</span>}
          <button
            type="button"
            disabled={busy || !!editing}
            onClick={() => {
              setError("");
              setStep("position");
              setPostingUrl("");
              setImported(false);
              setEditing(blank());
              if (isMobile) setOpenMobile(false);
              if (target) void navigate({ to: "/" });
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground disabled:cursor-default disabled:opacity-64"
          >
            <PlusIcon className="-mx-0.5 size-3" />
            {gt("Add application")}
          </button>
        </div>
      </SidebarGroup>
    </ApplicationSidebar>
  );
  if (target && routeProject && !routeProject.startsWith("application-")) {
    return (
      <>
        {navigation}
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
  const creating = editing?.revision === 0;
  const firstStep = creating && step === "position";
  const showFiles = active && filesFor === active.id && !editing;
  const showChat = target !== null && !collapsed && !editing && !showFiles;
  return (
    <div
      className="flex h-dvh w-full min-w-0 flex-col overflow-hidden bg-background md:flex-row"
      inert={background}
    >
      {navigation}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div
          className={
            active && !editing ? "h-full" : "mx-auto max-w-3xl space-y-6 px-5 pt-14 pb-5 lg:px-9"
          }
        >
          {error && (editing || !active) && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {editing ? (
            <form
              className="space-y-6"
              onSubmit={(event) => {
                event.preventDefault();
                if (busy || importRequest || !editing.company.trim() || !editing.position.trim())
                  return;
                if (firstStep) {
                  setStep("details");
                  return;
                }
                void submit(editing);
              }}
            >
              {creating ? (
                <header aria-live="polite">
                  <p className="mb-2 text-xs text-muted-foreground">
                    {gt("New application")} · {gt("Step {step} of 2", { step: firstStep ? 1 : 2 })}
                  </p>
                  <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">
                    {firstStep
                      ? gt("What position are you applying for?")
                      : editing.position + " · " + editing.company}
                  </h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">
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
              {firstStep && (
                <div className="space-y-2 border-b pb-5">
                  <label htmlFor="posting-url" className="text-sm">
                    {gt("Job posting link")}
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <Input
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
                key={creating ? step : "edit"}
                disabled={busy || !!importRequest}
                className="grid min-w-0 gap-4 text-sm"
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
                        autoFocus={creating && (key === "company" || key === "contact")}
                        maxLength={key === "contact" ? 300 : 160}
                        value={editing[key]}
                        onChange={(event) => setEditing({ ...editing, [key]: event.target.value })}
                      />
                    </label>
                  );
                })}
                {!firstStep && (
                  <div className="grid gap-2">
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
                {(["posting", "notes"] as const).map((key) => {
                  if (creating && (key === "posting") !== firstStep) return null;
                  return (
                    <label key={key} className="grid gap-2">
                      {key === "posting" ? gt("Job posting") : gt("Notes")}
                      <Textarea
                        rows={key === "posting" ? 6 : 3}
                        maxLength={key === "posting" ? 24000 : 12000}
                        value={editing[key]}
                        onChange={(event) => setEditing({ ...editing, [key]: event.target.value })}
                      />
                    </label>
                  );
                })}
              </fieldset>
              <div className="flex flex-wrap justify-end gap-2">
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
                  onClick={() => {
                    importRequest?.abort();
                    setImportRequest(null);
                    setEditing(null);
                    setError("");
                  }}
                >
                  {gt("Cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={
                    busy || !!importRequest || !editing.company.trim() || !editing.position.trim()
                  }
                >
                  {firstStep ? gt("Continue") : creating ? gt("Create application") : gt("Save")}
                </Button>
              </div>
            </form>
          ) : active ? (
            <ApplicationNavigation
              key={active.id}
              filesOpen={!!showFiles}
              filesAvailable={ready && !busy}
              onToggleFiles={() => void toggleFiles(active)}
              company={active.company}
              position={active.position}
              error={error}
              actions={
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      const { workspaceRoot: _, ...input } = active;
                      setEditing(input);
                    }}
                  >
                    <PencilIcon />
                    {gt("Edit")}
                  </Button>
                  {!showChat && (
                    <Button disabled={busy || !ready} onClick={() => void chat(active)}>
                      <MessageSquareIcon />
                      {gt("AI assistant")}
                    </Button>
                  )}
                </>
              }
            >
              <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
                <h3 className="font-semibold">{gt("Overview")}</h3>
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
            <div className="space-y-3 py-20 text-center">
              <h2 className="text-xl font-semibold">{gt("Applications")}</h2>
              <p className="text-sm text-muted-foreground">
                {gt("Create an application for each position you want to apply for.")}
              </p>
            </div>
          )}
        </div>
      </main>
      {showFiles && (
        <Suspense fallback={<Spinner />}>
          <ApplicationFiles
            key={active.id}
            cwd={active.workspaceRoot}
            company={active.company}
            mobile={isMobile}
            onClose={() => setFilesFor(null)}
          />
        </Suspense>
      )}
      {target && active && routeProject === applicationProject(active.id) && (
        <aside
          hidden={!showChat}
          className="fixed inset-0 z-30 flex min-h-0 min-w-0 flex-col border-l bg-background md:static md:z-auto md:w-[44%] md:min-w-96"
        >
          <div className="flex items-center gap-1 border-b p-2">
            <span className="min-w-0 flex-1 truncate px-2 text-sm font-medium">
              {gt("AI assistant")}
            </span>
            {conversations.length > 0 && (
              <Select
                value={target.kind === "server" ? target.threadRef.threadId : null}
                onValueChange={(value) => {
                  if (value)
                    void navigate({ to: "/threads/$threadId", params: { threadId: value } });
                }}
              >
                <SelectTrigger variant="ghost" aria-label={gt("History")}>
                  {gt("History")}
                </SelectTrigger>
                <SelectPopup>
                  {conversations.map((thread) => (
                    <SelectItem key={thread.id} value={thread.id}>
                      {thread.title}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("New chat")}
              disabled={busy || target.kind === "draft"}
              onClick={() => void chat(active, true)}
            >
              <PlusIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("Minimize")}
              onClick={() => setCollapsed(true)}
            >
              <MinusIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt("Close")}
              disabled={busy}
              onClick={() => void closeChat()}
            >
              <XIcon />
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <ThreadRouteView target={target} background={background || !showChat} />
          </div>
        </aside>
      )}
    </div>
  );
}
