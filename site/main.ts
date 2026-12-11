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
const renderStatus = document.querySelector<HTMLElement>("#render-status")!;
let currentSample = sample;
let session: AbortController | undefined;

function cancelPreview() {
  window.clearTimeout(pendingRender);
  session?.abort();
  renderStatus.textContent = "";
}

async function renderDiagrams(signal: AbortSignal) {
  renderStatus.textContent = "در حال رسم نمودار…";
  try {
    const { showDiagrams } = await import("../src/diagrams");
    if (signal.aborted) return;
    await showDiagrams(result, signal);
    if (!signal.aborted) renderStatus.textContent = "";
  } catch {
    if (!signal.aborted) renderStatus.textContent = "بارگذاری نمودار ممکن نشد. دوباره امتحان کنید.";
  }
}

function refreshPreview() {
  cancelPreview();
  if (input.value.trim()) render(result, input.value);
  else result.textContent = "متن را در کادر مارک‌داون بنویسید یا بچسبانید.";
  if (result.querySelector("[data-mermaid]")) {
    session = new AbortController();
    void renderDiagrams(session.signal);
  }
}

function restoreSample() {
  input.value = currentSample;
  refreshPreview();
  input.select();
}

function openPreview(diagram: boolean) {
  currentSample = diagram ? diagramSample : sample;
  input.dir = diagram ? "ltr" : "auto";
  document.querySelector("#try-title")!.textContent = diagram ? "نمودار Mermaid را ویرایش کنید" : "متن خودتان را امتحان کنید";
  dialog.showModal();
  restoreSample();
}
document.querySelector(".try")!.addEventListener("click", () => openPreview(false));
document.querySelector("#try-mermaid")!.addEventListener("click", () => openPreview(true));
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

const release = import.meta.env.VITE_RELEASE_TAG || "v0.4.0";
const version = release.replace(/^v/, "");
for (const label of document.querySelectorAll(".version-number")) label.textContent = version;

const platformButtons = document.querySelectorAll<HTMLButtonElement>("[data-os]");
const cpu = document.querySelector<HTMLSelectElement>("#cpu")!;
const format = document.querySelector<HTMLSelectElement>("#format")!;
const download = document.querySelector<HTMLAnchorElement>("#installer")!;
const agent = navigator.userAgent;
let platform = /Macintosh/.test(agent) ? "macos" : /Linux/.test(agent) && !/Android/.test(agent) ? "linux" : "windows";
if (/aarch64|arm64/i.test(agent)) cpu.value = "arm64";

function updateDownload() {
  for (const button of platformButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.os === platform));
  }
  document.querySelector<HTMLElement>("#format-label")!.hidden = platform !== "linux";
  document.querySelector<HTMLElement>("#mac-note")!.hidden = platform !== "macos";
  const extension = platform === "windows" ? "exe" : platform === "macos" ? "dmg" : format.value;
  const base = `Shahsavar-2500-${platform}-${cpu.value}`;
  let filename = `${base}.${extension}`;
  if (platform === "windows") filename = `${base}-setup.exe`;
  if (extension === "pkg.tar.zst") {
    const architecture = cpu.value === "arm64" ? "aarch64" : "x86_64";
    filename = `shahsavar-markdown-reader-2500-${version}-1-${architecture}.pkg.tar.zst`;
  }
  download.href = `https://github.com/raminmjj/shahsavar-markdown-reader-2500/releases/download/${release}/${filename}`;
  download.querySelector("span")!.textContent = `دانلود بستهٔ نصب (${extension})`;
}

for (const button of platformButtons) {
  button.addEventListener("click", () => {
    platform = button.dataset.os!;
    updateDownload();
  });
}
cpu.addEventListener("change", updateDownload);
format.addEventListener("change", updateDownload);
updateDownload();
