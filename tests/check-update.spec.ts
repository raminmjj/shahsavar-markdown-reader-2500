import { expect, test } from "@playwright/test";

test("About checks stable releases on demand, compares versions and permits retry", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (command: string) => command === "build_info" ? ["0.9.0", "rustc", "2"] : null,
      },
    });
  });
  let requests = 0;
  let version = "v0.9.0";
  let prerelease = false;
  let responseStatus = 200;
  await page.route("https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases/latest", route => {
    requests++;
    return route.fulfill({ status: responseStatus, json: { tag_name: version, prerelease, draft: false } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "دربارهٔ مارک‌داون‌خوان شهسوار" }).click();
  const dialog = page.getByRole("dialog", { name: "دربارهٔ مارک‌داون‌خوان شهسوار" });
  const check = dialog.getByRole("button", { name: "بررسی نسخهٔ جدید" });
  const download = dialog.getByRole("link", { name: "دانلود نسخهٔ جدید", includeHidden: true });
  const status = dialog.locator("#update-status");
  await expect(check).toBeEnabled();
  await expect.poll(() => requests).toBe(1);
  await expect(download).toBeHidden();
  version = "v0.10.0";
  await check.click();
  await expect(status).toContainText("0.10.0");
  await expect(download).toHaveAttribute("href", "https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases/tag/v0.10.0#assets");
  version = "v0.9.0";
  await check.click();
  await expect(status).toContainText("نسخهٔ جدیدتری منتشر نشده است");
  await expect(download).toBeHidden();
  version = "v0.11.0";
  prerelease = true;
  await check.click();
  await expect(status).toContainText("بررسی نسخه ممکن نشد");
  prerelease = false;
  responseStatus = 503;
  await check.click();
  await expect(check).toBeEnabled();
  await expect(download).toBeHidden();
  responseStatus = 200;
  await check.click();
  await expect(status).toContainText("0.11.0");
  expect(requests).toBe(6);
});

test("startup checks once after the launch document appears and offers the download in About", async ({ page }) => {
  let finishReading: ((file: string[]) => void) | undefined;
  await page.setViewportSize({ width: 1220, height: 780 });
  await page.exposeFunction("readStartupDocument", () => new Promise<string[]>(resolve => { finishReading = resolve; }));
  await page.addInitScript(() => {
    const app = window as Window & { readStartupDocument: () => Promise<string[]> };
    Object.assign(app, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (command: string) => {
          if (command === "launch_file") return "C:/notes.md";
          if (command === "read_markdown") return app.readStartupDocument();
          if (command === "build_info") return ["0.6.0", "rustc", "2"];
          return null;
        },
      },
    });
  });
  let requests = 0;
  await page.route("https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases/latest", async route => {
    requests++;
    expect(await page.locator("#preview h1").isVisible()).toBe(true);
    await route.fulfill({ json: { tag_name: "v0.7.0", draft: false, prerelease: false } });
  });
  await page.goto("/");
  await expect.poll(() => Boolean(finishReading)).toBe(true);
  expect(requests).toBe(0);
  const update = page.getByRole("button", { name: "به‌روزرسانی" });
  await expect(update).toBeHidden();
  finishReading?.(["notes.md", "# سند اولیه\n\nمتن سند"]);
  await expect(update).toBeVisible();
  const rowOffset = await page.locator(".brand").evaluate(element => {
    const brand = element.getBoundingClientRect();
    const button = document.querySelector("#open-update")!.getBoundingClientRect();
    return Math.abs(brand.top + brand.height / 2 - button.top - button.height / 2);
  });
  expect(rowOffset).toBeLessThan(3);
  await update.click();
  await expect(page.getByRole("dialog")).toContainText("0.7.0");
  await expect(page.getByRole("link", { name: "دانلود نسخهٔ جدید" })).toHaveAttribute("href", /\/tag\/v0\.7\.0#assets$/);
  expect(requests).toBe(1);
});
