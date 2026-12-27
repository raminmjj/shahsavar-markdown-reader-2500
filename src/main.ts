import "@fontsource-variable/vazirmatn";
import "highlight.js/styles/github-dark.css";
import "./style.css";
import "./pdf-print-font.css";
import pdfLayout from "./pdf-layout.css?raw";
import { pdfPageSlices, splitLinuxPrintTables } from "./pdf-pagination";
import { findAndroidUpdate, keepAndroidToolbarBelowStatusBar } from "./android-toolbar";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import example from "../examples/mixed-persian-english.md?raw";
import { headingSlug, renderMarkdown } from "./markdown";
import { detectReadingDirections, type Direction } from "./reading-direction";
import { setupReadingSettings } from "./reading-settings";
import { setupReadingNavigation } from "./reading-navigation";
import { setupDocumentFind } from "./document-find";
import { initializeInterfaceLanguage, localize, setInterfaceLanguage, setLocalizedAttribute, setText, text } from "./interface-language";

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const preview = byId("preview");
const status = byId("status");
const welcome = byId("welcome");
const paper = byId("document");
const documentName = byId("document-name");
const openButton = byId<HTMLButtonElement>("open-file");
const pasteDialog = byId<HTMLDialogElement>("paste-dialog");
const textBlockDialog = byId<HTMLDialogElement>("text-block-dialog");
const fullscreenText = textBlockDialog.querySelector("code")!;
const markdownInput = byId<HTMLTextAreaElement>("markdown-input");
const fileInput = byId<HTMLInputElement>("web-file-picker");
const dropOverlay = byId("drop-overlay");
const savePasted = byId<HTMLButtonElement>("save-pasted");
const savePastedMenu = byId<HTMLButtonElement>("save-pasted-menu");
const exportPdf = byId<HTMLButtonElement>("export-pdf");
const native = isTauri();
const android = native && /\bAndroid\b/i.test(navigator.userAgent);
const desktop = native && !android;
if (android) {
  // Document providers may not advertise a MIME type for Markdown.
  // openBrowserFile validates the extension before reading the selected file.
  fileInput.removeAttribute("accept");
  exportPdf.hidden = true;
  document.querySelector('meta[name="viewport"]')?.setAttribute("content", "width=device-width, initial-scale=1.0, viewport-fit=cover");
  document.documentElement.classList.add("android");
  document.querySelector<HTMLElement>(".android-toolbar-title")!.hidden = false;
  for (const icon of document.querySelectorAll(".android-action-icon")) icon.removeAttribute("hidden");
  document.querySelector(".settings-panel")!.prepend(document.querySelector(".direction-control")!);
  byId("android-update").after(byId("paste-text"));
}
const macPdf = desktop && /\bMacintosh\b/i.test(navigator.userAgent);
const linuxPdf = desktop && /\bLinux\b/i.test(navigator.userAgent);
const pdfStyles = document.createElement("style");
pdfStyles.media = "print";
pdfStyles.textContent = pdfLayout;
document.head.append(pdfStyles);
await initializeInterfaceLanguage(desktop);
const navigation = setupReadingNavigation(preview, desktop, openPath);
const documentFind = setupDocumentFind(preview);
const applicationTitle = document.title;
type MarkdownFile = [filename: string, source: string];
let direction: Direction = "auto";
let automaticDirections: ReadonlyMap<HTMLElement, Direction> = new Map();
let codeBlocks: string[] = [];
let documentRequest = 0;
let statusTimer: number | undefined;
let browserDragDepth = 0;
let pastedSource: string | undefined;
let pdfExportInProgress = false;

const settings = setupReadingSettings(preview, refreshDiagrams, refreshMath, desktop);
let diagramSession: AbortController | undefined;
let diagramRender = Promise.resolve();

