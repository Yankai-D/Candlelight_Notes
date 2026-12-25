import { navigationIndex } from '../shared/navigation-index.mjs';

// Keep 4.1, 4.2, ... inside chapter 4. Surface their actual text to the
// writer even when a double-column PDF interleaves tables with the prose.
export function paperSubsections(title, pages) {
  const parent = /^(\d{1,3})(?:\.(?!\d)|\s)/u.exec(title)?.[1];
  if (!parent) return;
  const labels = [];
  for (const page of pages) {
    for (const line of page.text.split('\n')) {
      const text = line.trim().replace(/\s+/gu,' ');
      const heading = /^(\d{1,3})\.(\d{1,2})\.?\s+[\p{Lu}\p{Script=Han}]/u.exec(text);
      if (!heading || heading[1] !== parent || text.length > 110 ||
          /[=≤≥%]|[。，,;；.]$|\.{3,}\s*\d+$/u.test(text) || !Number(heading[2])) continue;
      if (labels.length && Number(heading[2]) <= labels.at(-1).index) continue;
      labels.push({index:Number(heading[2]), text});
      if (labels.length === 24) break;
    }
    if (labels.length === 24) break;
  }
  if (labels.length > 1) return labels.map(row=>row.text);
}

// Bookmarks are page-level. A single page can contain the last paragraph,
// acknowledgements and the start of a bibliography spanning several chunks.
// Scope the evidence, never remove a PDF page or change a stored chapter ID.
const fold = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
const referenceHeading = line => /^(?:references|bibliography|workscited|参考文献|參考文獻)[:：]?$/u.test(fold(line.replace(/^\s*\d+\.?\s+/, '')));
const contentsHeading = line => /^(?:(?:appendix|appendices)?(?:tableof)?contents|(?:附录|附錄)?(?:目录|目錄))[:：]?$/u.test(fold(line));
const appendix = line => contentsHeading(line) || /^(?:appendi(?:x|ces)(?:[a-z]|\d+)?|supplementary(?:material|information)|附录[a-z\d]?)[:：]?$/u.test(fold(line)) ||
  /^(?:Appendix|APPENDIX|附录)\s*[A-Z\d]+[.:：\s]/u.test(line.trim());

function headingOffset(text, title) {
  const key = fold(title).replace(/^(\d+)\.(?=\D)/, '$1');
  if (!key) return;
  // PDF small caps can appear as "7   C ONCLUSIONS". Ignore spacing within
  // standalone headings only. A sentence mentioning the title isn't a boundary.
  for (const match of text.matchAll(/^[^\n]+/gm)) {
    if (match[0].length > 440) continue;
    const line = match[0].trim();
    if (fold(line.replace(/^\d+(?:\.\d+)*\.?\s+/u, '')) === key ||
        fold(line).replace(/^(\d+)\.(?=\D)/, '$1') === key)
      return { index: match.index, length: match[0].length };
  }
}

export function sectionAnchor(text, title) {
  const words = title.trim().replace(/^(\d+)\.\s+/, '$1 ').split(/\s+/);
  const pattern = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s.]+');
  const exact = new RegExp(`(?:^|\\n)[ \\t]*${pattern}[ \\t]*(?=\\n|$)`, 'i').exec(text);
  return exact ? { index: exact.index, length: exact[0].length } : headingOffset(text, title);
}

const continued = title => title.replace(/\s*·\s*续\s*\d+$/u, '').trim();
const indexTitle = title => /^参考文献(?:与(?:附录)?目录| · 第 [\d、–]+ 页)$/u.test(title);
const runningHeader = text => text.split('\n').every(line =>
  /^(?:\d{1,4}|published as a conference paper at .{1,70}|arxiv:\s*\d{4}\.\d+.*)?$/iu.test(line.trim()));
function bibliographic(text, continuing = false) {
  const dates = text.match(/\b(?:19|20)\d\d[a-z]?\b/g)?.length || 0;
  const numbered = text.match(/^\s*\[\d+\]/gm)?.length || 0;
  const authors = text.match(/\b\p{Lu}[\p{L}.'-]*\s+\p{Lu}[\p{L}.'-]*,/gu)?.length || 0;
  return numbered >= 2 || authors >= 10 || dates >= 2 && (authors >= 2 || /https?:|doi\b|arxiv|出版社|学报|期刊/iu.test(text))
    || continuing && dates > 0 && (numbered >= 1 || /(?:doi:\s*10\.|arxiv:\s*\d{4}\.)/iu.test(text));
}
function firstLine(text, test) {
  for (const line of text.matchAll(/^[^\n]+/gm)) if (line[0].length <= 160 && test(line[0])) return line.index;
  return -1;
}

