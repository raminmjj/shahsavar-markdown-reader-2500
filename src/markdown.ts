import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/common";
import powershell from "highlight.js/lib/languages/powershell";

hljs.registerLanguage("powershell", powershell);

type RenderEnvironment = {
  codeBlocks: string[];
  codeOffset: number;
  headingPrefix: string;
  markdownPreview: boolean;
  headingCounts: Map<string, number>;
  headingIds: Set<string>;
};

const markdown = new MarkdownIt({ html: false, linkify: true });
const directionTokens = ["heading_open", "paragraph_open", "list_item_open", "th_open", "td_open"];

for (const type of directionTokens) {
  markdown.renderer.rules[type] = (tokens, index, options, environment, renderer) => {
    const token = tokens[index];
    token.attrSet("data-reading-direction", "");
    token.attrSet("dir", "auto");

    if (type === "heading_open") {
      const state = environment as RenderEnvironment;
      const heading = tokens[index + 1].children ?? [];
      const text = heading.map((child) =>
        child.type === "text" || child.type === "code_inline" || child.type === "image" ? child.content : "",
      ).join("");
      const slug = headingSlug(text);
      let counter = state.headingCounts.get(slug) ?? 0;
      let id = counter ? `${slug}-${counter}` : slug;
      while (state.headingIds.has(id)) {
        counter += 1;
        id = `${slug}-${counter}`;
      }
      state.headingCounts.set(slug, counter + 1);
      state.headingIds.add(id);
      token.attrSet("id", `${state.headingPrefix}${id}`);
    }

    return renderer.renderToken(tokens, index, options);
  };
}

markdown.renderer.rules.code_inline = (tokens, index) =>
  `<code dir="ltr">${markdown.utils.escapeHtml(tokens[index].content)}</code>`;

markdown.renderer.rules.link_open = (tokens, index, options, _environment, renderer) => {
  const token = tokens[index];
  const next = tokens[index + 1];
  const isLiteralAddress = next?.type === "text" && tokens[index + 2]?.type === "link_close"
    && /^(?:https?:\/\/\S+|www\.\S+|[^\s@]+@[^\s@]+\.\S+)$/i.test(next.content);
  if (token.markup === "autolink" || token.markup === "linkify" || isLiteralAddress) {
    token.attrSet("dir", "ltr");
    token.attrSet("data-address", "");
  }
  return renderer.renderToken(tokens, index, options);
};

function renderCode(source: string, language: string, environment: RenderEnvironment): string {
  const index = environment.codeOffset + environment.codeBlocks.push(source) - 1;
  const contents = language && hljs.getLanguage(language)
    ? hljs.highlight(source, { language, ignoreIllegals: true }).value
    : markdown.utils.escapeHtml(source);
  const diagram = language === "mermaid" ? ' data-mermaid' : "";
  const previewControls = environment.markdownPreview && (language === "markdown" || language === "md")
    ? `<div class="code-view-controls" role="group" aria-label="حالت نمایش بلوک Markdown">
        <button type="button" class="copy-code" data-code-view="source" aria-pressed="true" aria-label="نمایش کد" title="نمایش کد">&lt;/&gt;</button>
        <button type="button" class="copy-code" data-code-view="preview" aria-pressed="false" aria-label="پیش‌نمایش Markdown" title="پیش‌نمایش Markdown">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
      </div>` : "";
  return `<div class="code-block" dir="ltr"${diagram}>
    <div class="code-bar">
      <span>${markdown.utils.escapeHtml(language || "text")}</span>
      ${previewControls}
      <button type="button" class="copy-code" data-code-index="${index}" dir="rtl">کپی کد</button>
    </div>
    <pre tabindex="0"><code class="hljs">${contents}</code></pre>
  </div>\n`;
}

markdown.renderer.rules.fence = (tokens, index, _options, environment) => {
  const token = tokens[index];
  const language = markdown.utils.unescapeAll(token.info).trim().split(/\s+/, 1)[0].toLowerCase();
  return renderCode(token.content, language, environment);
};

markdown.renderer.rules.code_block = (tokens, index, _options, environment) =>
  renderCode(tokens[index].content, "", environment);

markdown.renderer.rules.table_open = (tokens, index, options, _environment, renderer) =>
  `<div class="table-scroll" tabindex="0">${renderer.renderToken(tokens, index, options)}`;

markdown.renderer.rules.table_close = () => "</table></div>\n";

// markdown-it emits inline text-align styles for table cells. Keep the alignment in
// a data attribute so production can keep its style policy limited to bundled CSS.
for (const type of ["th_open", "td_open"]) {
  const renderCell = markdown.renderer.rules[type]!;
  markdown.renderer.rules[type] = (tokens, index, options, environment, renderer) => {
    const token = tokens[index];
    const alignment = token.attrGet("style")?.slice("text-align:".length);
    if (alignment) {
      token.attrSet("data-align", alignment);
      token.attrs = token.attrs?.filter(([name]) => name !== "style") ?? null;
    }
    return renderCell(tokens, index, options, environment, renderer);
  };
}

export function headingSlug(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-") || "section";
}

export function renderMarkdown(source: string, {
  codeOffset = 0, headingPrefix = "heading-", markdownPreview = false,
} = {}) {
  const environment: RenderEnvironment = {
    codeBlocks: [],
    codeOffset,
    headingPrefix,
    markdownPreview,
    headingCounts: new Map(),
    headingIds: new Set(),
  };
  const html = markdown.render(source.replace(/^\uFEFF/, ""), environment);
  return { html, codeBlocks: environment.codeBlocks };
}