function afterPaint() {
  return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function refreshMath() {
  preview.toggleAttribute("data-show-math", settings.latex);
  if (!settings.latex || !preview.querySelector("[data-math]:not([data-math-rendered], [hidden] *)")) return;
  void afterPaint().then(async () => {
    if (!settings.latex || !preview.querySelector("[data-math]:not([data-math-rendered], [hidden] *)")) return;
    const { renderFormulas } = await import("./math");
    if (settings.latex) renderFormulas(preview);
  }).catch(() => notify(text("بارگذاری نمایشگر فرمول ممکن نشد.", "Could not load the formula renderer."), true));
}

function refreshDiagrams() {
  diagramSession?.abort();
  diagramSession = undefined;
  diagramRender = Promise.resolve();
  if (!settings.mermaid || !preview.querySelector("[data-mermaid]:not([hidden] *)")) return;
  diagramSession = new AbortController();
  const { signal } = diagramSession;
  // Let the document paint before fetching the optional renderer.
  diagramRender = afterPaint().then(async () => {
    if (signal.aborted) return;
    try {
      const { showDiagrams } = await import("./diagrams");
      if (!signal.aborted) await showDiagrams(preview, signal);
    } catch {
      if (!signal.aborted) notify(text("بارگذاری نمایشگر نمودار ممکن نشد. کد اصلی نمایش داده می‌شود.", "Could not load the diagram renderer. Showing the source code instead."), true);
    }
  });
}

function notify(message: string, error = false) {
  window.clearTimeout(statusTimer);
  status.dataset.error = String(error);
  status.textContent = message;
  statusTimer = window.setTimeout(() => { status.textContent = ""; }, 4500);
}

function applyDirection() {
  for (const [element, automaticDirection] of automaticDirections) {
    element.dir = direction === "auto" ? automaticDirection : direction;
  }
  preview.dir = direction;
  for (const content of preview.querySelectorAll<HTMLElement>(".markdown-in-code")) content.dir = direction;
  for (const table of preview.querySelectorAll("table")) {
    const firstHeading = table.querySelector("th");
    table.dir = direction === "auto"
      ? (firstHeading?.matches(":dir(ltr)") ? "ltr" : "rtl")
      : direction;
  }
}

function showDocument(source: string, filename?: string, path?: string) {
  if (textBlockDialog.open) textBlockDialog.close();
  navigation.savePosition();
  documentRequest += 1;
  const result = renderMarkdown(source, { interactiveCodeBlocks: true });
  codeBlocks = result.codeBlocks;
  preview.innerHTML = result.html;
  localize(preview);
  automaticDirections = detectReadingDirections(preview);
  applyDirection();
  pastedSource = filename === undefined ? source : undefined;
  savePasted.hidden = savePastedMenu.hidden = android || pastedSource === undefined;
  exportPdf.disabled = pdfExportInProgress;
  if (filename === undefined) setText(documentName, "متن چسبانده‌شده", "Pasted text");
  else {
    delete documentName.dataset.en;
    documentName.textContent = filename;
  }
  if (android) {
    const mobileName = byId("android-file-name");
    if (filename === undefined) setText(mobileName, "متن چسبانده‌شده", "Pasted text");
    else {
      delete mobileName.dataset.en;
      mobileName.textContent = filename;
    }
  }
  const title = filename ? `${applicationTitle} - ${filename}` : applicationTitle;
  document.title = title;
  if (desktop) {
    void getCurrentWindow().setTitle(title).catch((error) => console.error("Could not set window title", error));
  }
  welcome.hidden = true;
  paper.hidden = false;
  documentFind.reset();
  navigation.showDocument(path, filename);
  refreshDiagrams();
  refreshMath();
}

function showSample() {
  showDocument(example, "mixed-persian-english.md");
}

async function loadFile(read: () => Promise<MarkdownFile>, path?: string) {
  const request = ++documentRequest;
  try {
    const [filename, source] = await read();
    if (request === documentRequest) showDocument(source, filename, path);
  } catch (error) {
    if (request !== documentRequest) return;
    if (error === "unsupported_file") {
      notify(text("یک فایل با پسوند ‎.md یا ‎.markdown انتخاب کنید.", "Choose a .md or .markdown file."), true);
      return;
    }
    notify(error === "invalid_utf8"
      ? text("متن فایل با UTF-8 ذخیره نشده است.", "The file is not encoded as UTF-8.")
      : text("خواندن فایل ممکن نشد.", "Could not read the file."), true);
  }
}

function openPath(path: string) {
  return loadFile(() => invoke<MarkdownFile>("read_markdown", { path }), path);
}

function openBrowserFile(file: File) {
  return loadFile(async () => {
    if (!/\.(?:md|markdown)$/i.test(file.name)) throw "unsupported_file";
    return [file.name, await file.text()];
  });
}

async function openFilePicker() {
  if (!desktop) {
    fileInput.click();
    return;
  }

  openButton.disabled = true;
  const request = ++documentRequest;
  try {
    const path = await open({
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "markdown"] }],
    });
    if (path && request === documentRequest) await openPath(path);
  } catch {
    notify(text("پنجرهٔ انتخاب فایل باز نشد.", "Could not open the file picker."), true);
  } finally {
    openButton.disabled = false;
  }
}

