import mermaid from "mermaid";
import { invoke, isTauri } from "@tauri-apps/api/core";
import persianFont from "@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2?inline";
import "./diagrams.css";

let sequence = 0;

// Keep generated markup out of the reader DOM. SVG images cannot run scripts
// or load the page's fonts, so include the Persian glyphs in the image.
function prepareImage(svg: string, dark: boolean) {
  const xml = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = xml.documentElement;
  if (!(root instanceof SVGSVGElement)) throw new Error("Invalid SVG");
  const { width, height } = root.viewBox.baseVal;
  if (!(width > 0 && height > 0)) throw new Error("Missing diagram size");
  root.setAttribute("width", String(Math.ceil(width)));
  root.setAttribute("height", String(Math.ceil(height)));
  root.removeAttribute("style");
  const style = xml.createElementNS(root.namespaceURI, "style");
  style.textContent = `@font-face{font-family:"Vazirmatn Variable";src:url(${persianFont})}
    svg{background:${dark ? "#1f252e" : "#fff"}}
    text,tspan{font-family:"Vazirmatn Variable",sans-serif!important}
    text{unicode-bidi:plaintext}
    tspan.text-inner-tspan{unicode-bidi:normal}`;
  root.append(style);
  return new XMLSerializer().serializeToString(root);
}

async function exportImage(image: HTMLImageElement, svg: string, format: "svg" | "png") {
  let blob = new Blob([svg], { type: "image/svg+xml" });
  if (format === "png") {
    const canvas = document.createElement("canvas");
    const scale = Math.min(2, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(data => data ? resolve(data) : reject(new Error("PNG export failed"))));
  }
  if (isTauri()) {
    const data = Array.from(new Uint8Array(await blob.arrayBuffer()));
    await invoke("save_diagram", { format, data });
  } else {
    const link = document.createElement("a");
    link.download = `diagram.${format}`;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

function installViewer(block: HTMLElement, image: HTMLImageElement, svg: string, signal: AbortSignal) {
  const code = block.querySelector("pre")!;
  const bar = block.querySelector<HTMLElement>(".code-bar")!;
  const viewer = document.createElement("div");
  viewer.className = "diagram-viewer";
  viewer.dir = "rtl";
  const tools = document.createElement("div");
  tools.className = "diagram-tools";
  const viewport = document.createElement("div");
  viewport.className = "diagram-viewport";
  viewport.tabIndex = 0;
  viewport.dir = "ltr";
  viewport.append(image);
  viewer.append(tools, viewport);
  const dialog = document.createElement("dialog");
  dialog.className = "diagram-dialog";
  dialog.setAttribute("aria-label", "نمای بزرگ نمودار");

  function button(label: string, action: () => void, title = label) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    control.title = title;
    control.setAttribute("aria-label", title);
    control.addEventListener("click", action);
    tools.append(control);
    return control;
  }

  let zoom = 100;
  function resize(value: number) {
    zoom = Math.max(25, Math.min(600, value));
    image.style.width = `${zoom}%`;
    reset.textContent = `${zoom}%`;
  }
  button("+", () => resize(zoom + 25), "بزرگ‌نمایی");
  const reset = button("100%", () => resize(100), "اندازهٔ اولیه");
  button("−", () => resize(zoom - 25), "کوچک‌نمایی");
  viewport.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    resize(zoom + (event.deltaY < 0 ? 25 : -25));
  }, { passive: false });

  const expand = button("تمام‌صفحه", () => {
    if (dialog.open) return dialog.close();
    dialog.append(viewer);
    dialog.showModal();
    expand.textContent = "بازگشت";
    expand.setAttribute("aria-label", "بازگشت");
    expand.focus();
  });
  dialog.onclose = () => {
    if (signal.aborted) return;
    block.append(viewer);
    expand.textContent = "تمام‌صفحه";
    expand.setAttribute("aria-label", "تمام‌صفحه");
    expand.focus();
  };
  for (const format of ["svg", "png"] as const) {
    const save = button(format.toUpperCase(), async () => {
      save.disabled = true;
      try {
        await exportImage(image, svg, format);
      } catch {
        save.textContent = "خطای ذخیره";
        setTimeout(() => { save.textContent = format.toUpperCase(); }, 2500);
      } finally {
        save.disabled = false;
      }
    }, `ذخیرهٔ ${format.toUpperCase()}`);
  }
  const toggle = document.createElement("button");
  toggle.className = "copy-code";
  toggle.type = "button";
  toggle.textContent = "نمایش کد";
  toggle.onclick = () => {
    viewer.hidden = !viewer.hidden;
    code.hidden = !viewer.hidden;
    toggle.textContent = viewer.hidden ? "نمایش نمودار" : "نمایش کد";
  };
  bar.insertBefore(toggle, bar.lastElementChild);
  code.hidden = true;
  block.append(viewer, dialog);
  signal.addEventListener("abort", () => {
    if (dialog.open) dialog.close();
    dialog.remove();
    viewer.remove();
    toggle.remove();
    code.hidden = false;
  }, { once: true });
}

export async function showDiagrams(preview: HTMLElement, signal: AbortSignal) {
  const dark = document.documentElement.dataset.theme === "dark";
  mermaid.initialize({
    startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true,
    htmlLabels: false, theme: dark ? "dark" : "default",
    c4: { c4ShapeInRow: 2 },
    fontFamily: '"Vazirmatn Variable", sans-serif',
  });
  await document.fonts.ready;
  for (const block of preview.querySelectorAll<HTMLElement>("[data-mermaid]:not([hidden] *)")) {
    if (signal.aborted) return;
    const source = block.querySelector("pre code")!.textContent ?? "";
    const scratch = document.createElement("div");
    scratch.className = "diagram-measure";
    scratch.dir = "ltr";
    document.body.append(scratch);
    try {
      const { svg } = await mermaid.render(`diagram-${++sequence}`, source, scratch);
      if (signal.aborted) return;
      const data = prepareImage(svg, dark);
      const image = new Image();
      image.alt = block.previousElementSibling?.textContent?.slice(0, 100) || "نمودار Mermaid";
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data);
      await image.decode();
      if (!signal.aborted) installViewer(block, image, data, signal);
    } catch {
      if (signal.aborted) return;
      const warning = document.createElement("div");
      warning.className = "diagram-warning";
      warning.dir = "rtl";
      warning.textContent = "نمایش این نمودار ممکن نشد. ساختار کد Mermaid را بررسی کنید.";
      block.querySelector(".code-bar")!.after(warning);
      signal.addEventListener("abort", () => warning.remove(), { once: true });
    } finally {
      scratch.remove();
    }
    await new Promise(requestAnimationFrame);
  }
}
