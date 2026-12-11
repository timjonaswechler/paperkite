import "./browserTestIsolation.ts";

// @effect-diagnostics-next-line nodeBuiltinImport:off -- Supplies only a fresh synthetic file to native Playwright upload.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Hands an absolute synthetic path to Playwright.
import * as NodePath from "node:path";

import { chromium } from "playwright-core";
import { expect, it } from "vite-plus/test";
import * as ServerBrowserPage from "./ServerBrowserPage.ts";

it("uploads a server-local file over 50 MB through the real file input", async () => {
  const directory = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-upload-")),
  );
  const file = NodePath.join(directory, "large.bin");
  NodeFS.writeFileSync(file, "");
  NodeFS.truncateSync(file, 51 * 1024 * 1024);
  try {
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.setContent('<input type="file" multiple>');
      expect(await ServerBrowserPage.setInputFiles(page, { locator: "input", paths: [file] })).toBe(
        true,
      );
      expect(
        await page
          .locator("input")
          .evaluate((input) =>
            Array.from(
              (input as unknown as { files: ArrayLike<{ name: string; size: number }> }).files,
              ({ name, size }) => ({ name, size }),
            ),
          ),
      ).toEqual([{ name: "large.bin", size: 51 * 1024 * 1024 }]);
    } finally {
      await browser.close();
    }
  } finally {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});

it("passes real elements into isolated select/scroll code and validates returned options", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent(`
      <select id="choice"><option value="a">Alpha</option><option value="b">  Beta  </option></select>
      <button id="custom">Custom dropdown</button>
      <div id="scroller" style="width:100px;height:100px;overflow:auto;scroll-behavior:auto">
        <div style="width:1000px;height:1000px"></div>
      </div>
    `);
    expect(await ServerBrowserPage.select(page, { selector: "#choice", values: ["Beta"] })).toEqual(
      { selected: ["b"] },
    );
    await expect(
      ServerBrowserPage.select(page, { selector: "#custom", values: ["Beta"] }),
    ).rejects.toMatchObject({ tag: "PreviewAutomationTargetNotEditableError" });
    await ServerBrowserPage.scroll(page, { selector: "#scroller", deltaX: 13, deltaY: 47 });
    expect(
      await page.evaluate(`(() => {
      const target = document.querySelector('#scroller');
      return { x: target.scrollLeft, y: target.scrollTop };
    })()`),
    ).toEqual({ x: 13, y: 47 });
  } finally {
    await browser.close();
  }
});
