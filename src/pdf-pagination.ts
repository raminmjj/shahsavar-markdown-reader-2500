type Span = [top: number, bottom: number];
type PageSlice = [top: number, height: number, headerTop: number, headerHeight: number];

export function pdfPageSlices(document: HTMLElement, reserveMillimeters = 0): PageSlice[] {
  const bounds = document.getBoundingClientRect();
  const scrollY = window.scrollY;
  const top = bounds.top + scrollY;
  const bottom = Math.max(top + 1, bounds.bottom + scrollY);
  const pageHeight = (297 - 2 * 14 - reserveMillimeters) * 96 / 25.4;
  const spans: Span[] = [];
  const tables = [...document.querySelectorAll("table")].flatMap(table => {
    const header = table.tHead?.getBoundingClientRect();
    const first = table.tBodies[0]?.rows[0]?.getBoundingClientRect();
    if (!header || !first || !header.height || !first.height) return [];
    return [{
      headerTop: header.top + scrollY,
      headerHeight: header.height,
      bodyTop: first.top + scrollY,
      bottom: table.getBoundingClientRect().bottom + scrollY,
      firstBottom: first.bottom + scrollY,
    }];
  });
  for (const table of tables) {
    if (table.firstBottom - table.headerTop <= pageHeight) {
      spans.push([table.headerTop, table.firstBottom]);
    }
  }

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
  const slices: PageSlice[] = [];
  let start = top;
  while (start < bottom) {
    const continuation = tables.find(table => table.headerHeight < pageHeight / 2 &&
      table.bodyTop <= start + 0.01 && start < table.bottom - 0.01);
    const headerHeight = continuation?.headerHeight ?? 0;
    const limit = Math.min(start + pageHeight - headerHeight, bottom);
    let end = limit;
    // Walk backward so that moving the break above an item also respects
    // any overlapping line boxes. Touching boxes leave a valid break.
    for (let index = ordered.length - 1; index >= 0; index--) {
      const [first, last] = ordered[index];
      if (first < end && end < last) end = first;
    }
    if (end <= start + 1) end = limit;
    slices.push([start, end - start, continuation?.headerTop ?? 0, headerHeight]);
    start = end;
  }
  return slices;
}

export function splitLinuxPrintTables(document: HTMLElement, pages: PageSlice[]) {
  const cuts = pages.filter(([, , , headerHeight]) => headerHeight > 0).map(([top]) => top);
  const scrollY = window.scrollY;
  // Measure all rows before moving any of them, so a repeated header cannot
  // shift the break positions calculated for a later table.
  const splits = [...document.querySelectorAll("table")].flatMap(table => {
    const header = table.tHead;
    const body = table.tBodies[0];
    if (!header || !body) return [];
    const rows = [...body.rows];
    const starts = rows.map(row => row.getBoundingClientRect().top + scrollY);
    const end = table.getBoundingClientRect().bottom + scrollY;
    const boundaries = cuts.filter(cut => cut >= (starts[0] ?? end) - 0.25 && cut < end - 0.25)
      .map(cut => starts.findIndex(start => start >= cut - 0.25))
      .filter(index => index > 0);
    return boundaries.length ? [{ table, header, body, rows, boundaries: [...new Set(boundaries)] }] : [];
  });
  for (const { table, header, body, rows, boundaries } of splits) {
    let previous = table;
    table.classList.add("pdf-table-fragment");
    for (const [index, boundary] of boundaries.entries()) {
      const continuation = table.cloneNode(false) as HTMLTableElement;
      const continuationBody = body.cloneNode(false) as HTMLTableSectionElement;
      continuation.classList.add("pdf-table-continuation");
      continuationBody.append(...rows.slice(boundary, boundaries[index + 1]));
      continuation.append(header.cloneNode(true), continuationBody);
      previous.after(continuation);
      previous = continuation;
    }
  }
}
