export type Direction = "auto" | "rtl" | "ltr";
type ScriptDirection = Exclude<Direction, "auto">;

const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("fa", { granularity: "word" })
  : undefined;
const letter = /\p{Letter}/u;
const arabic = /\p{Script=Arabic}/u;
const latin = /\p{Script=Latin}/u;

function wordDirection(word: string): ScriptDirection | undefined {
  let rtl = 0;
  let ltr = 0;
  let first: ScriptDirection | undefined;

  for (const character of word) {
    if (!letter.test(character)) continue;
    if (arabic.test(character)) {
      first ??= "rtl";
      rtl += 1;
    } else if (latin.test(character)) {
      first ??= "ltr";
      ltr += 1;
    }
  }

  if (rtl === ltr) return first;
  return rtl > ltr ? "rtl" : "ltr";
}

function readableText(element: Element): string {
  let text = "";
  for (const child of element.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      text += child.textContent;
    } else if (child instanceof Element) {
      if (child.matches("br, code, img, ul, ol, table, .code-block, [data-address]")) {
        text += " ";
      } else if (child.matches("p, blockquote")) {
        text += ` ${readableText(child)} `;
      } else {
        text += readableText(child);
      }
    }
  }
  return text;
}

function detectDirection(element: HTMLElement): Direction {
  const text = readableText(element);
  const words = segmenter
    ? Array.from(segmenter.segment(text), (part) => part.isWordLike ? part.segment : "")
    : text.match(/[\p{Letter}\p{Mark}\u200C\u200D]+/gu) ?? [];
  let rtl = 0;
  let ltr = 0;
  let first: ScriptDirection | undefined;

  for (const word of words) {
    const direction = wordDirection(word);
    first ??= direction;
    if (direction === "rtl") rtl += 1;
    if (direction === "ltr") ltr += 1;
  }

  if (rtl === ltr) return first ?? "auto";
  return rtl > ltr ? "rtl" : "ltr";
}

export function detectReadingDirections(preview: HTMLElement): ReadonlyMap<HTMLElement, Direction> {
  const directions = new Map<HTMLElement, Direction>();
  for (const block of preview.querySelectorAll<HTMLElement>("[data-reading-direction]")) {
    directions.set(block, detectDirection(block));
  }
  return directions;
}
