type Theme = "system" | "light" | "dark";
type Alignment = "start" | "right" | "left" | "center" | "justify";

type Settings = {
  theme: Theme;
  alignment: Alignment;
  fontSize: number;
};

const themes = ["system", "light", "dark"];
const alignments = ["start", "right", "left", "center", "justify"];
const defaults: Settings = { theme: "system", alignment: "start", fontSize: 17 };
const storageKey = "markdown-reader.preferences";
const numberFormat = new Intl.NumberFormat("fa");

function loadSettings(min: number, max: number): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<Settings> | null;
    if (!saved) return { ...defaults };
    const { theme, fontSize, alignment } = saved;
    return {
      theme: theme && themes.includes(theme) ? theme : defaults.theme,
      alignment: alignment && alignments.includes(alignment) ? alignment : defaults.alignment,
      fontSize: typeof fontSize === "number" && Number.isInteger(fontSize)
        && fontSize >= min && fontSize <= max ? fontSize : defaults.fontSize,
    };
  } catch {
    return { ...defaults };
  }
}

export function setupReadingSettings(preview: HTMLElement) {
  const panel = document.querySelector<HTMLDetailsElement>("#reading-settings")!;
  const summary = panel.querySelector("summary")!;
  const theme = panel.querySelector<HTMLSelectElement>("#reading-theme")!;
  const alignment = panel.querySelector<HTMLSelectElement>("#reading-alignment")!;
  const fontSize = panel.querySelector<HTMLInputElement>("#reading-font-size")!;
  const fontValue = panel.querySelector<HTMLOutputElement>("#reading-font-value")!;
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  const settings = loadSettings(Number(fontSize.min), Number(fontSize.max));

  function applyTheme() {
    document.documentElement.dataset.theme = settings.theme === "system"
      ? (systemDark.matches ? "dark" : "light")
      : settings.theme;
  }

  function applyReaderSettings() {
    preview.dataset.alignment = settings.alignment;
    preview.style.setProperty("--reading-font-size", `${settings.fontSize}px`);
    const size = `${numberFormat.format(settings.fontSize)} پیکسل`;
    fontValue.value = size;
    fontSize.setAttribute("aria-valuetext", size);
  }

  function saveSettings() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch {
      // Reading controls still work for this session when storage is unavailable.
    }
  }

  theme.value = settings.theme;
  alignment.value = settings.alignment;
  fontSize.value = String(settings.fontSize);
  applyTheme();
  applyReaderSettings();

  systemDark.addEventListener("change", applyTheme);
  theme.addEventListener("change", () => {
    settings.theme = theme.value as Theme;
    applyTheme();
    saveSettings();
  });
  alignment.addEventListener("change", () => {
    settings.alignment = alignment.value as Alignment;
    applyReaderSettings();
    saveSettings();
  });
  fontSize.addEventListener("input", () => {
    settings.fontSize = fontSize.valueAsNumber;
    applyReaderSettings();
  });
  fontSize.addEventListener("change", saveSettings);

  document.addEventListener("pointerdown", (event) => {
    if (panel.open && event.target instanceof Node && !panel.contains(event.target)) panel.open = false;
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel.open) {
      event.preventDefault();
      panel.open = false;
      summary.focus();
    }
  });
}