async function copyCode(button: HTMLButtonElement) {
  const code = codeBlocks[Number(button.dataset.codeIndex)];
  if (code === undefined) return;
  try {
    if (native) await writeText(code);
    else await navigator.clipboard.writeText(code);
    notify(text("کد کپی شد.", "Code copied."));
  } catch {
    notify(text("کپی کد ممکن نشد.", "Could not copy the code."), true);
  }
}

function switchCodeView(button: HTMLButtonElement) {
  const bar = button.closest(".code-bar")!;
  const block = bar.parentElement!;
  const index = Number(bar.querySelector<HTMLButtonElement>("[data-code-index]")!.dataset.codeIndex);
  const showPreview = button.dataset.codeView === "preview";
  if (button.getAttribute("aria-pressed") === "true") return;
  let content = block.querySelector<HTMLElement>(":scope > .markdown-in-code");
  if (!content && showPreview) {
    const headingPrefix = `heading-block-${index}:`;
    const rendered = renderMarkdown(codeBlocks[index], {
      codeOffset: codeBlocks.length, headingPrefix, interactiveCodeBlocks: true,
    });
    codeBlocks = codeBlocks.concat(rendered.codeBlocks);
    content = document.createElement("section");
    content.className = "markdown-in-code";
    content.dataset.headingPrefix = headingPrefix;
    content.innerHTML = rendered.html;
    block.append(content);
    localize(content);
    automaticDirections = detectReadingDirections(preview);
    applyDirection();
  }
  if (!content) return;
  content.dir = direction;
  content.hidden = !showPreview;
  block.querySelector<HTMLElement>(":scope > pre")!.hidden = showPreview;
  for (const control of bar.querySelectorAll("[data-code-view]")) {
    control.setAttribute("aria-pressed", String(control === button));
  }
  if (content.querySelector("[data-mermaid]")) refreshDiagrams();
  if (showPreview && content.querySelector("[data-math]")) refreshMath();
}

async function followLink(href: string, context?: HTMLElement) {
  if (href.startsWith("#")) {
    try {
      const fragment = headingSlug(decodeURIComponent(href.slice(1)));
      const localPrefix = context?.closest<HTMLElement>("[data-heading-prefix]")?.dataset.headingPrefix;
      const target = (localPrefix && document.getElementById(localPrefix + fragment))
        || document.getElementById(`heading-${fragment}`);
      target?.scrollIntoView();
    } catch {
      notify(text("پیوند داخلی معتبر نیست.", "Invalid link within the document."), true);
    }
    return;
  }

  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(href)) {
    notify(text("این پیوند نسبی است. برای باز کردن فایل از دکمهٔ «باز کردن فایل» استفاده کنید.", "This is a relative link. Use Open file to open the document."), true);
    return;
  }

  try {
    if (native) await openUrl(href);
    else window.open(href, "_blank", "noopener,noreferrer");
  } catch {
    notify(text("باز کردن پیوند ممکن نشد.", "Could not open the link."), true);
  }
}

openButton.addEventListener("click", () => void openFilePicker());
const aboutDialog = byId<HTMLDialogElement>("about-dialog");
const openUpdate = byId<HTMLButtonElement>("open-update");
const updateButton = byId<HTMLButtonElement>("check-update");
const updateStatus = byId("update-status");
const updateDownload = byId<HTMLAnchorElement>("update-download");
let installedVersion: number[] | undefined;
let checkingForUpdate = false;
let checkedForUpdate = false;
updateButton.hidden = !desktop;

