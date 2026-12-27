import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("the More menu switches and remembers the language without replacing the document", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  const document = page.locator("#preview");
  const source = await document.innerText();
  await page.getByLabel("گزینه‌های بیشتر", { exact: true }).click();
  await page.getByLabel("زبان رابط").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("button", { name: "Open file" })).toBeVisible();
  await expect(document.getByRole("button", { name: "Copy code" }).first()).toBeVisible();
  expect(await document.innerText()).toBe(source.replaceAll("کپی کد", "Copy code"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Open file" })).toBeVisible();
  await page.getByLabel("More options", { exact: true }).click();
  await page.getByLabel("Interface language").selectOption("fa");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("گزینه‌های بیشتر", { exact: true })).toBeFocused();
});

test("pasted content saves as raw Markdown and PDF uses the document-only print layout", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { document.documentElement.dataset.printRequested = "true"; };
  });
  await page.goto("/");
  const more = page.getByLabel("گزینه‌های بیشتر", { exact: true });
  const pdf = page.locator("#export-pdf");
  const menuSave = page.locator("#save-pasted-menu");
  await more.click();
  await expect(pdf).toBeDisabled();
  await expect(menuSave).toBeHidden();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "چسباندن متن" }).click();
  const raw = "# یادداشت\n\n**متن اصلی**\n\n```js\nconsole.log('hello')\n```\n" + "\nمتن سند\n".repeat(80);
  await page.getByRole("textbox").fill(raw);
  await page.getByRole("button", { name: "نمایش متن" }).click();
  const save = page.getByRole("button", { name: "ذخیرهٔ Markdown" });
  const pending = page.waitForEvent("download");
  await save.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("pasted-text.md");
  expect(await readFile(await download.path(), "utf8")).toBe(raw);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(save).not.toBeInViewport();
  await more.click();
  const menuDownload = page.waitForEvent("download");
  await menuSave.click();
  expect(await readFile(await (await menuDownload).path(), "utf8")).toBe(raw);
  await expect(menuSave).toBeHidden();
  await more.click();
  await pdf.click();
  await expect(page.locator("html")).toHaveAttribute("data-print-requested", "true");
  await expect(pdf).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "یادداشت" })).toBeVisible();
  await expect(page.locator(".app-bar")).toBeHidden();
  await expect(page.locator("#document-contents")).toBeHidden();
  await expect(page.locator("#preview .code-bar")).toBeHidden();
  await expect(page.locator("#preview .code-block pre")).toHaveCSS("white-space", "pre-wrap");
  await expect(page.locator("#preview .code-block pre")).toHaveCSS("overflow-x", "visible");
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "سند نمونه", exact: true }).click();
  await expect(save).toBeHidden();
  await more.click();
  await expect(menuSave).toBeHidden();
});

test("the desktop PDF action invokes native export and handles cancellation", async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    window.print = () => { throw new Error("Desktop export must not open the print dialog"); };
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (command: string, args?: { name: string }) => {
          if (command !== "export_pdf") return null;
          document.documentElement.dataset.exportName = args?.name;
          return ++attempts > 1;
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "خواندن سند نمونه" }).click();
  const more = page.locator("#more-actions > summary");
  await more.click();
  await page.locator("#export-pdf").click();
  await expect(page.locator("html")).toHaveAttribute("data-export-name", "mixed-persian-english.md");
  await expect(page.locator("#status")).toBeEmpty();
  await more.click();
  await page.locator("#export-pdf").click();
  await expect(page.locator("#status")).toHaveText("فایل PDF ذخیره شد.");
});

