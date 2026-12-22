import "@fontsource-variable/vazirmatn";
import "./style.css";
import {
  AlignRight, Apple, ArrowUpLeft, ArrowUpRight, ChevronLeft, Code2, Download,
  FileText, Github, Languages, Monitor, Moon, PanelsTopLeft, SlidersHorizontal,
  Sun, Terminal, TextCursorInput, X, createIcons,
} from "lucide";
import { renderMarkdown } from "../src/markdown";
import { detectReadingDirections } from "../src/reading-direction";

createIcons({ icons: {
  AlignRight, Apple, ArrowUpLeft, ArrowUpRight, ChevronLeft, Code2, Download,
  FileText, Github, Languages, Monitor, Moon, PanelsTopLeft, SlidersHorizontal,
  Sun, Terminal, TextCursorInput, X,
} });

const sample = [
  "## شروع کار با Rust",
  "Rust برای ساخت برنامه‌های سریع و امن طراحی شده است. برای اجرای پروژه، دستور `cargo run` را در ترمینال وارد کنید.",
  "Let’s print a greeting in Persian.",
  "```rust\nfn main() {\n    println!(\"سلام دنیا!\");\n}\n```",
].join("\n\n");

function render(article: HTMLElement, source: string) {
  const { html } = renderMarkdown(source);
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const image of template.content.querySelectorAll("img")) image.replaceWith(image.alt);
  for (const link of template.content.querySelectorAll("a")) link.replaceWith(...link.childNodes);
  article.replaceChildren(template.content);
  const directions = detectReadingDirections(article);
  for (const [element, direction] of directions) element.dir = direction;
  return directions;
}

const example = document.querySelector<HTMLElement>("#example")!;
const directions = render(example, sample);

const directionButtons = document.querySelectorAll<HTMLButtonElement>("[data-dir]");
for (const button of directionButtons) {
  button.addEventListener("click", () => {
    for (const other of directionButtons) other.setAttribute("aria-pressed", String(button === other));
    for (const [element, detected] of directions) {
      element.dir = button.dataset.dir === "auto" ? detected : button.dataset.dir!;
    }
  });
}

const theme = document.querySelector<HTMLButtonElement>("#theme")!;
theme.addEventListener("click", () => {
  const dark = document.querySelector(".window")!.classList.toggle("dark");
  theme.setAttribute("aria-pressed", String(dark));
});

document.addEventListener("click", async (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>(".copy-code[data-code-index]");
  const code = button?.closest(".code-block")?.querySelector("pre code");
  if (!button || !code) return;
  try {
    await navigator.clipboard.writeText(code.textContent ?? "");
    button.textContent = "کپی شد";
  } catch {
    button.textContent = "کپی انجام نشد";
  }
  window.setTimeout(() => { button.textContent = "کپی کد"; }, 1800);
});

const dialog = document.querySelector("dialog")!;
const input = dialog.querySelector("textarea")!;
const result = dialog.querySelector<HTMLElement>("#result")!;
let pendingRender: number | undefined;
const diagramSample = [
  "```mermaid",
  "flowchart RL",
  "    A([سبد خرید]) --> B{پرداخت}",
  "    B -->|موفق| C[ثبت سفارش]",
  "    B -->|ناموفق| D[تلاش دوباره]",
  "```",
].join("\n");
const latexSample = ["$$", document.querySelector("#latex-source")!.textContent, "$$"].join("\n");
const previews = {
  markdown: { source: sample, title: "متن خودتان را امتحان کنید", direction: "auto" },
  mermaid: { source: diagramSample, title: "نمودار Mermaid را ویرایش کنید", direction: "ltr" },
  latex: { source: latexSample, title: "فرمول LaTeX را ویرایش کنید", direction: "ltr" },
};
const renderStatus = document.querySelector<HTMLElement>("#render-status")!;
let currentSample = sample;
let session: AbortController | undefined;

function cancelPreview() {
  window.clearTimeout(pendingRender);
  session?.abort();
  renderStatus.textContent = "";
}

