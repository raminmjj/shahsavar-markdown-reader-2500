import { expect, test } from "@playwright/test";

test("desktop reading width defaults to normal and restores the selected width", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.addInitScript(() => {
    if (!localStorage.getItem("markdown-reader.preferences")) {
      localStorage.setItem("markdown-reader.preferences", JSON.stringify({ fontSize: 19 }));
    }
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (command: string) => command === "system_interface_language" ? "en" : null,
      },
    });
  });
  await page.goto("/");

  const preview = page.locator("#preview");
  const width = page.getByRole("combobox", { name: "Text width" });
  const openSettings = () => page.locator("#reading-settings > summary").click();
  await page.locator("#open-sample").click();
  await openSettings();
  await expect(width).toHaveValue("normal");
  await expect(preview).toHaveCSS("max-width", "928px");
  await expect(preview).toHaveCSS("font-size", "19px");
  const normal = (await preview.boundingBox())!.width;

  await width.selectOption("wide");
  const wide = (await preview.boundingBox())!.width;
  expect(wide).toBeGreaterThan(normal);
  await width.selectOption("full");
  expect((await preview.boundingBox())!.width).toBeGreaterThan(wide);

  await page.reload();
  await page.locator("#open-sample").click();
  await openSettings();
  await expect(width).toHaveValue("full");
  await expect(preview).toHaveCSS("max-width", "none");
  await width.selectOption("normal");
  expect((await preview.boundingBox())!.width).toBe(normal);
});
