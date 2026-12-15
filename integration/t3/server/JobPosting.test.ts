import "../../preview/browserTestIsolation.ts";
import { chromium } from "playwright-core";
import { expect, it } from "@effect/vitest";
import { jobPostingPrompt } from "@paperkite/core/ApplicationPrompts";
import * as Effect from "effect/Effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { vi } from "vite-plus/test";
import { analyzeText } from "./StructuredAnalysis.ts";
import {
  analyzePostingText,
  postingText,
  postingUrl,
  renderPosting,
  usablePosting,
} from "./JobPosting.ts";

it("rechecks redirects and rejects local, credentialed and non-HTTPS targets", () => {
  const base = postingUrl("https://jobs.paperkite.com/jobs");
  expect(postingUrl("/design", base).pathname).toBe("/design");
  for (const url of [
    "http://jobs.paperkite.com",
    "https://red:blue@jobs.paperkite.com",
    "https://localhost",
    "//127.0.0.1",
    "//[::1]",
    "//100.87.54.242",
    "//jobs.paperkite.com:8080",
  ]) {
    expect(() => postingUrl(url, base)).toThrow();
  }
});

it("keeps job metadata and readable text while discarding scripts and styles", () => {
  expect(
    postingText(
      '<style>hidden</style><script>noise</script><script type="application/ld+json">{"title":"UX"}</script><p>A &amp; B</p>',
    ),
  ).toBe('{"title":"UX"} A & B');
  expect(() => postingText("<script>empty</script>")).toThrow();
});

it("does not present an error page or an impossible deadline as extracted data", () => {
  const fields = { company: "", position: "", deadline: "2026-02-29", contact: "", posting: "" };
  expect(usablePosting(fields)).toBeNull();
  expect(usablePosting({ ...fields, company: "Orbit" })?.deadline).toBe("");
  expect(usablePosting({ ...fields, position: "Design", deadline: "2028-02-29" })?.deadline).toBe(
    "2028-02-29",
  );
});

it("reads a JavaScript-rendered job in an isolated browser and blocks local subrequests", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: "block" });
    const requests: string[] = [];
    const text = await renderPosting(
      page,
      "https://jobs.paperkite.com/design",
      new AbortController().signal,
      async (href) => {
        const url = new URL(href);
        requests.push(url.pathname);
        return url.pathname === "/design"
          ? {
              url,
              contentType: "text/html",
              body: Buffer.from(
                `<body><main></main><script src="https://127.0.0.1/local.js"></script><script src="/job.js"></script></body>`,
              ),
            }
          : {
              url,
              contentType: "application/javascript",
              body: Buffer.from(
                'document.querySelector("main").textContent="Product designer at Orbit. Help design our next product and work with the European design team.".repeat(4);',
              ),
            };
      },
    );
    expect(text).toContain("Product designer at Orbit");
    expect(requests).toEqual(["/design", "/job.js"]);
  } finally {
    await browser.close();
  }
});

it("reads the embedded JobPosting when the visible page is only a shell", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: "block" });
    const text = await renderPosting(
      page,
      "https://jobs.paperkite.com/design",
      new AbortController().signal,
      async (href) => ({
        url: new URL(href),
        contentType: "text/html",
        body: Buffer.from(`<script type="application/ld+json">{"@type":"WebPage","name":"ignore this"}</script>
        <script type="application/ld+json">{"@type":"JobPosting","description":"&lt;p&gt;${"Help our team design accessible products. ".repeat(9)}&lt;/p&gt;"}</script>
        <body>Skip to content</body>`),
      }),
    );
    expect(text).toContain("Help our team design accessible products.");
    expect(text).not.toContain("&lt;p&gt;");
    expect(text).not.toContain("ignore this");
  } finally {
    await browser.close();
  }
});

vi.mock(import("./StructuredAnalysis.ts"), () => ({ analyzeText: vi.fn() }));

it.effect("matches the extraction preview without including the submitted posting", () =>
  Effect.gen(function* () {
    const model = vi.mocked(analyzeText);
    const posting = 'Example Ltd.\nDeveloper "frontend"';
    model.mockReturnValue(
      Effect.succeed(
        JSON.stringify({
          company: "Example Ltd.",
          position: "Developer",
          posting,
          deadline: "",
          contact: "",
        }),
      ),
    );
    yield* analyzePostingText(posting);
    const preview = jobPostingPrompt(JSON.stringify("{{posting}}"));
    expect(preview).not.toContain("Example Ltd.");
    expect(preview.replace('"{{posting}}"', JSON.stringify(posting))).toBe(
      model.mock.calls[0]?.[0],
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);
