import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { expect } from "vite-plus/test";
import * as GitManager from "./GitManager.ts";

it.effect("matches a host's mounted heads without confusing forks sharing a branch", () =>
  Effect.sync(() => {
    // A host that serves repositories below a mount names them without it.
    const repositoryNameFromRemoteUrl = (url: string) =>
      url.replace(/^https:\/\/[^/]+\/forgejo\//u, "").replace(/\.git$/u, "");
    for (const owner of ["maria", "reviewer"]) {
      const pr = {
        number: 42,
        title: "Greeting",
        url: "https://forgejo.example/forgejo/maria/project/pulls/42",
        baseRefName: "main",
        headRefName: "greeting",
        state: "open" as const,
        isDraft: false,
        closedAt: null,
        mergedAt: null,
        updatedAt: Option.none(),
        isCrossRepository: owner !== "maria",
        headRepositoryNameWithOwner: `${owner}/project`,
        headRepositoryOwnerLogin: owner,
      };
      const repository = GitManager.parseRepositoryNameWithOwnerFromRemoteUrl(
        `https://forgejo.example/forgejo/${owner}/project.git`,
        { repositoryNameFromRemoteUrl },
      );
      expect(repository).toBe(`${owner}/project`);
      const context = {
        headBranch: "greeting",
        headRepositoryNameWithOwner: repository,
        headRepositoryOwnerLogin: repository?.split("/")[0] ?? null,
        isCrossRepository: owner !== "maria",
      };
      expect(GitManager.matchesBranchHeadContext(pr, context)).toBe(true);
      expect(
        GitManager.matchesBranchHeadContext(pr, {
          ...context,
          headRepositoryNameWithOwner: "other/project",
          headRepositoryOwnerLogin: "other",
        }),
      ).toBe(false);
    }
    expect(
      GitManager.parseRepositoryNameWithOwnerFromRemoteUrl(
        "https://gitlab.example/group/maria/project.git",
        {},
      ),
    ).toBe("group/maria/project");
  }),
);

it.effect("rejects same-repo PR metadata when matching a cross-repo head context", () =>
  Effect.sync(() => {
    const headContext = {
      headBranch: "statemachine",
      headRepositoryNameWithOwner: "pingdotgg/codething-mvp",
      headRepositoryOwnerLogin: "pingdotgg",
      isCrossRepository: true,
    };

    expect(
      GitManager.matchesBranchHeadContext(
        {
          number: 41,
          title: "Same-repo PR",
          url: "https://github.com/pingdotgg/codething-mvp/pull/41",
          baseRefName: "main",
          headRefName: "statemachine",
          state: "open",
          updatedAt: Option.none(),
          isCrossRepository: false,
          headRepositoryNameWithOwner: "pingdotgg/codething-mvp",
          headRepositoryOwnerLogin: "pingdotgg",
        },
        headContext,
      ),
    ).toBe(false);

    expect(
      GitManager.matchesBranchHeadContext(
        {
          number: 142,
          title: "Fork PR",
          url: "https://github.com/pingdotgg/codething-mvp/pull/142",
          baseRefName: "main",
          headRefName: "statemachine",
          state: "open",
          updatedAt: Option.none(),
          isCrossRepository: true,
          headRepositoryNameWithOwner: "pingdotgg/codething-mvp",
          headRepositoryOwnerLogin: "pingdotgg",
        },
        headContext,
      ),
    ).toBe(true);
  }),
);

it.effect("accepts fork PR metadata when origin is the fork checkout remote", () =>
  Effect.sync(() => {
    const headContext = {
      headBranch: "t3code/git-audit-stability",
      headRepositoryNameWithOwner: "justsomelegs/t3code",
      headRepositoryOwnerLogin: "justsomelegs",
      isCrossRepository: false,
    };

    expect(
      GitManager.matchesBranchHeadContext(
        {
          number: 2284,
          title: "Improve branch mismatch warnings",
          url: "https://github.com/pingdotgg/t3code/pull/2284",
          baseRefName: "main",
          headRefName: "t3code/git-audit-stability",
          state: "open",
          updatedAt: Option.none(),
          isCrossRepository: true,
          headRepositoryNameWithOwner: "justsomelegs/t3code",
          headRepositoryOwnerLogin: "justsomelegs",
        },
        headContext,
      ),
    ).toBe(true);
  }),
);
