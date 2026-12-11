type ReadingPosition = { y: number; heading?: string; offset?: number };
type RecentFile = { path: string; name: string; position: ReadingPosition };

const storageKey = "shahsavar.recent-files";
const recentLimit = 12;

function readRecentFiles(): RecentFile[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((file): file is RecentFile => file
      && typeof file.path === "string" && file.path.length > 0
      && typeof file.name === "string"
      && Number.isFinite(file.position?.y) && file.position.y >= 0
      && (file.position.heading === undefined || typeof file.position.heading === "string")
      && (file.position.offset === undefined || Number.isFinite(file.position.offset))).slice(0, recentLimit);
  } catch {
    return [];
  }
}

export function setupReadingNavigation(
  preview: HTMLElement,
  desktop: boolean,
  openFile: (path: string) => Promise<void>,
) {
  const bar = document.querySelector<HTMLElement>(".app-bar")!;
  const toggle = document.querySelector<HTMLButtonElement>("#toggle-contents")!;
  const contents = document.querySelector<HTMLElement>("#document-contents")!;
  const list = document.querySelector<HTMLOListElement>("#contents-list")!;
  const recent = document.querySelector<HTMLDialogElement>("#recent-dialog")!;
  const recentButton = document.querySelector<HTMLButtonElement>("#open-recent")!;
  const recentList = document.querySelector<HTMLOListElement>("#recent-files")!;
  const empty = document.querySelector<HTMLElement>("#recent-empty")!;
  const clear = document.querySelector<HTMLButtonElement>("#clear-recent")!;
  const narrow = matchMedia("(max-width: 760px)");
  let contentsOpen = !narrow.matches;
  let files = desktop ? readRecentFiles() : [];
  let currentFile: RecentFile | undefined;
  let headings: HTMLElement[] = [];
  let entries: HTMLButtonElement[] = [];
  let active: HTMLButtonElement | undefined;
  let frame = 0;
  let saveTimer: number | undefined;

  function writeHistory() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(files));
    } catch {
      // Reading and navigation can continue without persistent storage.
    }
  }

  function readingLine() {
    return bar.getBoundingClientRect().bottom + 20;
  }

  function currentHeadingIndex() {
    const line = readingLine() + 2;
    let low = 0;
    let high = headings.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (headings[middle].getBoundingClientRect().top <= line) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }

  function updateActive(index = currentHeadingIndex()) {
    const next = entries[Math.max(index, 0)];
    if (active === next) return;
    active?.removeAttribute("aria-current");
    next?.setAttribute("aria-current", "location");
    active = next;
  }

  function savePosition() {
    window.clearTimeout(saveTimer);
    if (!currentFile) return;
    const heading = headings[currentHeadingIndex()];
    const y = Math.max(0, window.scrollY);
    currentFile.position = heading && y > 0
      ? { y, heading: heading.id, offset: readingLine() - heading.getBoundingClientRect().top }
      : { y };
    writeHistory();
  }

  function applyContentsVisibility() {
    contents.hidden = !headings.length || !contentsOpen;
    toggle.hidden = !headings.length;
    toggle.setAttribute("aria-expanded", String(!contents.hidden));
    updateActive();
  }

  function buildContents() {
    headings = Array.from(preview.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4,h5,h6)[id]"))
      .filter(heading => heading.textContent?.trim());
    const baseLevel = headings.reduce((level, heading) => Math.min(level, Number(heading.tagName[1])), 6);
    entries = [];
    list.replaceChildren();
    for (const [index, heading] of headings.entries()) {
      const item = document.createElement("li");
      item.dataset.depth = String(Math.min(3, Number(heading.tagName[1]) - baseLevel));
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = heading.textContent;
      button.dir = "auto";
      button.addEventListener("click", () => {
        if (narrow.matches) {
          contentsOpen = false;
          applyContentsVisibility();
        }
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        window.scrollTo(0, window.scrollY + heading.getBoundingClientRect().top - readingLine());
        updateActive(index);
      });
      item.append(button);
      list.append(item);
      entries.push(button);
    }
    applyContentsVisibility();
  }

  function showDocument(path?: string, name?: string) {
    currentFile = undefined;
    if (desktop && path && name) {
      currentFile = files.find(file => file.path === path) ?? { path, name, position: { y: 0 } };
      currentFile.name = name;
      files = [currentFile, ...files.filter(file => file.path !== path)].slice(0, recentLimit);
      writeHistory();
    }
    buildContents();
    const position = currentFile?.position ?? { y: 0 };
    const heading = headings.find(item => item.id === position.heading);
    const y = heading && position.offset !== undefined
      ? window.scrollY + heading.getBoundingClientRect().top - readingLine() + position.offset
      : position.y;
    window.scrollTo(0, y);
    updateActive();
  }

  function renderRecentFiles() {
    recentList.replaceChildren();
    empty.hidden = files.length > 0;
    clear.hidden = !files.length;
    for (const file of files) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      const name = document.createElement("bdi");
      name.textContent = file.name;
      const path = document.createElement("small");
      path.dir = "auto";
      path.textContent = file.path;
      button.append(name, path);
      button.addEventListener("click", () => {
        recent.close();
        void openFile(file.path);
      });
      item.append(button);
      recentList.append(item);
    }
  }

  recentButton.hidden = !desktop;
  recentButton.addEventListener("click", () => {
    renderRecentFiles();
    recent.showModal();
  });
  clear.addEventListener("click", () => {
    files = [];
    currentFile = undefined;
    window.clearTimeout(saveTimer);
    writeHistory();
    renderRecentFiles();
    recent.querySelector<HTMLButtonElement>('form button:not([hidden])')?.focus();
  });
  toggle.addEventListener("click", () => {
    contentsOpen = !contentsOpen;
    applyContentsVisibility();
  });
  narrow.addEventListener("change", () => {
    contentsOpen = !narrow.matches;
    applyContentsVisibility();
  });
  const barSize = new ResizeObserver(() => {
    document.documentElement.style.setProperty("--app-bar-height", `${bar.offsetHeight}px`);
    updateActive();
  });
  barSize.observe(bar);
  window.addEventListener("scroll", () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateActive(); });
    if (!currentFile) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(savePosition, 250);
  }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) savePosition(); });
  window.addEventListener("pagehide", savePosition);
  return { showDocument, savePosition };
}