function stableVersion(value: unknown): number[] | undefined {
  if (typeof value !== "string" || !/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return;
  const parts = value.replace(/^v/, "").split(".").map(Number);
  if (parts.every(Number.isSafeInteger)) return parts;
}

async function checkForUpdate(manual: boolean) {
  const current = installedVersion;
  if (!current || checkingForUpdate || (!manual && checkedForUpdate)) return;
  checkedForUpdate = true;
  checkingForUpdate = true;
  updateButton.disabled = true;
  if (manual) setText(updateStatus, "در حال بررسی نسخهٔ جدید…", "Checking for updates…");
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("https://api.github.com/repos/raminmjj/shahsavar-markdown-reader-2500/releases/latest", {
      credentials: "omit", cache: "no-cache", redirect: "error", signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) throw new Error("Release lookup failed");
    const release = await response.json();
    const latest = stableVersion(release?.tag_name);
    if (!latest || release.draft !== false || release.prerelease !== false) {
      throw new Error("No valid stable version");
    }
    const difference = latest.findIndex((part, index) => part !== current[index]);
    if (difference < 0 || latest[difference] < current[difference]) {
      openUpdate.hidden = true;
      updateDownload.hidden = true;
      updateDownload.removeAttribute("href");
      if (manual) setText(updateStatus, "نسخهٔ جدیدتری منتشر نشده است.", "You have the latest version.");
      return;
    }
    const version = latest.join(".");
    setText(updateStatus, `نسخهٔ ${version} منتشر شده است.`, `Version ${version} is available.`);
    const tag = encodeURIComponent(release.tag_name);
    updateDownload.href = `https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases/tag/${tag}#assets`;
    updateDownload.hidden = false;
    openUpdate.hidden = false;
    setLocalizedAttribute(openUpdate, "title", `نسخهٔ ${version} موجود است`, `Version ${version} is available`);
  } catch {
    if (manual) setText(updateStatus, "بررسی نسخه ممکن نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.", "Could not check for updates. Check your internet connection and try again.");
  } finally {
    window.clearTimeout(timeout);
    checkingForUpdate = false;
    updateButton.disabled = !installedVersion;
  }
}
updateButton.addEventListener("click", () => void checkForUpdate(true));

let buildInfo: Promise<void> | undefined;

function loadBuildInfo() {
  buildInfo ??= invoke<[string, string, string]>("build_info").then(([app, rust, tauri]) => {
    if (desktop) {
      installedVersion = stableVersion(app);
      updateButton.disabled = !installedVersion || checkingForUpdate;
    }
    byId("about-version").textContent = app;
    byId("about-rust").textContent = rust;
    byId("about-tauri").textContent = tauri;
  }).catch(error => {
    buildInfo = undefined;
    throw error;
  });
  return buildInfo;
}

async function openAbout() {
  aboutDialog.showModal();
  const buildStatus = byId("about-build-status");
  if (!native) {
    setText(buildStatus, "اطلاعات ساخت در برنامهٔ نصب‌شده در دسترس است.", "Build information is available in the installed app.");
    return;
  }
  setText(buildStatus, "", "");
  try {
    await loadBuildInfo();
  } catch {
    setText(buildStatus, "خواندن اطلاعات ساخت ممکن نشد.", "Could not read build information.");
  }
}
const more = byId<HTMLDetailsElement>("more-actions");
const moreButton = more.querySelector("summary")!;
const language = byId<HTMLSelectElement>("interface-language");
language.value = document.documentElement.lang;
language.addEventListener("change", () => {
  setInterfaceLanguage(language.value === "en" ? "en" : "fa");
  document.dispatchEvent(new Event("interface-language-changed"));
});

function closeMore() {
  more.open = false;
  moreButton.focus();
}

more.addEventListener("keydown", event => {
  if (event.key === "Escape" && more.open) {
    event.preventDefault();
    closeMore();
  }
});
document.addEventListener("pointerdown", event => {
  if (more.open && event.target instanceof Node && !more.contains(event.target)) more.open = false;
});
byId("open-about").addEventListener("click", () => {
  closeMore();
  void openAbout();
});
exportPdf.addEventListener("click", async () => {
  if (pdfExportInProgress) return;
  closeMore();
  pdfExportInProgress = true;
  exportPdf.disabled = true;
  const name = pastedSource === undefined ? documentName.textContent ?? "document" : "pasted-text.md";
  const printDocument = preview.cloneNode(true) as HTMLElement;
  const scroll = { x: window.scrollX, y: window.scrollY };
  printDocument.removeAttribute("id");
  printDocument.classList.add("pdf-document");
  try {
    if (printDocument.hasAttribute("data-show-math") && printDocument.querySelector("[data-math]:not([data-math-rendered], [hidden] *)")) {
      const { renderFormulas } = await import("./math");
      renderFormulas(printDocument);
    }
    const diagramBlocks = printDocument.querySelectorAll<HTMLElement>("[data-mermaid]:not([hidden] *)");
    for (const block of diagramBlocks) {
      block.querySelectorAll(".diagram-viewer, .diagram-dialog, .diagram-warning").forEach(element => element.remove());
      block.querySelector("pre")!.hidden = false;
    }
    await diagramRender;
    if (diagramBlocks.length) {
      const { preparePrintDiagrams } = await import("./diagrams");
      await preparePrintDiagrams(diagramBlocks);
    }
    preview.after(printDocument);
    await document.fonts.ready;
    await Promise.all([...printDocument.querySelectorAll("img")].filter(image => !image.complete && !image.closest("[hidden]"))
      .map(image => image.decode().catch(() => undefined)));
    if (!desktop) {
      window.print();
      return;
    }
    if (linuxPdf) {
      // Skia in WebKitGTK loses some Persian characters in the PDF text layer with Vazirmatn.
      document.documentElement.dataset.linuxPdf = "";
      await document.fonts.load('14px "Shahsavar PDF Arabic"', "آزمایش فارسی");
    }
    let captureWidth: number | undefined;
    let capturePages: ReturnType<typeof pdfPageSlices> | undefined;
    if (macPdf || linuxPdf) {
      document.documentElement.dataset.webkitPdf = "";
      pdfStyles.media = "all";
      window.scrollTo(0, 0);
      await afterPaint();
      await document.fonts.ready;
      // GTK can print a grid fragment taller than its screen measurement.
      // Leave space for that difference so the driver does not split it again.
      const pages = pdfPageSlices(printDocument, linuxPdf ? 18 : 0);
      if (macPdf) {
        captureWidth = document.body.getBoundingClientRect().width;
        capturePages = pages;
      } else {
        splitLinuxPrintTables(printDocument, pages);
      }
    }
    if (await invoke<boolean>("export_pdf", { name, captureWidth, capturePages })) {
      notify(text("فایل PDF ذخیره شد.", "PDF saved."));
    }
  } catch (error) {
    notify(error === "invalid_extension"
      ? text("پسوند .pdf را برای فایل انتخاب کنید.", "Choose a .pdf extension.")
      : text("ذخیرهٔ PDF ممکن نشد.", "Could not save the PDF."), true);
    console.error("PDF export failed", error);
  } finally {
    printDocument.remove();
    if (macPdf || linuxPdf) {
      pdfStyles.media = "print";
      delete document.documentElement.dataset.webkitPdf;
      window.scrollTo(scroll.x, scroll.y);
    }
    delete document.documentElement.dataset.linuxPdf;
    pdfExportInProgress = false;
    exportPdf.disabled = paper.hidden;
  }
});
async function savePastedMarkdown() {
  const source = pastedSource;
  if (source === undefined || savePasted.disabled) return;
  savePasted.disabled = savePastedMenu.disabled = true;
  try {
    if (desktop) {
      if (!await invoke<boolean>("save_pasted_markdown", { source })) return;
      notify(text("فایل Markdown ذخیره شد.", "Markdown file saved."));
    } else {
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([source], { type: "text/markdown;charset=utf-8" }));
      link.href = url;
      link.download = "pasted-text.md";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (error) {
    notify(error === "unsupported_file"
      ? text("پسوند .md یا .markdown را برای فایل انتخاب کنید.", "Choose a .md or .markdown extension.")
      : text("ذخیرهٔ فایل ممکن نشد.", "Could not save the file."), true);
  } finally {
    savePasted.disabled = savePastedMenu.disabled = false;
  }
}
savePasted.addEventListener("click", savePastedMarkdown);
savePastedMenu.addEventListener("click", () => {
  closeMore();
  void savePastedMarkdown();
});
openUpdate.addEventListener("click", openAbout);
for (const link of [byId<HTMLAnchorElement>("about-website"), updateDownload]) {
  link.addEventListener("click", (event) => {
    if (!native) return;
    event.preventDefault();
    if (link.href) void followLink(link.href);
  });
}
byId("open-sample").addEventListener("click", showSample);
byId("document-sample").addEventListener("click", showSample);
byId("paste-text").addEventListener("click", () => {
  if (android) closeMore();
  pasteDialog.returnValue = "";
  markdownInput.value = "";
  pasteDialog.showModal();
});

pasteDialog.addEventListener("close", () => {
  if (pasteDialog.returnValue === "show" && markdownInput.value.trim()) {
    showDocument(markdownInput.value);
  }
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void openBrowserFile(file);
  fileInput.value = "";
});

for (const option of document.querySelectorAll<HTMLInputElement>("input[name=direction]")) {
  option.addEventListener("change", () => {
    direction = option.value as Direction;
    applyDirection();
  });
}

textBlockDialog.addEventListener("close", () => {
  if (!textBlockDialog.open) fullscreenText.textContent = "";
});

preview.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const fullscreen = event.target.closest<HTMLButtonElement>("button[data-text-fullscreen]");
  if (fullscreen) {
    fullscreenText.textContent = codeBlocks[Number(fullscreen.dataset.textFullscreen)] ?? "";
    textBlockDialog.style.fontSize = getComputedStyle(preview).fontSize;
    textBlockDialog.showModal();
    fullscreenText.parentElement!.scrollTo(0, 0);
    return;
  }
  const view = event.target.closest<HTMLButtonElement>("button[data-code-view]");
  if (view) switchCodeView(view);
  const button = event.target.closest<HTMLButtonElement>("button[data-code-index]");
  if (button) void copyCode(button);

  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (link) {
    event.preventDefault();
    void followLink(link.getAttribute("href") ?? "", link);
  }
});

