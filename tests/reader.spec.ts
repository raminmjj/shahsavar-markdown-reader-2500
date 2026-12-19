import { expect, test } from "@playwright/test";

const appName = "Shahsavar Markdown Reader 2500";

test("the reference document isolates mixed directions and keeps code LTR", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  await expect(page).toHaveTitle(`${appName} - mixed-persian-english.md`);

  const command = page.getByText("cargo tauri dev", { exact: true });
  const persian = page.locator("p").filter({ has: command });
  const english = page.getByText("This English paragraph", { exact: false });
  const ambiguous = page.getByText("Tauri در ابتدای", { exact: false });
  const firstPersianCell = page.getByRole("cell", { name: "باز کردن فایل", exact: true });
  const firstEnglishCell = page.getByRole("cell", { name: "Read a local document" });

  await expect(persian).toHaveCSS("direction", "rtl");
  await expect(command).toHaveCSS("direction", "ltr");
  await expect(english).toHaveCSS("direction", "ltr");
  await expect(ambiguous).toHaveCSS("direction", "rtl");
  await expect(firstPersianCell).toHaveCSS("direction", "rtl");
  await expect(firstEnglishCell).toHaveCSS("direction", "ltr");

  const order = await persian.evaluate((paragraph) => {
    const first = paragraph.firstChild!;
    const last = paragraph.lastChild!;
    const firstRange = document.createRange();
    firstRange.setStart(first, 0);
    firstRange.setEnd(first, 4);
    const lastRange = document.createRange();
    lastRange.setStart(last, last.textContent!.length - 1);
    lastRange.setEnd(last, last.textContent!.length);
    const code = paragraph.querySelector("code")!.getBoundingClientRect();
    return {
      firstOnRight: firstRange.getBoundingClientRect().left > code.right,
      periodOnLeft: lastRange.getBoundingClientRect().right < code.left,
    };
  });
  expect(order).toEqual({ firstOnRight: true, periodOnLeft: true });

  const codeBlock = page.locator(".code-block").first();
  await expect(codeBlock.locator(".hljs-keyword").first()).toHaveText("fn");
  await expect(codeBlock.locator(".hljs-comment")).toContainText("خوش‌آمدگویی");

  await page.getByRole("radio", { name: "RTL" }).check();
  await expect(ambiguous).toHaveCSS("direction", "rtl");
  await expect(codeBlock).toHaveCSS("direction", "ltr");
  await page.getByRole("radio", { name: "LTR" }).check();
  await expect(persian).toHaveCSS("direction", "ltr");
  await expect(ambiguous).toHaveCSS("direction", "ltr");
  await page.getByRole("radio", { name: "خودکار" }).check();
  await expect(persian).toHaveCSS("direction", "rtl");
  await expect(ambiguous).toHaveCSS("direction", "rtl");
});

test("word counts determine direction and wrapping preserves it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  await page.evaluate(() => document.fonts.ready);
  const paragraph = page.getByText("Tauri در ابتدای", { exact: false });

  for (const width of [1080, 490]) {
    await page.setViewportSize({ width, height: 780 });
    await expect(paragraph).toHaveCSS("direction", "rtl");
    const placement = await paragraph.evaluate((element) => {
      const text = element.firstChild!;
      const last = text.textContent!.length - 1;
      const range = document.createRange();
      const bounds = (start: number, end: number) => {
        range.setStart(text, start);
        range.setEnd(text, end);
        return range.getBoundingClientRect();
      };
      return {
        startsAtRight: Math.abs(bounds(0, 5).right - element.getBoundingClientRect().right) < 3,
        periodFollowsLastWord: bounds(last, last + 1).right <= bounds(last - 4, last).left + 1,
        wraps: bounds(0, 5).top < bounds(last, last + 1).top,
      };
    });
    expect(placement).toEqual({ startsAtRight: true, periodFollowsLastWord: true, wraps: width === 490 });
  }

  await expect(page.getByText("Rust عالی", { exact: true })).toHaveCSS("direction", "ltr");
  await expect(page.getByText("عالی Rust", { exact: true })).toHaveCSS("direction", "rtl");
  await page.getByRole("button", { name: "چسباندن متن" }).click();
  await page.getByRole("textbox").fill([
    "Documentation لطفاً بخوانید",
    "سلام appears first",
    "123 ۴۵ https://example.com/docs/reference `this code is English` سلام دنیا",
    "Two words [سلام دنیا عزیز](https://example.com)",
  ].join("\n\n"));
  await page.getByRole("button", { name: "نمایش متن" }).click();
  await expect(page.getByText("Documentation لطفاً بخوانید")).toHaveCSS("direction", "rtl");
  await expect(page.getByText("سلام appears first")).toHaveCSS("direction", "ltr");
  await expect(page.locator("#preview p").filter({ hasText: "۴۵" })).toHaveCSS("direction", "rtl");
  await expect(page.getByText("Two words", { exact: false })).toHaveCSS("direction", "rtl");
});