// A chapter boundary can include the next section's contents page and
// just its running header. Require evidence on *every* line before treating
// the page as navigation. A title alone must never suppress real prose.
function contentsPage(text, priorLabel) {
  const lines = text.split('\n').map(line => line.trim()).filter(line => !runningHeader(line));
  let label = priorLabel;
  const hasHeading = lines.length && contentsHeading(lines[0]);
  if (hasHeading) {
    label = /^(?:append|附)/u.test(fold(lines.shift())) ? '附录目录' : '目录';
  }
  if (!label || lines.length < 2) return;
  const rows = lines.every(line => line.length <= 440 && /(?:\s|[.·…])\d{1,4}$/u.test(line) &&
    ((hasHeading && /^(?:[A-Z]|\d+)(?:\.\d+)*[.:、]?\s+\S/iu.test(line)) || /(?:[.·…]\s*){3,}/u.test(line)));
  if (rows) return label;
}

export function paperSource(request, chapter, selected) {
  const ordinary = { pages: selected };
  if (request.action !== 'generate' || request.composition || request.segment || request.scope !== 'chapter' ||
      request.learning.writingTemplate && request.learning.writingTemplate.layout !== 'narrative' ||
      request.learning.mode !== 'adaptive' || request.learning.template === 'guided-v1' ||
      /参考文献|书目|致谢|作者贡献|逐字|逐页|目录|目錄|references\b|bibliograph|acknowledg|author contributions|table of contents|appendix contents/iu.test(
        [request.document.intent, request.learning.regenerationFeedback, request.instruction].join('\n'))) return ordinary;
  const { chapters, pages } = request.document;
  const base = continued(chapter.title);
  const index = chapters.indexOf(chapter);
  let start = index;
  // Legacy "续" chapters and bookmark-free page ranges may start in the
  // middle of a list. Never jump backwards across a named section.
  const pageRange = title => /^第\s*\d+(?:[–-]\d+)?\s*页$/u.test(title);
  while (start > 0 && ((continued(chapters[start].title) !== chapters[start].title &&
    continued(chapters[start-1].title) === base) || (pageRange(chapters[start].title) && pageRange(chapters[start-1].title)))) start--;
  const lower = chapters[start].sourcePages[0], upper = selected.at(-1)?.number;
  let inList = false, contentsLabel;
  const references = [], contents = [];
  const relevant = new Map(selected.map(page => [page.number, page]));
  const kept = [];
  for (const [position,page] of pages.entries()) {
    if (page.number < lower || page.number > upper) continue;
    const scoped = relevant.get(page.number) || page;
    let text = scoped.text;
    const marker = firstLine(text, referenceHeading);
    if (marker !== -1 || inList || referenceHeading(base) || indexTitle(base)) {
      const before = marker === -1 ? '' : text.slice(0, marker);
      const tail = text.slice(Math.max(0, marker));
      const end = firstLine(tail, appendix);
      const body = end < 0 ? tail : tail.slice(0, end);
      // A header alone, a table of contents or a restored prose page is not
      // enough evidence to drop anything. Recheck each continuation page.
      const next = pages[position + 1];
      const continuesOnNext = marker >= 0 && end < 0 && runningHeader(body.split('\n').slice(1).join('\n')) && next?.number === page.number + 1 &&
        firstLine(next.text, appendix) < 0 && bibliographic(next.text);
      if (bibliographic(body, inList || indexTitle(base)) || continuesOnNext) {
        inList = end < 0;
        const front = firstLine(before, line => /^(?:acknowledg[e]?ments?|authorcontributions|致谢|作者贡献)[:：]?$/u.test(fold(line)));
        const prefix = front >= 0 ? before.slice(0, front) : before;
        text = [runningHeader(prefix) ? '' : prefix, end < 0 ? '' : tail.slice(end)].filter(Boolean).join('\n');
        if (relevant.has(page.number)) references.push(page.number);
      } else inList = false;
    }
    if (!relevant.has(page.number) || !text.trim()) continue;
    const label = contentsPage(text, contents.at(-1) === page.number - 1 ? contentsLabel : undefined);
    if (label) {
      contents.push(page.number);
      contentsLabel = label;
      inList = false;
      continue;
    }
    if (page.number === upper && (references.length || contents.length) && runningHeader(text)) continue;
    kept.push(text === scoped.text ? scoped : { ...scoped, text });
  }
  if (!references.length && !contents.length) return ordinary;
  if (kept.length) return { pages: kept, trimmed: true };
  // No academic claims or summaries can be inferred from names alone.
  // Preserve navigation with an exact, locally produced page pointer.
  const navigation = { phase: references.length ? 'bibliography-index' : 'contents-index', pages: references, contents, contentsLabel };
  return { pages: selected, index: navigationIndex(navigation), navigation };
}
