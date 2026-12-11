import { expect, test, type Page } from "@playwright/test";

const diagram = "```mermaid\ngraph LR\n A[آغاز] --> B[پایان]\n```";

async function openText(page: Page, source: string) {
  await page.locator("#web-file-picker").setInputFiles({
    name: "test.md", mimeType: "text/markdown", buffer: Buffer.from(source),
  });
  await expect(page.locator("#document-name")).toHaveText("test.md");
}

test("Mermaid is opt-in and loads only for a matching fence, including after restart", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    if (/\/(?:diagrams\.ts|mermaid\.js)(?:\?|$)/.test(request.url())) requests.push(request.url());
  });
  await page.goto("/");
  await openText(page, diagram);
  const setting = page.locator("#reading-mermaid");
  await expect(setting).not.toBeChecked();
  await expect(page.locator("[data-mermaid] pre")).toBeVisible();
  await page.locator("summary").click();
  expect(requests).toEqual([]);
  await setting.check();
  await expect(page.locator(".diagram-viewport img")).toBeVisible({ timeout: 15000 });
  expect(requests.length).toBeGreaterThan(0);
  requests.length = 0;
  await page.reload();
  await expect(setting).toBeChecked();
  await openText(page, "mermaid\n\n```js\n// mermaid\n```");
  await expect(page.locator("pre")).toBeVisible();
  expect(requests).toEqual([]);
  await openText(page, diagram);
  await expect(page.locator(".diagram-viewport img")).toBeVisible();
  await page.locator("summary").click();
  await setting.uncheck();
  await expect(page.locator("[data-mermaid] pre")).toBeVisible();
  await expect(page.locator(".diagram-viewer")).toHaveCount(0);
  await page.reload();
  await expect(setting).not.toBeChecked();
});

test("a broken diagram preserves source and does not block zoom, theme or export on the next one", async ({ page }) => {
  await page.goto("/");
  await page.locator("summary").click();
  await page.locator("#reading-mermaid").check();
  await page.locator("summary").click();
  await openText(page, "```mermaid\nnot-a-diagram\n```\n\n" + diagram);
  await expect(page.locator(".diagram-warning")).toBeVisible({ timeout: 15000 });
  await expect(page.locator("pre").first()).toBeVisible();
  const image = page.locator(".diagram-viewport img");
  await expect(image).toBeVisible();
  await page.getByText("نمایش کد", { exact: true }).click();
  await expect(page.locator("pre").last()).toBeVisible();
  await page.getByText("نمایش نمودار", { exact: true }).click();
  await page.getByRole("button", { name: "تمام‌صفحه" }).click();
  await page.getByRole("button", { name: "بزرگ‌نمایی" }).click();
  await expect(page.getByText("125%")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".diagram-dialog")).toBeHidden();
  for (const format of ["SVG", "PNG"]) {
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "ذخیرهٔ " + format }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("diagram." + format.toLowerCase());
    expect(await file.failure()).toBeNull();
  }
  await page.locator("summary").click();
  await page.locator("#reading-theme").selectOption("dark");
  await expect(image).toHaveAttribute("src", /%231f252e/);
  await expect(page.locator(".diagram-warning")).toHaveCount(1);
});