async function renderExtras(signal: AbortSignal, diagrams: boolean, formulas: boolean) {
  renderStatus.textContent = "در حال آماده‌سازی پیش‌نمایش…";
  try {
    const [diagramModule, mathModule] = await Promise.all([
      diagrams ? import("../src/diagrams") : undefined,
      formulas ? import("../src/math") : undefined,
    ]);
    if (signal.aborted) return;
    mathModule?.renderFormulas(result);
    await diagramModule?.showDiagrams(result, signal);
    if (!signal.aborted) {
      renderStatus.textContent = result.querySelector("[data-math]:not([data-math-rendered])")
        ? "بعضی فرمول‌ها نمایش داده نشدند. دستور LaTeX و جداکننده‌ها را بررسی کنید."
        : "";
    }
  } catch {
    if (!signal.aborted) renderStatus.textContent = "بارگذاری پیش‌نمایش ممکن نشد. دوباره امتحان کنید.";
  }
}

function refreshPreview() {
  cancelPreview();
  if (input.value.trim()) render(result, input.value);
  else result.textContent = "متن را در کادر مارک‌داون بنویسید یا بچسبانید.";
  const diagrams = Boolean(result.querySelector("[data-mermaid]"));
  const formulas = Boolean(result.querySelector("[data-math]"));
  if (diagrams || formulas) {
    session = new AbortController();
    void renderExtras(session.signal, diagrams, formulas);
  }
}

function restoreSample() {
  input.value = currentSample;
  refreshPreview();
  input.select();
}

function openPreview(kind: keyof typeof previews) {
  const { source, title, direction } = previews[kind];
  currentSample = source;
  input.dir = direction;
  document.querySelector("#try-title")!.textContent = title;
  dialog.showModal();
  restoreSample();
}
document.querySelector(".try")!.addEventListener("click", () => openPreview("markdown"));
document.querySelector("#try-mermaid")!.addEventListener("click", () => openPreview("mermaid"));
document.querySelector("#try-latex")!.addEventListener("click", () => openPreview("latex"));
document.querySelector("#reset")!.addEventListener("click", restoreSample);
document.querySelector(".close")!.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  cancelPreview();
  result.replaceChildren();
  input.value = "";
});
input.addEventListener("input", () => {
  window.clearTimeout(pendingRender);
  pendingRender = window.setTimeout(refreshPreview, /mermaid/i.test(input.value) ? 350 : 140);
});

const release = import.meta.env.VITE_RELEASE_TAG || "v0.9.0";
const version = release.replace(/^v/, "");
for (const label of document.querySelectorAll(".version-number")) label.textContent = version;

const [major, minor] = version.split(".").map(Number);
if (major > 0 || minor >= 10) {
  const android = document.querySelector("#android-download")!;
  const releases = "https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases";
  document.querySelector('.availability a[href="#android-download"]')!.textContent = "اندروید";
  android.querySelector("h2 span")!.textContent = "نسخهٔ اندروید";
  android.querySelector("h2 bdi")!.textContent = version;
  android.querySelector<HTMLElement>("#android-signing-note")!.hidden = false;
  android.querySelector<HTMLAnchorElement>(".text-link")!.href = `${releases}/tag/${release}`;
  for (const [abi, label] of [["arm64", "۶۴ بیتی"], ["armv7", "۳۲ بیتی"]]) {
    const link = android.querySelector<HTMLAnchorElement>(`[data-android-abi="${abi}"]`)!;
    link.href = `${releases}/download/${release}/Shahsavar-2500-android-${abi}.apk`;
    link.closest(".download-package")!.querySelector(".chip-description")!.textContent = label;
  }
}

const platformButtons = document.querySelectorAll<HTMLButtonElement>("[data-os]");
const packageOptions = document.querySelector<HTMLElement>(".package-options")!;
const packages = [...packageOptions.querySelectorAll<HTMLElement>("[data-cpu]")];
const format = document.querySelector<HTMLSelectElement>("#format")!;
const formatLabel = document.querySelector<HTMLElement>("#format-label")!;
const choosePlatform = document.querySelector<HTMLElement>("#choose-platform")!;
const macInstructions = document.querySelectorAll<HTMLElement>("#mac-guide, #mac-note");

type Platform = "windows" | "macos" | "linux";
type Cpu = "x86_64" | "arm64";
type ClientHints = {
  mobile: boolean;
  platform: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string; bitness?: string }>;
};
const hints = (navigator as Navigator & { userAgentData?: ClientHints }).userAgentData;
const ua = navigator.userAgent;

