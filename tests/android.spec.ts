import { expect, test } from "@playwright/test";

test.use({
  userAgent: "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/130.0.0.0",
  viewport: { width: 360, height: 740 },
  hasTouch: true,
});

test("Android opens a local Markdown file without desktop commands", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { isTauri: true, __TAURI_INTERNALS__: { invoke: async () => [] } });
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/android/);
  const picker = page.waitForEvent("filechooser");
  await page.locator("#open-file").tap();
  await (await picker).setFiles({
    name: "نمونه.MD",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("# سلام\n\nHello Android"),
  });
  await expect(page.locator("#preview h1")).toHaveText("سلام");
  await expect(page.locator("#preview p")).toHaveText("Hello Android");
  await expect(page.locator("#open-recent")).toBeHidden();
  await expect(page.locator("#export-pdf")).toHaveJSProperty("hidden", true);
  await page.locator("#web-file-picker").setInputFiles({
    name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("# Wrong"),
  });
  await expect(page.locator("#status")).not.toBeEmpty();
  await expect(page.locator("#preview h1")).toHaveText("سلام");
});

test("Open With handles launch and subsequent documents", async ({ page }) => {
  await page.addInitScript(() => {
    const files = [["اول.md", "# اول"], ["second.markdown", "# Second"], ["unsupported_file"]];
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => name === "take_markdown" ? files.shift() : null,
      },
    });
  });
  await page.goto("/");
  const heading = page.locator("#preview h1");
  await expect(heading).toHaveText("اول");
  await page.evaluate(() => window.dispatchEvent(new Event("markdown-intent")));
  await expect(heading).toHaveText("Second");
  await page.evaluate(() => window.dispatchEvent(new Event("markdown-intent")));
  await expect(page.locator("#status")).not.toBeEmpty();
  await expect(heading).toHaveText("Second");
});

test("an empty notification does not discard an Open With document already being read", async ({ page }) => {
  await page.addInitScript(() => {
    let reads = 0;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => {
          if (name !== "take_markdown" || ++reads > 1) return [];
          return new Promise(resolve => {
            window.addEventListener("finish-test-read", () => resolve(["first.md", "# First"]), { once: true });
            document.documentElement.dataset.testReading = "true";
          });
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-test-reading", "true");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("markdown-intent"));
    window.dispatchEvent(new Event("finish-test-read"));
  });
  await expect(page.locator("#preview h1")).toHaveText("First");
});
