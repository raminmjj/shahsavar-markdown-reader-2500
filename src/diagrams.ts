import mermaid from "mermaid";
import { invoke, isTauri } from "@tauri-apps/api/core";
import persianFont from "@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2?inline";
import "./diagrams.css";
import { setLocalizedAttribute, setText, text } from "./interface-language";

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
  viewer.dir = "auto";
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
  setLocalizedAttribute(dialog, "aria-label", "نمای بزرگ نمودار", "Expanded diagram");

  function button(label: string, action: () => void, fa: string, en: string) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    setLocalizedAttribute(control, "title", fa, en);
    setLocalizedAttribute(control, "aria-label", fa, en);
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
  button("+", () => resize(zoom + 25), "بزرگ‌نمایی", "Zoom in");
  const reset = button("100%", () => resize(100), "اندازهٔ اولیه", "Reset zoom");
  button("−", () => resize(zoom - 25), "کوچک‌نمایی", "Zoom out");
  viewport.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    resize(zoom + (event.deltaY < 0 ? 25 : -25));
  }, { passive: false });

  const expand = button("تمام‌صفحه", () => {
    if (dialog.open) return dialog.close();
    dialog.append(viewer);
    dialog.showModal();
    setExpandLabel(true);
    expand.focus();
  }, "تمام‌صفحه", "Full screen");
  function setExpandLabel(expanded: boolean) {
    const fa = expanded ? "بازگشت" : "تمام‌صفحه";
    const en = expanded ? "Back" : "Full screen";
    setText(expand, fa, en);
    setLocalizedAttribute(expand, "aria-label", fa, en);
    setLocalizedAttribute(expand, "title", fa, en);
  }
  setExpandLabel(false);
  dialog.onclose = () => {
    if (signal.aborted) return;
    block.append(viewer);
    setExpandLabel(false);
    expand.focus();
  };
  const formats = document.documentElement.classList.contains("android") ? [] : ["svg", "png"] as const;
  for (const format of formats) {
    const save = button(format.toUpperCase(), async () => {
      save.disabled = true;
      try {
        await exportImage(image, svg, format);
      } catch {
        setText(save, "خطای ذخیره", "Save failed");
        setTimeout(() => { setText(save, format.toUpperCase(), format.toUpperCase()); }, 2500);
      } finally {
        save.disabled = false;
      }
    }, `ذخیرهٔ ${format.toUpperCase()}`, `Save ${format.toUpperCase()}`);
  }
  const toggle = document.createElement("button");
  toggle.className = "copy-code";
  toggle.type = "button";
  setText(toggle, "نمایش کد", "Show code");
  toggle.onclick = () => {
    viewer.hidden = !viewer.hidden;
    code.hidden = !viewer.hidden;
    if (viewer.hidden) setText(toggle, "نمایش نمودار", "Show diagram");
    else setText(toggle, "نمایش کد", "Show code");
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

async function prepareRenderer(dark: boolean) {
  mermaid.initialize({
    startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true,
    htmlLabels: false, theme: dark ? "dark" : "default",
    c4: { c4ShapeInRow: 2 },
    fontFamily: '"Vazirmatn Variable", sans-serif',
  });
  await document.fonts.ready;
}

async function renderDiagram(block: HTMLElement, dark: boolean) {
  const source = block.querySelector("pre code")!.textContent ?? "";
  // Mermaid's sequence parser interprets semicolons in HTML entities as
  // statement separators. Its numeric entities can represent generic types.
  const definition = /^\s*sequenceDiagram\b/.test(source)
    ? source.replace(/&lt;/g, "#60;").replace(/&gt;/g, "#62;")
    : source;
  const scratch = document.createElement("div");
  scratch.className = "diagram-measure";
  scratch.dir = "ltr";
  document.body.append(scratch);
  try {
    const { svg } = await mermaid.render(`diagram-${++sequence}`, definition, scratch);
    const data = prepareImage(svg, dark);
    const image = new Image();
    image.alt = block.previousElementSibling?.textContent?.slice(0, 100) || text("نمودار Mermaid", "Mermaid diagram");
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data);
    await image.decode();
    return { image, data };
  } finally {
    scratch.remove();
  }
}

export async function showDiagrams(preview: HTMLElement, signal: AbortSignal) {
  const dark = document.documentElement.dataset.theme === "dark";
  await prepareRenderer(dark);
  for (const block of preview.querySelectorAll<HTMLElement>("[data-mermaid]:not([hidden] *)")) {
    if (signal.aborted) return;
    try {
      const { image, data } = await renderDiagram(block, dark);
      if (!signal.aborted) installViewer(block, image, data, signal);
    } catch {
      if (signal.aborted) return;
      const warning = document.createElement("div");
      warning.className = "diagram-warning";
      warning.dir = "auto";
      setText(warning, "نمایش این نمودار ممکن نشد. ساختار کد Mermaid را بررسی کنید.", "Could not render this diagram. Check its Mermaid syntax.");
      block.querySelector(".code-bar")!.after(warning);
      signal.addEventListener("abort", () => warning.remove(), { once: true });
    }
    await new Promise(requestAnimationFrame);
  }
}

export async function preparePrintDiagrams(blocks: NodeListOf<HTMLElement>) {
  await prepareRenderer(false);
  for (const block of blocks) {
    try {
      const { image } = await renderDiagram(block, false);
      block.classList.add("pdf-diagram");
      block.replaceChildren(image);
    } catch {
      // Keep the source in the PDF when a definition cannot be rendered.
    }
  }
}
