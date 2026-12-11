import { expect, test } from "@playwright/test";

test("Markdown blocks preview independently and preserve raw code", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const raw = "## گزارش\n\nRust در ابتدای این جمله آمده است.\n\n| ستون | Status |\n| --- | --- |\n| آماده | OK |\n\n```rust\nfn main() {}\n```\n";
  await page.goto("/");
  await page.locator("#web-file-picker").setInputFiles({
    name: "blocks.md", mimeType: "text/markdown",
    buffer: Buffer.from("````markdown\n" + raw + "````\n\n```md\n## گزارش\n```\n\n```text\nregular code\n```"),
  });
  const buttons = page.getByRole("button", { name: "پیش‌نمایش Markdown" });
  await expect(buttons).toHaveCount(2);
  const blocks = page.locator("#preview > .code-block");
  const outerCode = blocks.first().locator(":scope > pre");
  await expect(outerCode).toBeVisible();
  await buttons.first().click();
  await expect(outerCode).toBeHidden();
  const nested = blocks.first().locator(".markdown-in-code");
  await expect(nested.locator("p")).toHaveCSS("direction", "rtl");
  await expect(nested.getByRole("cell", { name: "OK" })).toBeVisible();
  await expect(blocks.nth(1).locator("pre")).toBeVisible();
  const clipboard = () => page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, "\n"));
  await nested.getByRole("button", { name: "کپی کد" }).click();
  await expect.poll(clipboard).toBe("fn main() {}\n");
  await blocks.first().locator(":scope > .code-bar").getByRole("button", { name: "کپی کد" }).click();
  await expect.poll(clipboard).toBe(raw);
  await page.getByRole("radio", { name: "LTR" }).check();
  await expect(nested.locator("p")).toHaveCSS("direction", "ltr");
  await blocks.first().getByRole("button", { name: "نمایش کد", exact: true }).click();
  await expect(outerCode).toBeVisible();
  await expect(nested).toBeHidden();
});

test("the About dialog exposes the maker and official project website", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "دربارهٔ مارک‌داون‌خوان شهسوار" });
  await button.click();
  const dialog = page.getByRole("dialog", { name: "دربارهٔ مارک‌داون‌خوان شهسوار" });
  await expect(dialog.getByText("Ramin Alirezaee", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "وب‌سایت مارک‌داون‌خوان شهسوار" }))
    .toHaveAttribute("href", "https://raminmjj.github.io/shahsavar-markdown-reader-2500/");
  await expect(dialog.locator("dt")).toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});