// Keep modified clicks inside the reader from navigating the desktop webview.
preview.addEventListener("auxclick", (event) => {
  if (event.target instanceof Element && event.target.closest("a[href]")) event.preventDefault();
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o" && !pasteDialog.open) {
    event.preventDefault();
    if (!openButton.disabled) void openFilePicker();
  }
});

document.addEventListener("paste", (event) => {
  if (pasteDialog.open || textBlockDialog.open) return;
  const source = event.clipboardData?.getData("text/plain");
  if (source?.trim()) {
    event.preventDefault();
    showDocument(source);
  }
});

async function openPendingFile() {
  const request = documentRequest;
  const path = await invoke<string | null>("launch_file");
  if (path && request === documentRequest) await openPath(path);
}

if (desktop) {
  // Subscribe before draining the initial file so a Finder event cannot be lost at startup.
  void listen("markdown-opened", openPendingFile)
    .then(openPendingFile)
    .catch((error) => console.error("Could not get the launch file", error))
    .then(async () => {
      await document.fonts.ready;
      await afterPaint();
      await diagramRender;
      await loadBuildInfo();
      await checkForUpdate(false);
    })
    .catch(() => { /* The About dialog can retry reading build information. */ });

  void getCurrentWebview().onDragDropEvent(({ payload }) => {
    dropOverlay.hidden = payload.type === "leave" || payload.type === "drop";
    if (payload.type === "drop" && payload.paths[0]) void openPath(payload.paths[0]);
  }).catch(() => notify(text("کشیدن فایل به پنجره فعال نشد.", "Drag and drop could not be enabled."), true));
} else {
  window.addEventListener("dragenter", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    browserDragDepth += 1;
    dropOverlay.hidden = false;
  });
  window.addEventListener("dragleave", () => {
    browserDragDepth = Math.max(0, browserDragDepth - 1);
    dropOverlay.hidden = browserDragDepth === 0;
  });
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    browserDragDepth = 0;
    dropOverlay.hidden = true;
    const file = event.dataTransfer?.files[0];
    if (file) void openBrowserFile(file);
  });
}

