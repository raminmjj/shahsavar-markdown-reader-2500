import "@fontsource-variable/vazirmatn";
import "highlight.js/styles/github-dark.css";
import "./style.css";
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
const markdownInput = byId<HTMLTextAreaElement>("markdown-input");
const fileInput = byId<HTMLInputElement>("web-file-picker");
const dropOverlay = byId("drop-overlay");
const desktop = isTauri();
const navigation = setupReadingNavigation(preview, desktop, openPath);
const applicationTitle = document.title;
type MarkdownFile = [filename: string, source: string];
let direction: Direction = "auto";
let automaticDirections: ReadonlyMap<HTMLElement, Direction> = new Map();
let codeBlocks: string[] = [];
let documentRequest = 0;
let statusTimer: number | undefined;
let browserDragDepth = 0;

const settings = setupReadingSettings(preview, refreshDiagrams);
let diagramSession: AbortController | undefined;
let diagramRender = Promise.resolve();

function afterPaint() {
  return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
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
      if (!signal.aborted) notify("بارگذاری نمایشگر نمودار ممکن نشد. کد اصلی نمایش داده می‌شود.", true);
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
  navigation.savePosition();
  documentRequest += 1;
  const result = renderMarkdown(source, { markdownPreview: true });
  codeBlocks = result.codeBlocks;
  preview.innerHTML = result.html;
  automaticDirections = detectReadingDirections(preview);
  applyDirection();
  documentName.textContent = filename ?? "متن چسبانده‌شده";
  const title = filename ? `${applicationTitle} - ${filename}` : applicationTitle;
  document.title = title;
  if (desktop) {
    void getCurrentWindow().setTitle(title).catch((error) => console.error("Could not set window title", error));
  }
  welcome.hidden = true;
  paper.hidden = false;
  navigation.showDocument(path, filename);
  refreshDiagrams();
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
      notify("یک فایل با پسوند ‎.md یا ‎.markdown انتخاب کنید.", true);
      return;
    }
    notify(error === "invalid_utf8"
      ? "متن فایل با UTF-8 ذخیره نشده است."
      : "خواندن فایل ممکن نشد.", true);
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
    notify("پنجرهٔ انتخاب فایل باز نشد.", true);
  } finally {
    openButton.disabled = false;
  }
}

async function copyCode(button: HTMLButtonElement) {
  const code = codeBlocks[Number(button.dataset.codeIndex)];
  if (code === undefined) return;
  try {
    if (desktop) await writeText(code);
    else await navigator.clipboard.writeText(code);
    notify("کد کپی شد.");
  } catch {
    notify("کپی کد ممکن نشد.", true);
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
      codeOffset: codeBlocks.length, headingPrefix, markdownPreview: true,
    });
    codeBlocks = codeBlocks.concat(rendered.codeBlocks);
    content = document.createElement("section");
    content.className = "markdown-in-code";
    content.dataset.headingPrefix = headingPrefix;
    content.innerHTML = rendered.html;
    block.append(content);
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
      notify("پیوند داخلی معتبر نیست.", true);
    }
    return;
  }

  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(href)) {
    notify("این پیوند نسبی است. برای باز کردن فایل از دکمهٔ «باز کردن فایل» استفاده کنید.", true);
    return;
  }

  try {
    if (desktop) await openUrl(href);
    else window.open(href, "_blank", "noopener,noreferrer");
  } catch {
    notify("باز کردن پیوند ممکن نشد.", true);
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
  if (manual) updateStatus.textContent = "در حال بررسی نسخهٔ جدید…";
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
      if (manual) updateStatus.textContent = "نسخهٔ جدیدتری منتشر نشده است.";
      return;
    }
    const version = latest.join(".");
    updateStatus.textContent = `نسخهٔ ${version} منتشر شده است.`;
    const tag = encodeURIComponent(release.tag_name);
    updateDownload.href = `https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases/tag/${tag}#assets`;
    updateDownload.hidden = false;
    openUpdate.hidden = false;
    openUpdate.title = `نسخهٔ ${version} موجود است`;
  } catch {
    if (manual) updateStatus.textContent = "بررسی نسخه ممکن نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.";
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
    installedVersion = stableVersion(app);
    updateButton.disabled = !installedVersion || checkingForUpdate;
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
  if (!desktop) {
    buildStatus.textContent = "اطلاعات ساخت در برنامهٔ دسکتاپ در دسترس است.";
    return;
  }
  buildStatus.textContent = "";
  try {
    await loadBuildInfo();
  } catch {
    buildStatus.textContent = "خواندن اطلاعات ساخت ممکن نشد.";
  }
}
byId("open-about").addEventListener("click", openAbout);
openUpdate.addEventListener("click", openAbout);
for (const link of [byId<HTMLAnchorElement>("about-website"), updateDownload]) {
  link.addEventListener("click", (event) => {
    if (!desktop) return;
    event.preventDefault();
    if (link.href) void followLink(link.href);
  });
}
byId("open-sample").addEventListener("click", showSample);
byId("document-sample").addEventListener("click", showSample);
byId("paste-text").addEventListener("click", () => {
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

preview.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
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
  if (pasteDialog.open) return;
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
  }).catch(() => notify("کشیدن فایل به پنجره فعال نشد.", true));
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
