import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";

import * as ProjectEnrichmentService from "./ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "./ProjectFaviconResolver.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";

type ResolverReply =
  | { readonly _tag: "success"; readonly faviconPath: string | null }
  | {
      readonly _tag: "failure";
      readonly error: ProjectFaviconResolver.ProjectFaviconResolutionError;
    };

interface ResolverCall {
  readonly workspaceRoot: string;
  readonly occurrence: number;
  readonly reply: Deferred.Deferred<ResolverReply>;
}

const makeResolverFixture = Effect.gen(function* () {
  const started = yield* Queue.unbounded<ResolverCall>();
  const interrupted = yield* Queue.unbounded<ResolverCall>();
  const calls = yield* Ref.make(new Map<string, number>());
  const invalidations = yield* Ref.make<ReadonlyArray<string>>([]);

  const resolver = ProjectFaviconResolver.ProjectFaviconResolver.of({
    resolvePath: (workspaceRoot) =>
      Effect.gen(function* () {
        const occurrence = yield* Ref.modify(calls, (current) => {
          const next = new Map(current);
          const occurrence = (next.get(workspaceRoot) ?? 0) + 1;
          next.set(workspaceRoot, occurrence);
          return [occurrence, next] as const;
        });
        const call = {
          workspaceRoot,
          occurrence,
          reply: yield* Deferred.make<ResolverReply>(),
        };
        yield* Queue.offer(started, call);
        const reply = yield* Deferred.await(call.reply).pipe(
          Effect.onInterrupt(() => Queue.offer(interrupted, call).pipe(Effect.asVoid)),
        );
        if (reply._tag === "failure") return yield* reply.error;
        return reply.faviconPath;
      }),
    invalidate: (workspaceRoot) =>
      Ref.update(invalidations, (current) => [...current, workspaceRoot]),
  });

  return { resolver, started, interrupted, calls, invalidations } as const;
});

const resolve = (call: ResolverCall, faviconPath: string | null) =>
  Deferred.succeed(call.reply, { _tag: "success", faviconPath } as const);

const reject = (call: ResolverCall, error: ProjectFaviconResolver.ProjectFaviconResolutionError) =>
  Deferred.succeed(call.reply, { _tag: "failure", error } as const);

const callCount = (calls: ReadonlyMap<string, number>, workspaceRoot: string) =>
  calls.get(workspaceRoot) ?? 0;

const missingWorkspaceError = (workspaceRoot: string) =>
  new ProjectFaviconResolver.ProjectFaviconResolutionError({
    operation: "normalize-workspace",
    workspaceRoot,
    cause: new WorkspacePaths.WorkspaceRootNotExistsError({
      workspaceRoot,
      normalizedWorkspaceRoot: workspaceRoot,
    }),
  });

it.effect("keeps enrichment Gitless and schedules cold favicon reads", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeResolverFixture;
      const service = yield* ProjectEnrichmentService.make({ concurrency: 1 }).pipe(
        Effect.provideService(ProjectFaviconResolver.ProjectFaviconResolver, fixture.resolver),
      );
      const workspaceRoot = "/ordinary/project";

      expect(yield* service.peek(workspaceRoot)).toEqual({
        repositoryIdentity: null,
        faviconPath: null,
        repositoryIdentityResolved: false,
      });
      expect(yield* service.readRepositoryIdentity(workspaceRoot)).toBeNull();
      expect((yield* Ref.get(fixture.calls)).size).toBe(0);

      expect(yield* service.getAvailable(workspaceRoot)).toEqual({
        repositoryIdentity: null,
        faviconPath: null,
        repositoryIdentityResolved: false,
      });
      const first = yield* Queue.take(fixture.started);
      expect(first).toMatchObject({ workspaceRoot, occurrence: 1 });
      yield* resolve(first, "/ordinary/project/favicon.svg");

      yield* service.request("cache-barrier");
      const barrier = yield* Queue.take(fixture.started);
      expect(barrier.workspaceRoot).toBe("cache-barrier");
      expect(yield* service.peek(workspaceRoot)).toEqual({
        repositoryIdentity: null,
        faviconPath: "/ordinary/project/favicon.svg",
        repositoryIdentityResolved: false,
      });
      yield* resolve(barrier, null);
    }),
  ),
);