function detectPlatform(): Platform | undefined {
  if (hints?.mobile || /Android|iPhone|iPad|iPod/i.test(ua)) return;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return; // iPad desktop browsing
  const platformHint = hints?.platform?.toLowerCase();
  if (platformHint === "windows" || platformHint === "macos" || platformHint === "linux") return platformHint;
  if (/Windows NT/i.test(ua)) return "windows";
  if (/Macintosh/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  const legacyPlatform = navigator.platform;
  if (/^Win/i.test(legacyPlatform)) return "windows";
  if (/^Mac/i.test(legacyPlatform) && navigator.maxTouchPoints <= 1) return "macos";
  if (/^Linux/i.test(legacyPlatform)) return "linux";
}

const detectedPlatform = detectPlatform();
let platform = detectedPlatform;
let detectedCpu: Cpu | undefined = /\b(?:aarch64|arm64)\b/i.test(ua) ? "arm64" : undefined;
if (!detectedCpu && (detectedPlatform === "windows" || detectedPlatform === "linux")
    && /\b(?:x86_64|amd64|x64)\b/i.test(ua)) {
  detectedCpu = "x86_64";
}
const chipLabels = {
  macos: { arm64: ["Apple Silicon", "مک‌های سری M"], x86_64: ["Intel", "مک‌های دارای پردازندهٔ Intel"] },
  windows: { arm64: ["ARM64", "ویندوز روی پردازنده‌های ARM"], x86_64: ["Intel / AMD", "پردازنده‌های ۶۴ بیتی Intel و AMD"] },
  linux: { arm64: ["ARM64", "دستگاه‌های مبتنی بر ARM"], x86_64: ["Intel / AMD", "پردازنده‌های x86-64"] },
};

function assetName(os: Platform, cpu: Cpu, extension: string) {
  const base = `Shahsavar-2500-${os}-${cpu}`;
  if (os === "windows") return `${base}-setup.exe`;
  if (extension === "pkg.tar.zst") {
    const architecture = cpu === "arm64" ? "aarch64" : "x86_64";
    return `shahsavar-markdown-reader-2500-${version}-1-${architecture}.pkg.tar.zst`;
  }
  return `${base}.${extension}`;
}

function updateDownload() {
  for (const button of platformButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.os === platform));
  }
  formatLabel.hidden = platform !== "linux";
  for (const note of macInstructions) note.hidden = platform !== "macos";
  packageOptions.hidden = platform === undefined;
  choosePlatform.hidden = platform !== undefined;
  if (!platform) return;
  const extension = platform === "windows" ? "exe" : platform === "macos" ? "dmg" : format.value;
  const firstCpu = platform === "macos" ? "arm64" : "x86_64";
  const first = packages.find(card => card.dataset.cpu === firstCpu)!;
  if (packageOptions.firstElementChild !== first) packageOptions.prepend(first);
  for (const card of packages) {
    const cpu = card.dataset.cpu as Cpu;
    const [label, description] = chipLabels[platform][cpu];
    const suggested = platform === detectedPlatform && detectedCpu === cpu;
    card.querySelector("h3")!.textContent = label;
    card.querySelector(".chip-description")!.textContent = description;
    card.querySelector<HTMLElement>(".suggested")!.hidden = !suggested;
    card.classList.toggle("is-suggested", suggested);
    const download = card.querySelector("a")!;
    download.href = `https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases/download/${release}/${assetName(platform, cpu, extension)}`;
    download.setAttribute("aria-label", `دانلود برای ${label} (.${extension})`);
    download.querySelector("bdi")!.textContent = `.${extension}`;
    download.classList.toggle("primary", suggested);
    download.classList.toggle("secondary", !suggested);
  }
}

for (const button of platformButtons) {
  button.addEventListener("click", () => {
    platform = button.dataset.os as Platform;
    updateDownload();
  });
}
format.addEventListener("change", updateDownload);
updateDownload();

if (detectedPlatform && hints?.getHighEntropyValues) {
  hints.getHighEntropyValues(["architecture", "bitness"]).then(({ architecture, bitness }) => {
    if (bitness !== "64") return;
    if (architecture === "arm") detectedCpu = "arm64";
    // macOS may report an Intel browser running under translation on Apple Silicon.
    if (architecture === "x86" && detectedPlatform !== "macos" && !detectedCpu) detectedCpu = "x86_64";
    updateDownload();
  }).catch(() => { /* Keep both packages available without a recommendation. */ });
}
