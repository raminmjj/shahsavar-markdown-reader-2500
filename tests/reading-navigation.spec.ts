import { expect, test } from "@playwright/test";

const paragraphs = Array.from({ length: 28 }, (_, index) => `پاراگراف ${index + 1} برای آزمایش پیمایش سند.`).join("\n\n");
const source = `# آغاز\n\n${paragraphs}\n\n## بخش میانی\n\n${paragraphs}\n\n### پایان\n\n${paragraphs}`;

test("the contents sidebar follows scrolling and works in a narrow window", async ({ page }) => {
  await page.goto("/");
  await page.locator("#web-file-picker").setInputFiles({
    name: "sections.md", mimeType: "text/markdown", buffer: Buffer.from(source),
  });
  const contents = page.getByRole("navigation", { name: "فهرست مطالب" });
  const middle = contents.getByRole("button", { name: "بخش میانی" });
  await expect(contents.getByRole("button")).toHaveCount(3);
  await middle.click();
  await expect(middle).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "بخش میانی" })).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(contents.getByRole("button", { name: "پایان" })).toHaveAttribute("aria-current", "location");
  await page.setViewportSize({ width: 490, height: 780 });
  const toggle = page.getByRole("button", { name: "فهرست مطالب" });
  await expect(contents).toBeHidden();
  await toggle.click();
  await middle.click();
  await expect(contents).toBeHidden();
  await expect(page.getByRole("heading", { name: "بخش میانی" })).toBeFocused();
});

test("recent files distinguish identical names and restore position after reload", async ({ page }) => {
  await page.setViewportSize({ width: 1220, height: 780 });
  await page.route("https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases/latest", route => route.abort());
  const firstPath = "C:/first/notes.md";
  const secondPath = "C:/second/notes.md";
  await page.addInitScript(({ source, firstPath, secondPath }) => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (command: string, args?: { path: string }) => {
          if (command === "launch_file" && !sessionStorage.getItem("mock-opened")) {
            sessionStorage.setItem("mock-opened", "1");
            return firstPath;
          }
          if (command === "plugin:dialog|open") return secondPath;
          if (command === "read_markdown") {
            return ["notes.md", args?.path === firstPath ? source : "# سند دوم"];
          }
          return null;
        },
      },
    });
  }, { source, firstPath, secondPath });
  await page.goto("/");
  const contents = page.getByRole("navigation", { name: "فهرست مطالب" });
  await expect(contents).toBeVisible();
  const header = await page.locator(".app-bar").evaluate(bar => {
    const center = (element: Element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.top + bounds.height / 2;
    };
    const brand = center(bar.querySelector(".brand")!);
    return Array.from(bar.querySelectorAll(".toolbar > :not([hidden])"), control => Math.abs(center(control) - brand));
  });
  expect(Math.max(...header)).toBeLessThan(3);
  await contents.getByRole("button", { name: "بخش میانی" }).click();
  await page.evaluate(() => window.scrollBy(0, 110));
  const heading = page.getByRole("heading", { name: "بخش میانی" });
  await expect(heading).toBeFocused();
  const savedTop = await heading.evaluate(element => element.getBoundingClientRect().top);
  await page.getByRole("button", { name: "باز کردن فایل" }).click();
  await expect(page.getByRole("heading", { name: "سند دوم" })).toBeVisible();
  await page.reload();
  const recent = page.getByRole("button", { name: "فایل‌های اخیر" });
  await recent.click();
  const dialog = page.getByRole("dialog", { name: "فایل‌های اخیر" });
  await expect(dialog.getByText("notes.md", { exact: true })).toHaveCount(2);
  await dialog.getByRole("button", { name: new RegExp(firstPath) }).click();
  await expect.poll(async () => {
    const restoredTop = await heading.evaluate(element => element.getBoundingClientRect().top);
    return Math.abs(restoredTop - savedTop);
  }).toBeLessThan(3);
  await recent.click();
  await dialog.getByRole("button", { name: "پاک کردن فهرست" }).click();
  await expect(dialog.getByText("هنوز فایلی باز نکرده‌اید.")).toBeVisible();
});