it.effect("deduplicates work, caches null and success, and reloads invalidated roots", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeResolverFixture;
      const service = yield* ProjectEnrichmentService.make({ concurrency: 1 }).pipe(
        Effect.provideService(ProjectFaviconResolver.ProjectFaviconResolver, fixture.resolver),
      );

      expect((yield* service.getAvailable("A")).faviconPath).toBeNull();
      const firstA = yield* Queue.take(fixture.started);
      yield* service.request("A");
      yield* service.request("B");
      yield* resolve(firstA, "/A-before.svg");

      const firstB = yield* Queue.take(fixture.started);
      expect(firstB).toMatchObject({ workspaceRoot: "B", occurrence: 1 });
      expect((yield* service.peek("A")).faviconPath).toBe("/A-before.svg");
      yield* service.request("A");
      yield* resolve(firstB, null);

      yield* service.request("C");
      const firstC = yield* Queue.take(fixture.started);
      expect(firstC.workspaceRoot).toBe("C");
      expect((yield* service.peek("B")).faviconPath).toBeNull();
      yield* service.request("B");
      yield* service.request("D");
      yield* resolve(firstC, "/C.svg");

      const firstD = yield* Queue.take(fixture.started);
      expect(firstD.workspaceRoot).toBe("D");
      expect(callCount(yield* Ref.get(fixture.calls), "B")).toBe(1);
      yield* service.invalidate(["A", "A", "B"]);
      expect(new Set(yield* Ref.get(fixture.invalidations))).toEqual(new Set(["A", "B"]));
      expect((yield* service.peek("A")).faviconPath).toBeNull();
      expect((yield* service.peek("B")).faviconPath).toBeNull();
      expect((yield* service.getAvailable("A")).faviconPath).toBeNull();
      expect((yield* service.getAvailable("B")).faviconPath).toBeNull();
      yield* service.request("E");
      yield* resolve(firstD, "/D.svg");

      const secondA = yield* Queue.take(fixture.started);
      expect(secondA).toMatchObject({ workspaceRoot: "A", occurrence: 2 });
      yield* resolve(secondA, "/A-after.svg");
      const secondB = yield* Queue.take(fixture.started);
      expect(secondB).toMatchObject({ workspaceRoot: "B", occurrence: 2 });
      expect((yield* service.peek("A")).faviconPath).toBe("/A-after.svg");
      yield* resolve(secondB, "/B-after.svg");

      const finalE = yield* Queue.take(fixture.started);
      expect(finalE.workspaceRoot).toBe("E");
      expect((yield* service.peek("B")).faviconPath).toBe("/B-after.svg");
      yield* resolve(finalE, null);
    }),
  ),
);

it.effect("bounds pending roots while keeping the configured worker concurrency", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeResolverFixture;
      const service = yield* ProjectEnrichmentService.make({ concurrency: 2, maxPending: 3 }).pipe(
        Effect.provideService(ProjectFaviconResolver.ProjectFaviconResolver, fixture.resolver),
      );

      yield* service.request("A");
      const firstA = yield* Queue.take(fixture.started);
      yield* service.request("B");
      const firstB = yield* Queue.take(fixture.started);
      expect(firstA.workspaceRoot).toBe("A");
      expect(firstB.workspaceRoot).toBe("B");

      yield* service.request("C");
      yield* service.request("D");
      // Let any extra worker report itself while both permitted calls remain blocked.
      yield* Effect.yieldNow;
      expect([...(yield* Ref.get(fixture.calls)).keys()].sort()).toEqual(["A", "B"]);
      yield* resolve(firstA, "/A.svg");
      const firstC = yield* Queue.take(fixture.started);
      expect(firstC.workspaceRoot).toBe("C");
      expect((yield* service.peek("A")).faviconPath).toBe("/A.svg");

      yield* service.request("E");
      yield* resolve(firstB, "/B.svg");
      const firstE = yield* Queue.take(fixture.started);
      expect(firstE.workspaceRoot).toBe("E");
      expect((yield* service.peek("B")).faviconPath).toBe("/B.svg");
      expect(callCount(yield* Ref.get(fixture.calls), "D")).toBe(0);

      yield* resolve(firstC, "/C.svg");
      yield* resolve(firstE, "/E.svg");
    }),
  ),
);

it.effect("treats a missing workspace as a cached optional miss until invalidation", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeResolverFixture;
      const service = yield* ProjectEnrichmentService.make({ concurrency: 1 }).pipe(
        Effect.provideService(ProjectFaviconResolver.ProjectFaviconResolver, fixture.resolver),
      );
      const missingRoot = "/ordinary/not-yet-created";

      yield* service.request(missingRoot);
      const missing = yield* Queue.take(fixture.started);
      yield* reject(missing, missingWorkspaceError(missingRoot));
      yield* service.request("barrier");
      const barrier = yield* Queue.take(fixture.started);
      expect((yield* service.peek(missingRoot)).faviconPath).toBeNull();
      yield* resolve(barrier, null);

      yield* service.request(missingRoot);
      yield* service.request("barrier-after-cache");
      const afterCache = yield* Queue.take(fixture.started);
      expect(afterCache.workspaceRoot).toBe("barrier-after-cache");
      expect(callCount(yield* Ref.get(fixture.calls), missingRoot)).toBe(1);
      yield* resolve(afterCache, null);

      yield* service.invalidate([missingRoot]);
      yield* service.request(missingRoot);
      const retried = yield* Queue.take(fixture.started);
      expect(retried).toMatchObject({ workspaceRoot: missingRoot, occurrence: 2 });
      yield* resolve(retried, "/created-later/favicon.svg");
      yield* service.request("final-barrier");
      const finalBarrier = yield* Queue.take(fixture.started);
      expect((yield* service.peek(missingRoot)).faviconPath).toBe("/created-later/favicon.svg");
      yield* resolve(finalBarrier, null);
    }),
  ),
);

it.effect("interrupts scoped favicon work when the service scope closes", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeResolverFixture;
      const keepScopeOpen = yield* Deferred.make<void>();
      const owner = yield* Effect.scoped(
        Effect.gen(function* () {
          const service = yield* ProjectEnrichmentService.make({ concurrency: 1 }).pipe(
            Effect.provideService(ProjectFaviconResolver.ProjectFaviconResolver, fixture.resolver),
          );
          yield* service.request("pending-workspace");
          yield* Deferred.await(keepScopeOpen);
        }),
      ).pipe(Effect.forkScoped);

      const pending = yield* Queue.take(fixture.started);
      expect(pending.workspaceRoot).toBe("pending-workspace");
      yield* Fiber.interrupt(owner);
      const stopped = yield* Queue.take(fixture.interrupted);
      expect(stopped).toMatchObject({ workspaceRoot: "pending-workspace", occurrence: 1 });
    }),
  ),
);