test("reading settings change appearance and persist across reloads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  const settings = page.getByText("تنظیمات خواندن", { exact: true });
  const theme = page.getByLabel("تم", { exact: true });
  const alignment = page.getByLabel("تراز متن");
  const fontSize = page.getByRole("slider", { name: "اندازهٔ فونت" });
  const preview = page.locator("#preview");
  const paragraph = page.getByText("از «تنظیمات خواندن» تراز دوطرفه", { exact: false });
  const english = page.getByText("This longer paragraph", { exact: false });
  const code = page.locator(".code-block pre").first();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await settings.click();
  await theme.selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await theme.selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  for (const value of ["right", "left", "center", "justify"]) {
    await alignment.selectOption(value);
    await expect(paragraph).toHaveCSS("text-align", value);
  }
  await expect(paragraph).toHaveCSS("text-align-last", "start");
  await expect(english).toHaveCSS("text-align", "justify");
  await expect(english).toHaveCSS("direction", "ltr");
  await expect(code).toHaveCSS("text-align", "left");
  await fontSize.press("End");
  await expect(preview).toHaveCSS("font-size", "28px");
  await expect(fontSize).toHaveAttribute("aria-valuetext", "۲۸ پیکسل");
  await fontSize.press("Escape");
  await expect(settings).toBeFocused();
  await expect(theme).toBeHidden();

  await page.reload();
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  await settings.click();
  await expect(theme).toHaveValue("dark");
  await expect(alignment).toHaveValue("justify");
  await expect(fontSize).toHaveValue("28");
  await expect(preview).toHaveCSS("font-size", "28px");
  await expect(paragraph).toHaveCSS("text-align", "justify");
});

test("code scrolls at a narrow width and copies the original snippet", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 490, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();

  const block = page.locator(".code-block").first();
  expect(await block.locator("pre").evaluate((pre) => pre.scrollWidth > pre.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(490);
  const code = await block.locator("code").textContent();
  await block.getByRole("button", { name: "کپی کد" }).click();
  await expect(page.getByRole("status")).toHaveText("کد کپی شد.");
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard.replace(/\r\n/g, "\n")).toBe(code);
});

test("text blocks open full screen and Escape returns to the same place", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 600 });
  await page.goto("/");
  const raw = "  نمونهٔ فارسی\n\t English text  \n";
  await page.locator("#web-file-picker").setInputFiles({
    name: "text-block.md", mimeType: "text/markdown",
    buffer: Buffer.from(["# Example", "A paragraph.\n\n".repeat(25), "```text\n" + raw + "```", "```\nUnlabelled\n```", "```js\nconsole.log(1)\n```"].join("\n\n")),
  });
  const buttons = page.getByRole("button", { name: "نمایش تمام‌صفحه" });
  await expect(buttons).toHaveCount(2);
  const open = buttons.first();
  await open.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  await open.click();

  const dialog = page.getByRole("dialog", { name: "متن تمام‌صفحه" });
  await expect(dialog).toBeVisible();
  expect(await dialog.locator("code").textContent()).toBe(raw);
  await expect(dialog.locator("pre")).toHaveCSS("direction", "ltr");
  expect(await dialog.boundingBox()).toMatchObject({ x: 0, y: 0, width: 720, height: 600 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);

  await buttons.last().click();
  await expect(dialog.locator("code")).toHaveText("Unlabelled");
  await dialog.getByRole("button", { name: "بستن" }).click();
  await expect(dialog).toBeHidden();
});

test("a local file opens, and pasted markdown replaces it", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(appName);
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "باز کردن فایل" }).click();
  await (await fileChooser).setFiles({
    name: "یادداشت.MD",
    mimeType: "text/markdown",
    buffer: Buffer.from("# یادداشت محلی\n\nاین فایل **باز شد**."),
  });
  await expect(page.getByRole("heading", { name: "یادداشت محلی" })).toBeVisible();
  await expect(page.locator("#document-name")).toHaveText("یادداشت.MD");
  await expect(page).toHaveTitle(`${appName} - یادداشت.MD`);

  await page.getByRole("button", { name: "چسباندن متن" }).click();
  await page.getByRole("textbox").fill("# Pasted heading\n\nسلام <b>HTML</b>");
  await page.getByRole("button", { name: "نمایش متن" }).click();
  await expect(page.getByRole("heading", { name: "Pasted heading" })).toHaveCSS("direction", "ltr");
  await expect(page.getByText("سلام <b>HTML</b>", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "یادداشت محلی" })).toHaveCount(0);
  await expect(page).toHaveTitle(appName);
});

test("dropping a Markdown file updates the title while invalid files leave it open", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  const markdown = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["# Dropped document"], "گزارش سال.markdown", { type: "text/markdown" }));
    return transfer;
  });
  await page.locator("body").dispatchEvent("drop", { dataTransfer: markdown });
  await expect(page).toHaveTitle(`${appName} - گزارش سال.markdown`);
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["# Different document"], "notes.txt", { type: "text/plain" }));
    return transfer;
  });
  await page.locator("body").dispatchEvent("drop", { dataTransfer: data });
  await expect(page.getByRole("status")).toContainText("پسوند");
  await expect(page.getByRole("heading", { name: "Dropped document" })).toBeVisible();
  await expect(page).toHaveTitle(`${appName} - گزارش سال.markdown`);
});
