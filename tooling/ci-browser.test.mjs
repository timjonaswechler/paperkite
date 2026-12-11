import * as NodeAssert from "node:assert/strict";
import * as NodeFS from "node:fs";
import * as NodeTest from "node:test";

const workflow = NodeFS.readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

function assertBrowserPrerequisite(source) {
  const job = source.split("  native-tests:\n")[1]?.split("\n  check:\n")[0];
  NodeAssert.ok(job, "native test matrix must exist");
  NodeAssert.match(job, /package: \["@t3tools\/web", "t3"\]/);
  NodeAssert.match(job, /timeout-minutes: 30\n/);
  NodeAssert.doesNotMatch(job, /continue-on-error:/);
  const steps = job.split(/^      - /m).slice(1);
  const installs = steps.filter((step) => step.includes("playwright install"));
  NodeAssert.equal(installs.length, 1, "both jobs use the same pinned Playwright CLI");
  NodeAssert.equal(
    installs[0].trim(),
    "name: Install Chromium for native browser tests\n" +
      "        working-directory: .build/t3/apps/web\n" +
      "        run: pnpm exec playwright install --with-deps chromium",
    "Chromium installation must be unconditional for both native matrix packages",
  );
  const suite = steps.find((step) => step.startsWith("name: Native suite on composed sources\n"));
  NodeAssert.ok(suite);
  NodeAssert.equal(
    suite.trim(),
    "name: Native suite on composed sources\n" +
      "        working-directory: .build/t3\n" +
      "        run: pnpm exec vp run --filter '${{ matrix.package }}' test",
  );
  const setup = steps.findIndex((step) => step.trim() === "run: pnpm setup");
  NodeAssert.ok(setup >= 0 && setup < steps.indexOf(installs[0]));
  NodeAssert.ok(steps.indexOf(installs[0]) < steps.indexOf(suite));
}

NodeTest.test(
  "both native matrix packages install pinned Chromium before their unchanged suite",
  () => {
    assertBrowserPrerequisite(workflow);
  },
);

NodeTest.test(
  "browser prerequisite regression rejects a web-only gate, ignored failure and late install",
  () => {
    const install =
      "      - name: Install Chromium for native browser tests\n" +
      "        working-directory: .build/t3/apps/web\n" +
      "        run: pnpm exec playwright install --with-deps chromium\n";
    NodeAssert.ok(workflow.includes(install));
    for (const extra of [
      "        if: matrix.package == '@t3tools/web'\n",
      "        continue-on-error: true\n",
    ]) {
      NodeAssert.throws(() =>
        assertBrowserPrerequisite(
          workflow.replace(
            install,
            install.replace("        working-", `${extra}        working-`),
          ),
        ),
      );
    }
    const late = workflow
      .replace(install, "")
      .replace(
        "      - run: pnpm upstream:check\n\n  check:",
        `${install}      - run: pnpm upstream:check\n\n  check:`,
      );
    NodeAssert.notEqual(late, workflow);
    NodeAssert.throws(() => assertBrowserPrerequisite(late));
  },
);
