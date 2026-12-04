import { chromium } from "playwright-core";
import { expect, it } from "vite-plus/test";
import * as ServerBrowserPage from "./ServerBrowserPage.ts";

it("passes real elements into isolated select/scroll code and validates returned options", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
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
