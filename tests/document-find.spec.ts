import { expect, test } from "@playwright/test";

test("Find searches only the visible document and supports keyboard navigation", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("shahsavar.interface-language", "en"));
  await page.goto("/");
  await page.locator("#web-file-picker").setInputFiles({
    name: "test.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Document\n\nHello **world**\n\nHELLO world\n\n```text\nsource\n```"),
  });
  await expect(page.locator("#preview h1")).toHaveText("Document");

  await page.keyboard.press("Control+f");
  const query = page.locator("#find-query");
  const status = page.locator("#find-status");
  await expect(query).toBeFocused();
  await query.fill("hello world");
  await expect(status).toHaveText("1 of 2");
  await expect.poll(() => page.evaluate(() => [...CSS.highlights.get("document-find-current")!][0].toString()))
    .toBe("Hello world");
  await query.press("Enter");
  await expect(status).toHaveText("2 of 2");
  await page.locator("#find-next").click();
  await expect(status).toHaveText("1 of 2");
  await page.locator("#find-previous").click();
  await expect(status).toHaveText("2 of 2");
  await query.fill("Copy code");
  await expect(status).toHaveText("No matches");
  await query.fill("Open file");
  await expect(status).toHaveText("No matches");
  await query.press("Escape");
  await expect(query).toBeHidden();
  await expect(page.locator("#open-find")).toBeFocused();
  await page.keyboard.press("Meta+f");
  await expect(query).toBeFocused();
  await page.locator("#web-file-picker").setInputFiles({
    name: "next.md", mimeType: "text/markdown", buffer: Buffer.from("# Next"),
  });
  await expect(query).toBeHidden();
  await page.locator("#open-find").click();
  await expect(query).toHaveValue("");
});
