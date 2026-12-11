import { ProjectId, SourceControlProviderKind } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { pullRequestSyncKey } from "./pullRequestSyncKey.ts";

describe("pullRequestSyncKey", () => {
  const reference = { projectId: ProjectId.make("project"), repository: "web", number: 7 };
  // The product registry has no forge definitions; native-looking data remains opaque.
  it("uses generic host fallback without inferring a retired forge repository selector", () => {
    const canonicalKey = "ssh.dev.azure.com/v3/org/project/web";
    const identity = {
      canonicalKey,
      provider: SourceControlProviderKind.make("azure-devops"),
      name: "web",
      displayName: canonicalKey.split("/").slice(1).join("/"),
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: `https://${canonicalKey}`,
      },
    };
    const expected = { host: "ssh.dev.azure.com", repository: "web", number: 7 };
    expect(pullRequestSyncKey(reference, identity)).toEqual(expected);
    expect(
      pullRequestSyncKey({ ...reference, host: canonicalKey.split("/")[0]! }, identity),
    ).toEqual(expected);
    expect(pullRequestSyncKey({ ...reference, repository: "other" }, identity)).toEqual({
      ...expected,
      repository: "other",
    });
    expect(pullRequestSyncKey({ ...reference, host: "unrelated.test" }, identity)).toEqual({
      ...expected,
      host: "unrelated.test",
    });
  });
  it("keeps unknown hosts distinct and normalizes generic keys without a checkout", () => {
    expect(
      pullRequestSyncKey({
        ...reference,
        host: "org.visualstudio.com",
        repository: "project/_git/web",
      }),
    ).toEqual({ host: "org.visualstudio.com", repository: "project/_git/web", number: 7 });
    expect(
      pullRequestSyncKey({ ...reference, host: "GitHub.Com", repository: "ACME/Web" }),
    ).toEqual({ host: "github.com", repository: "acme/web", number: 7 });
    expect(pullRequestSyncKey(reference)).toBeNull();
  });
});
