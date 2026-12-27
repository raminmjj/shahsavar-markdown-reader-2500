import { text } from "./interface-language";

type TextSegment = { node: Text; start: number };

function findMatches(preview: HTMLElement, query: string): Range[] {
  const words = query.trim().split(/\s+/u);
  if (!words[0]) return [];
  const pattern = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "giu");
  const matches: Range[] = [];
  let content = "";
  let segments: TextSegment[] = [];

  function collectMatches() {
    let first = 0;
    let last = 0;
    for (const match of content.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      while (segments[first + 1]?.start <= start) first++;
      last = Math.max(last, first);
      while (segments[last + 1]?.start < end) last++;
      const range = new Range();
      range.setStart(segments[first].node, start - segments[first].start);
      range.setEnd(segments[last].node, end - segments[last].start);
      matches.push(range);
    }
    content = "";
    segments = [];
  }

  function visit(node: Node) {
    if (node instanceof Text && node.length) {
      segments.push({ node, start: content.length });
      content += node.data;
    }
    if (!(node instanceof Element)) return;
    if (node.matches("[hidden], [aria-hidden=true], button, dialog, .code-bar, .diagram-tools, .diagram-measure, .diagram-warning, svg, math")) return;
    const { display, visibility } = getComputedStyle(node);
    if (display === "none" || visibility !== "visible") return;
    const boundary = node.matches("br") || !["inline", "contents"].includes(display);
    if (boundary) collectMatches();
    node.childNodes.forEach(visit);
    if (boundary) collectMatches();
  }

  visit(preview);
  return matches;
}

export function setupDocumentFind(preview: HTMLElement) {
  const trigger = document.querySelector<HTMLButtonElement>("#open-find")!;
  const panel = document.querySelector<HTMLElement>("#document-find")!;
  const query = panel.querySelector<HTMLInputElement>("#find-query")!;
  const previous = panel.querySelector<HTMLButtonElement>("#find-previous")!;
  const next = panel.querySelector<HTMLButtonElement>("#find-next")!;
  const closeButton = panel.querySelector<HTMLButtonElement>("#find-close")!;
  const status = panel.querySelector<HTMLOutputElement>("#find-status")!;
  const appBar = trigger.closest("header")!;
  const highlights = CSS.highlights;
  let matches: Range[] = [];
  let active = 0;
  let selected: Range | undefined;

  function clearSelection() {
    const selection = window.getSelection();
    if (selected && selection?.rangeCount && selection.getRangeAt(0) === selected) selection.removeAllRanges();
    selected = undefined;
  }

  function updateStatus() {
    previous.disabled = next.disabled = matches.length === 0;
    const numbers = new Intl.NumberFormat(document.documentElement.lang);
    status.value = !query.value.trim() ? "" : matches.length
      ? text(`${numbers.format(active + 1)} از ${numbers.format(matches.length)}`, `${numbers.format(active + 1)} of ${numbers.format(matches.length)}`)
      : text("نتیجه‌ای پیدا نشد", "No matches");
  }

  function showMatch(scroll: boolean) {
    const range = matches[active];
    clearSelection();
    highlights?.delete("document-find-current");
    if (range) {
      if (highlights) {
        const current = new Highlight(range);
        current.priority = 1;
        highlights.set("document-find-current", current);
      } else {
        const selection = window.getSelection();
        if (selection?.isCollapsed) {
          selection.addRange(range);
          selected = range;
        }
      }
      if (scroll) {
        const rect = range.getBoundingClientRect();
        const top = appBar.getBoundingClientRect().bottom + 8;
        const bottom = (window.visualViewport?.height ?? window.innerHeight) - 8;
        if (rect.top < top || rect.bottom > bottom) window.scrollBy(0, rect.top - top);
        for (const container of [range.startContainer.parentElement?.closest("pre"), range.startContainer.parentElement?.closest(".table-scroll")]) {
          if (!container || container.scrollWidth <= container.clientWidth) continue;
          const bounds = container.getBoundingClientRect();
          const match = range.getBoundingClientRect();
          if (match.left < bounds.left) container.scrollBy(match.left - bounds.left, 0);
          else if (match.right > bounds.right) container.scrollBy(match.right - bounds.right, 0);
        }
      }
    }
    updateStatus();
  }

  function refresh(fromInput: boolean) {
    matches = findMatches(preview, query.value);
    active = fromInput ? 0 : Math.max(0, Math.min(active, matches.length - 1));
    if (highlights) {
      const all = new Highlight();
      for (const match of matches) all.add(match);
      highlights.set("document-find", all);
    }
    showMatch(fromInput);
  }

  const observer = new MutationObserver(() => refresh(false));

  function open() {
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    observer.observe(preview, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class", "data-show-math"] });
    query.focus({ preventScroll: true });
    query.select();
    refresh(false);
  }

  function close(restoreFocus: boolean) {
    if (panel.hidden) return;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    observer.disconnect();
    highlights?.delete("document-find");
    highlights?.delete("document-find-current");
    clearSelection();
    matches = [];
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function step(direction: number) {
    if (!matches.length) return;
    active = (active + direction + matches.length) % matches.length;
    showMatch(true);
  }

  trigger.addEventListener("click", () => panel.hidden ? open() : close(true));
  closeButton.addEventListener("click", () => close(true));
  previous.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  query.addEventListener("input", () => refresh(true));
  query.addEventListener("paste", event => event.stopPropagation());
  document.addEventListener("interface-language-changed", updateStatus);
  document.addEventListener("keydown", event => {
    if (event.isComposing || document.querySelector("dialog[open]")) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      open();
    } else if (!panel.hidden && event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.target === query && event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    }
  });

  return {
    reset() {
      close(false);
      query.value = "";
    },
  };
}
