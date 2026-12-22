import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

const releaseRepository = "raminmjj/shahsavar-markdown-reader-2500";
const releaseList = `https://api.github.com/repos/${releaseRepository}/releases?per_page=100`;
const versionNumber = "(0|[1-9]\\d*)";
const coreVersion = `${versionNumber}\\.${versionNumber}\\.${versionNumber}`;
const installedPattern = new RegExp(`^${coreVersion}-android\\.${versionNumber}$`);
const releasePattern = new RegExp(`^android-test-${coreVersion}\\.${versionNumber}$`);
const stableVersionPattern = new RegExp(`^${coreVersion}$`);
const stableTagPattern = new RegExp(`^v${coreVersion}$`);

function versionParts(pattern: RegExp, value: unknown) {
  const numbers = typeof value === "string" ? pattern.exec(value)?.slice(1).map(Number) : undefined;
  return numbers?.every(Number.isSafeInteger) ? numbers : undefined;
}

function isNewer(candidate: number[], version: number[]) {
  const index = candidate.findIndex((part, i) => part !== version[i]);
  return index !== -1 && candidate[index] > version[index];
}

type Release = { tag_name?: unknown; draft?: boolean; prerelease?: boolean; assets?: { name?: unknown; size?: number }[] };

export async function findAndroidUpdate() {
  const installed = await getVersion();
  const stable = versionParts(stableVersionPattern, installed);
  const current = stable ? [...stable, Infinity] : versionParts(installedPattern, installed);
  if (!current) return;
  const response = await fetch(releaseList, {
    credentials: "omit", cache: "no-cache", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) return;
  const releases: Release[] = await response.json();
  let latest = current;
  let tag: string | undefined;
  for (const release of releases) {
    const stableRelease = release.prerelease === false && versionParts(stableTagPattern, release.tag_name);
    const candidate = stableRelease ? [...stableRelease, Infinity] : stable ? undefined : versionParts(releasePattern, release.tag_name);
    if (release.draft !== false || !candidate || !isNewer(candidate, latest)) continue;
    if (!release.assets?.some(asset => typeof asset.name === "string" && asset.name.endsWith(".apk") && (asset.size ?? 0) > 0)) continue;
    latest = candidate;
    tag = release.tag_name as string;
  }
  if (tag) {
    return {
      version: (latest[3] === Infinity ? latest.slice(0, 3) : latest).join("."),
      url: `https://github.com/${releaseRepository}/releases/tag/${tag}#assets`,
    };
  }
}

export function keepAndroidToolbarBelowStatusBar() {
  const root = document.documentElement;
  const readInset = () => {
    void invoke<number>("android_status_bar_inset", { light: root.dataset.theme !== "dark" })
      .then(inset => {
        if (typeof inset === "number" && Number.isFinite(inset) && inset >= 0) {
          root.style.setProperty("--android-inset-top", `${inset}px`);
        }
      })
      .catch(() => { /* Keep the WebView's CSS safe-area fallback. */ });
  };
  readInset();
  window.addEventListener("resize", readInset);
  new MutationObserver(readInset).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
}
