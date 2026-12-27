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
  await page.locator("#open-find").tap();
  await page.locator("#find-query").fill("سلام");
  await expect(page.locator("#find-status")).toHaveText("۱ از ۱");
  await page.locator("#find-close").tap();
  await expect(page.locator("#find-query")).toBeHidden();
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

test("the Android toolbar stays below the status bar and shows only a newer Android update", async ({ page }) => {
  const updates = "https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases?per_page=100";
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    localStorage.setItem("shahsavar.interface-language", "en");
    const source = "# First heading\n\n" + "Long Markdown document.\n\n".repeat(75);
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string, args: unknown) => {
          if (name === "android_status_bar_inset") return 24;
          if (name === "take_markdown") return ["a-long-document-name-for-a-small-screen.md", source];
          if (name === "plugin:app|version") return "0.9.0-android.1";
          if (name === "plugin:opener|open_url") document.documentElement.dataset.openedUrl = JSON.stringify(args);
        },
      },
    });
  });
  await page.route(updates, async route => {
    await route.fulfill({ json: [
      { tag_name: "v9.0.0", draft: false, assets: [{ name: "desktop.exe", size: 10 }] },
      { tag_name: "android-test-0.9.0.1", draft: false, assets: [{ name: "current.apk", size: 10 }] },
    ] });
  });
  const checked = page.waitForResponse(updates);
  await page.goto("/");
  await checked;
  await expect(page.locator("#android-update-dot")).toBeHidden();
  await page.unroute(updates);
  await page.route(updates, route => route.fulfill({ json: [
    { tag_name: "android-test-9.0.0.1", draft: true, assets: [{ name: "draft.apk", size: 10 }] },
    { tag_name: "android-test-0.9.0.2", draft: false, assets: [{ name: "older.apk", size: 10 }] },
    { tag_name: "android-test-0.9.0.3", draft: false, assets: [{ name: "new.apk", size: 10 }] },
  ] }));
  await page.reload();
  const open = page.getByRole("button", { name: "Open file", exact: true });
  await expect(page.locator("#android-file-name")).toHaveText("a-long-document-name-for-a-small-screen.md");
  await expect(page.locator("#android-update-dot")).toBeVisible();
  const before = await open.boundingBox();
  expect(before!.y).toBeGreaterThanOrEqual(24);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(await open.boundingBox()).toEqual(before);
  await page.locator("#more-actions > summary").tap();
  const download = page.getByRole("button", { name: "Download update (0.9.0.3)", exact: true });
  await expect(download).toBeVisible();
  await download.tap();
  await expect(page.locator("html")).toHaveAttribute("data-opened-url", /releases\/tag\/android-test-0\.9\.0\.3#assets/);
  await page.locator("#reading-settings > summary").tap();
  await expect(page.locator("#reading-settings .direction-control")).toBeVisible();
});

test("stable Android installs only offer newer stable releases with an APK", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("shahsavar.interface-language", "en");
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => name === "plugin:app|version" ? "0.10.0" : undefined,
      },
    });
  });
  await page.route("https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases?per_page=100", route => {
    const apk = { name: "Shahsavar-2500-android-arm64.apk", size: 10 };
    return route.fulfill({ json: [
      { tag_name: "v0.10.0", draft: false, prerelease: false, assets: [apk] },
      { tag_name: "v0.12.0", draft: false, prerelease: false, assets: [{ name: "desktop.exe", size: 10 }] },
      { tag_name: "android-test-0.13.0.1", draft: false, prerelease: true, assets: [apk] },
      { tag_name: "v0.11.0", draft: false, prerelease: false, assets: [apk] },
    ] });
  });
  await page.goto("/");
  await expect(page.locator("#android-update-dot")).toBeVisible();
  await page.locator("#more-actions > summary").tap();
  await expect(page.getByRole("button", { name: "Download update (0.11.0)", exact: true })).toBeVisible();
});

test("Android full-screen text and diagram controls clear the status bar", async ({ page }) => {
  const statusBarHeight = 32;
  await page.addInitScript(({ inset }) => {
    localStorage.setItem("shahsavar.interface-language", "en");
    const source = ["```text", "Example text", "```", "", "```mermaid", "graph TD; A --> B", "```"].join("\n");
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => {
          if (name === "android_status_bar_inset") return inset;
          if (name === "take_markdown") return ["fullscreen.md", source];
        },
      },
    });
  }, { inset: statusBarHeight });
  await page.goto("/");

  const textDialog = page.locator("#text-block-dialog");
  await page.getByRole("button", { name: "View full screen", exact: true }).tap();
  const close = textDialog.getByRole("button", { name: "Close", exact: true });
  await expect.poll(async () => (await close.boundingBox())?.y).toBeGreaterThanOrEqual(statusBarHeight);
  await close.tap();
  await expect(textDialog).toBeHidden();

  await page.locator("#reading-settings > summary").tap();
  await page.locator("#reading-mermaid").check();
  await page.locator("#reading-settings > summary").tap();
  const diagramDialog = page.locator(".diagram-dialog");
  await page.getByRole("button", { name: "Full screen", exact: true }).tap();
  const back = diagramDialog.getByRole("button", { name: "Back", exact: true });
  await expect.poll(async () => (await back.boundingBox())?.y).toBeGreaterThanOrEqual(statusBarHeight);
  await back.tap();
  await expect(diagramDialog).toBeHidden();
});
