type Span = [top: number, bottom: number];

export function pdfPageSlices(document: HTMLElement): [top: number, height: number][] {
  const bounds = document.getBoundingClientRect();
  const scrollY = window.scrollY;
  const top = bounds.top + scrollY;
  const bottom = Math.max(top + 1, bounds.bottom + scrollY);
  const pageHeight = (297 - 2 * 14) * 96 / 25.4;
  const spans: Span[] = [];

  function protect(rect: DOMRect) {
    if (rect.width > 0 && rect.height > 0 && rect.height <= pageHeight) {
      spans.push([rect.top + scrollY, rect.bottom + scrollY]);
    }
  }

  // Keep each diagram, equation and table row intact whenever it fits.
  for (const element of document.querySelectorAll(".pdf-diagram, img, [data-display-math], tr, thead")) {
    protect(element.getBoundingClientRect());
  }
  // Text ranges expose rendered lines, including wrapped code and mixed RTL text.
  const walker = document.ownerDocument.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  const range = document.ownerDocument.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.closest(".pdf-diagram, [data-display-math]")) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) protect(rect);
  }

  const headingSpans: Span[] = [];
  spans.sort(([a], [b]) => a - b);
  for (const heading of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const next = heading.nextElementSibling;
    if (!next) continue;
    const start = heading.getBoundingClientRect().top + scrollY;
    const nextBounds = next.getBoundingClientRect();
    const firstContent = spans.find(([first, last]) =>
      first >= nextBounds.top + scrollY && first < nextBounds.bottom + scrollY && last - start <= pageHeight);
    if (firstContent) headingSpans.push([start, firstContent[1]]);
  }

  const ordered = spans.concat(headingSpans).sort(([a], [b]) => a - b);
  const slices: [number, number][] = [];
  let start = top;
  while (start < bottom) {
    const limit = Math.min(start + pageHeight, bottom);
    let end = limit;
    // Walk backward so that moving the break above an item also respects
    // any overlapping line boxes. Touching boxes leave a valid break.
    for (let index = ordered.length - 1; index >= 0; index--) {
      const [first, last] = ordered[index];
      if (first < end && end < last) end = first;
    }
    if (end <= start + 1) end = limit;
    slices.push([start, end - start]);
    start = end;
  }
  return slices;
}