if (android) {
  keepAndroidToolbarBelowStatusBar();
  let queuedRequest: number | undefined;
  let draining = false;
  const receive = async () => {
    queuedRequest = documentRequest;
    if (draining) return;
    draining = true;
    try {
      while (queuedRequest !== undefined) {
        const request: number = queuedRequest;
        queuedRequest = undefined;
        try {
          const file = await invoke<string[]>("take_markdown");
          if (request !== documentRequest || !file.length) continue;
          if (file.length !== 2) {
            notify(text("یک فایل با پسوند ‎.md یا ‎.markdown انتخاب کنید.", "Choose a .md or .markdown file."), true);
            continue;
          }
          showDocument(file[1], file[0]);
          // Keep the queued notification after our own document change.
          if (queuedRequest === request) queuedRequest = documentRequest;
        } catch {
          if (request === documentRequest) {
            notify(text("خواندن فایل ممکن نشد.", "Could not read the file."), true);
          }
        }
      }
    } finally {
      draining = false;
    }
  };
  window.addEventListener("markdown-intent", receive);
  void receive().then(afterPaint).then(findAndroidUpdate).then(update => {
    if (!update) return;
    const download = byId<HTMLButtonElement>("android-update");
    setText(download, `دانلود به‌روزرسانی (${update.version})`, `Download update (${update.version})`);
    download.addEventListener("click", () => {
      closeMore();
      void followLink(update.url);
    });
    download.hidden = false;
    byId("android-update-dot").hidden = false;
    setLocalizedAttribute(moreButton, "aria-label", "گزینه‌های بیشتر، نسخهٔ جدید موجود است", "More options, update available");
  }).catch(() => { /* Update failures should not interrupt reading. */ });
}
