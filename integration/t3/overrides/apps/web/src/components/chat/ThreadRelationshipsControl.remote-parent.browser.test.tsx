import "~/index.css";
import { ThreadId } from "@t3tools/contracts";
import { type OrchestrationV2ThreadShell } from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import { expect, it, vi } from "vite-plus/test";

import { act, type Screen } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";

const { read, toast, fixture, readShell } = vi.hoisted(() => ({
  read: vi.fn<(input: unknown) => Promise<unknown>>(),
  toast: vi.fn(),
  fixture: { qualified: false },
  readShell: vi.fn<(_input: unknown) => null>(() => null),
}));

const childThreadId = ThreadId.make("child-thread");
const parent = { threadId: ThreadId.make("parent-thread"), title: "Parent" };
// The panel reads only identity, lineage and delegation from the current thread.
const child = {
  id: childThreadId,
  title: "Child",
  lineage: { rootThreadId: childThreadId, parentThreadId: null, relationshipToParent: null },
  forkedFrom: null,
  delegatedFrom: parent,
} as Partial<OrchestrationV2ThreadShell> as OrchestrationV2ThreadShell;

vi.mock(import("../../state/orchestration"), async (original) => {
  const Effect = await import("effect/Effect");
  type Reply =
    | { readonly _tag: "Success"; readonly value: unknown }
    | { readonly _tag: "Failure"; readonly cause: Cause.Cause<Error> };
  return {
    ...(await original()),
    threadTitlesRead: {
      label: "thread-titles-read",
      run: (_registry: unknown, input: unknown) =>
        Effect.promise(() => read(input) as Promise<Reply>).pipe(
          Effect.flatMap((reply) =>
            reply._tag === "Success" ? Effect.succeed(reply.value) : Effect.failCause(reply.cause),
          ),
        ),
    } as never,
  };
});
vi.mock(import("@effect/atom-react"), async (original) => ({
  ...(await original()),
  useAtomValue: (() => false) as never,
}));
vi.mock(import("../../state/query"), () => ({
  useServerQuery: (() => ({ data: null, isPending: false, isSuccess: false })) as never,
}));
vi.mock(import("../../state/environments"), () => ({
  useServer: (() => ({ label: "This server" })) as never,
  useServerProviders: () => [],
}));
vi.mock(import("../../lib/archivedThreadsState"), () => ({
  useArchivedThreadSnapshot: (() => ({ snapshot: null })) as never,
}));
vi.mock(import("../../state/entities"), () => ({
  useProjects: () => [],
  useHiddenThreadKeys: () => new Set(),
  useServerHiding: () => false,
  useQuietThreadProjection: () => null,
  useThreadRelationshipShells: () => [
    fixture.qualified
      ? { ...child, delegatedFrom: { ...parent, environmentId: "retired-server" } }
      : child,
  ],
  // A missing shell is not proof of deletion; the title query is authoritative.
  useQuietThreadShell: readShell,
}));
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: toast } };
});

import { ThreadRelationshipsPanel } from "./ThreadRelationshipsControl";

const childPath = `/threads/${childThreadId}`;
const parentPath = "/threads/parent-thread";

const live = { _tag: "Success", value: { "parent-thread": "Parent" } };
const deleted = { _tag: "Success", value: {} };

// Renders the child's panel; each read of its parent answers with the next of `replies`.
function renderChild(...replies: ReadonlyArray<unknown>) {
  read.mockReset();
  readShell.mockClear();
  for (const reply of replies) read.mockImplementationOnce(async () => reply);
  toast.mockReset();
  return render(
    <ThreadRelationshipsPanel threadId={childThreadId} showLineage showSideChats={false} />,
    { router: childPath },
  );
}

const parentRow = (screen: Screen) => screen.getByRole("button", { name: /Parent/ });

it.each([
  {
    parent: "deleted there",
    reply: deleted,
    feedback: { type: "info", title: "The parent thread was deleted" },
  },
  {
    parent: "unreadable",
    reply: {
      _tag: "Failure",
      cause: Cause.fail(new Error("Failed to load orchestration V2 thread")),
    },
    feedback: { type: "error", title: "Could not open the parent thread" },
  },
])("keeps the child open with feedback when its parent is $parent", async (row) => {
  fixture.qualified = false;
  await using screen = await renderChild(row.reply);
  await parentRow(screen).click();
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(row.feedback));
  expect(read).toHaveBeenCalledWith({
    threadIds: ["parent-thread"],
  });
  expect(screen.router?.state.location.pathname).toBe(childPath);
});

it("opens a parent this client has not loaded", async () => {
  fixture.qualified = false;
  await using screen = await renderChild(live);
  await parentRow(screen).click();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe(parentPath));
  expect(toast).not.toHaveBeenCalled();
});

it("refuses a qualified historical parent before shell lookup, query or navigation", async () => {
  fixture.qualified = true;
  await using screen = await renderChild(live);
  await expect.element(parentRow(screen)).toBeDisabled();
  expect(readShell.mock.calls.length).toBeGreaterThan(0);
  expect(readShell.mock.calls.every(([ref]) => ref === null)).toBe(true);
  expect(read).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
  expect(screen.router?.state.location.pathname).toBe(childPath);
});

it("leaves the user where they went when the parent read answers late", async () => {
  fixture.qualified = false;
  let answerLate!: (reply: unknown) => void;
  const late = new Promise((resolve) => {
    answerLate = resolve;
  });
  await using screen = await renderChild(late, deleted);
  await parentRow(screen).click();
  await screen.router?.navigate({ to: "/new" });
  await act(async () => {
    answerLate(live);
    await late;
  });
  expect(toast).not.toHaveBeenCalled();
  expect(screen.router?.latestLocation.pathname).toBe("/new");
  await parentRow(screen).click();
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
  expect(screen.router?.latestLocation.pathname).toBe("/new");
});