for (const platform of ["Macintosh", "Linux"]) {
  test(`${platform} repeats print table headings and restores reading after cancellation`, async ({ page }) => {
    await page.addInitScript(platform => {
      Object.defineProperty(navigator, "userAgent", { value: `Mozilla/5.0 (${platform}) AppleWebKit/605.1.15` });
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
          transformCallback: () => 1,
          invoke: async (command: string, args?: { captureWidth: number; capturePages: [number, number, number, number][] }) => {
            if (command !== "export_pdf") return null;
            const printDocument = document.querySelector<HTMLElement>(".pdf-document")!;
            const ending = printDocument.querySelector("h2:last-of-type")!;
            const toolbar = document.querySelector<HTMLElement>(".app-bar")!;
            const pages = args?.capturePages ?? [];
            const ends = pages.map(([top, height]) => top + height);
            const cuts = ends.slice(0, -1);
            const content = [...printDocument.querySelectorAll("tr, .pdf-diagram img")];
            const pageHeight = (297 - 28) * 96 / 25.4;
            const continuations = [...printDocument.querySelectorAll("table.pdf-table-continuation")];
            const headingsRepeated = platform === "Linux"
              ? continuations.length > 0 && continuations.every(table =>
                table.querySelector("thead")?.textContent?.includes("Value") &&
                getComputedStyle(table).breakBefore === "page") &&
                printDocument.querySelectorAll("tbody tr").length === 45
              : (
              args?.captureWidth === document.body.getBoundingClientRect().width &&
              pages.length > 1 &&
              pages.some(([, , , headerHeight]) => headerHeight > 0) &&
              pages.every(([top, height, , headerHeight], i) =>
                height + headerHeight <= pageHeight + 0.01 && (i === 0 || top === ends[i - 1])) &&
              ends.at(-1)! >= ending.getBoundingClientRect().bottom &&
              content.every(element => {
                const { top, bottom } = element.getBoundingClientRect();
                return cuts.every(cut => cut <= top || cut >= bottom);
              }));
            document.documentElement.dataset.captureVerified = String(
              headingsRepeated && content.some(element => element.matches("img")) &&
              getComputedStyle(toolbar).display === "none" &&
              getComputedStyle(printDocument).display === "block",
            );
            return false;
          },
        },
      });
    }, platform);
    await page.goto("/");
    await page.locator("#web-file-picker").setInputFiles({
      name: "long-document.md",
      mimeType: "text/markdown",
      buffer: Buffer.from([
        "# Document",
        "A paragraph near the start.\n\n".repeat(16),
        "```mermaid\ngraph TD\n  Reader --> PDF\n```",
        "| Key | Value |\n| --- | --- |\n" + "| key | A wrapped row with enough words to exercise the page boundaries. |\n".repeat(45),
        "## Final section",
        "This is the end of the document.",
      ].join("\n\n")),
    });
    await page.locator("#more-actions > summary").click();
    await page.locator("#export-pdf").click();
    await expect(page.locator("html")).toHaveAttribute("data-capture-verified", "true");
    await expect(page.locator(".pdf-document")).toHaveCount(0);
    await expect(page.locator("#preview")).toBeVisible();
    await expect(page.locator(".app-bar")).toBeVisible();
  });
}

test("PDF renders Mermaid with the reading preference off and includes the end of the document", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {
      const printDocument = document.querySelector(".pdf-document")!;
      const images = [...printDocument.querySelectorAll<HTMLImageElement>(".pdf-diagram img")];
      document.documentElement.dataset.printDiagrams = String(images.filter(image => image.naturalWidth > 0).length);
      document.documentElement.dataset.printLastHeading = printDocument.querySelector("h2:last-of-type")?.textContent ?? "";
    };
  });
  await page.goto("/");
  await page.locator("#web-file-picker").setInputFiles({
    name: "architecture.md",
    mimeType: "text/markdown",
    buffer: Buffer.from([
      "# Architecture",
      "```mermaid\ngraph TD\n  Reader --> PDF\n```",
      "```mermaid\nsequenceDiagram\n  Reader->>PDF: Export&lt;Document&gt;\n```",
      "## End of document",
    ].join("\n\n")),
  });
  await expect(page.locator("#preview pre")).toHaveCount(2);
  await page.locator("#more-actions > summary").click();
  await page.locator("#export-pdf").click();
  await expect(page.locator("html")).toHaveAttribute("data-print-diagrams", "2");
  await expect(page.locator("html")).toHaveAttribute("data-print-last-heading", "End of document");
  await expect(page.locator(".pdf-document")).toHaveCount(0);
  await expect(page.locator("#preview pre")).toHaveCount(2);
});
