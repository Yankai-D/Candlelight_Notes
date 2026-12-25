import { z } from 'zod';
import { sameNoteTitle, textOf, withIds } from './document.mjs';
import { modelBlocks } from './note-format.mjs';
import { chapterPages } from './pdf-outline.mjs';
import { unresolvedPaperGaps } from './paper-gaps.mjs';
import { arxivLink, copiedParagraph, localArxivLink, overviewByline, overviewProse, withoutPaperTitle } from './overview-copy.mjs';

const compact = text => text.replace(/\s+/gu, ' ').trim();
const clip = (s, length) => s.length <= length ? s : s.slice(0, length - 1) + '…';
const ignored = /^(?:\d+[.、]?\s*)?(?:references|bibliography|acknowledg(?:e)?ments?|contents|参考文献|致谢|目录)(?:[.:：。]?\s*$|\s*·)/iu;
const supplement = /^(?:appendi(?:x|ces)\b|supplement(?:ary)?\b|附录|补充材料)/iu;
// A short question or a statement of a finding is often the main section.
// Do not give it less space than an appendix called "Experimental Details".
function sectionWeight(title, appendix) {
  const name = title.replace(/^(?:\d+|[IVX]+)[.、]?\s+/u,'').trim();
  if (appendix) return /proof|derivation|证明|推导/iu.test(name) ? 1.5 : 0.45;
  if (/^(?:related work|previous work|literature review|相关工作|相关研究|文献综述)/iu.test(name)) return 0.6;
  if (/^(?:introduct|background|preliminar|conclu|limitation|future work|引言|背景|预备知识|结论|局限|展望)/iu.test(name)) return 1.25;
  return 3;
}

// Keep the original chapter boundary for regeneration and other notebooks.
// Only the overview's own reading/editing projection can follow later evidence.
export const overviewStateSchema = z.union([z.literal('draft'), z.object({
  pages: z.array(z.number().int().positive()).min(1).max(32),
  title: z.string().trim().min(1).max(400).optional(),
}).strict()]);

export function overviewChapter(document) {
  const settings = document.preparation?.settings;
  const template = settings?.writingTemplate;
  if (document.demo || document.entryType || document.composition || settings?.mode !== 'adaptive' ||
      template && !['narrative', 'custom'].includes(template.layout) ||
      ['course','exercises'].includes(template?.routing?.material) ||
      ['solve','answers','hints','create-exercises','translate'].includes(template?.routing?.task)) return;
  const i = document.chapters.findIndex(c => sameNoteTitle(c.title, 'Abstract'));
  if (i < 0 || i > 1 || !document.chapters.slice(i + 1).some(c => !ignored.test(c.title))) return;
  return document.chapters[i];
}

function hasAnnotation(node) {
  return node.type === 'explanation' || node.attrs?.origin === 'user' || node.content?.some(hasAnnotation);
}

// Slips can also sit between paragraphs inside quotations and list items.
// They are personal annotations, never supporting evidence for the paper.
function bodyText(node) {
  if (node.type === 'explanation' || node.attrs?.origin === 'user') return '';
  if (!node.content || node.type === 'paragraph' || node.type === 'heading') return textOf(node);
  return node.content.map(bodyText).filter(Boolean).join('\n');
}
export function canMakeOverview(document, automatic = false) {
  if (document.preparation?.status !== 'complete' || document.storageIssue) return false;
  const chapter = overviewChapter(document);
  return !!chapter && !chapter.overview?.pages && (!automatic || chapter.overview === 'draft') &&
    !hasAnnotation(chapter.content) &&
    document.chapters.every(c => c.status === 'ready') && !unresolvedPaperGaps(document).length;
}

export const overviewRequestSchema = z.object({
  header: z.string().max(3200), originalTitle: z.string().max(400), abstract: z.string().max(3500),
  goal: z.string().max(4000), style: z.string().max(1200),
  evidence: z.array(z.object({
    section: z.string().max(100), order: z.number().int().nonnegative(),
    text: z.string().min(1).max(1800), quote: z.string().max(220),
  }).strict()).min(2).max(650),
}).strict().refine(data => data.evidence.some(row => row.order === 0) && data.evidence.some(row => row.order > 0)
  && data.evidence.reduce((n, row) => n + row.text.length + row.quote.length, 0) <= 24000);

// Selection is based on the role of a passage, never on a particular paper's
// vocabulary. Keep conditions and contrasts alongside the reported outcome.
const cues = [
  [6, /消融|对照实验|分布在|不集中|控制.*不变|去掉|移除|仅保留|分别检验|(?:标准差|相似度|比例|占比|均值|方差).{0,110}\d|(?:\d+\.\d+|[\d.]+%).{0,100}(?:\d+\.\d+|[\d.]+%)|\b(?:ablation|ablating|varied only|standard deviation|cosine similarity)\b/iu],
  [5, /对照|相比|分别为|相较|消融|控制变量|基线|相反|高于|低于|高出|下降|相比之下|优于|不及|\b(?:versus|compared|baseline|ablation|outperform\w*)\b/iu],
  [4, /仅当|前提|只有|假设|限制|局限|不代表|不能|未必|不一定|尚未|不能推出|例外|反例|\b(?:unless|assum\w+|however|limit\w+|only if)\b/iu],
  [4, /定义|推导|因为|因此|所以|意味着|由此|代入|关键|从而|证明|定理|等价|阈值|\b(?:define\w*|theorem|implies|because|therefore|threshold)\b/iu],
  [3, /提出|发现|表明|观察到|验证|预测|结果显示|区别在于|\b(?:propose|find|show|observe|predict)\w*\b/iu],
  [3, /\d(?:\.\d+|\s*(?:[%％倍]|ms|×))|[<>≤≥≈=]/u],
];
const score = text => cues.reduce((sum,[weight,re]) => sum + (re.test(text) ? weight : 0),0);

function excerpt(text, limit) {
  if (text.length <= limit) return text;
  const parts = text.split(/(?<=[。！？!?])|(?<=\.)\s+(?=[A-Z])/u).filter(Boolean);
  let best = -1, at = 0;
  for (const [i,s] of parts.entries()) {
    const value = score(s);
    if (value > best) { best = value; at = i; }
  }
  let chosen = parts[at];
  if (chosen.length > limit) return clip(chosen.trim() || text,limit);
  // Retain complete adjacent sentences where possible, including a caveat
  // after a measurement or the premise of a proof before the turning point.
  let left = at - 1, right = at + 1;
  while (left >= 0 || right < parts.length) {
    const before = parts[left], after = parts[right];
    if (before && (!after || score(before) >= score(after))) {
      if (chosen.length + before.length <= limit) { chosen = before + chosen; left--; }
      else left = -1;
    } else if (after && chosen.length + after.length <= limit) { chosen += after; right++; }
    else right = parts.length;
  }
  return chosen.trim() || clip(text,limit);
}

function allocate(sections) {
  let space = 12200;
  let weight = sections.reduce((n,s) => n+s.weight,0);
  const rows = sections.reduce((n,s) => n+s.blocks.length,0);
  for (const s of sections) {
    s.size = s.blocks.reduce((n,b) => n+Math.min(1800,b.text.length),0);
    s.maxRows = rows <= 649 ? s.blocks.length : 1 + Math.floor(349*s.weight/weight);
  }
  // Short sections cost their actual size. Redistribute the unused space
  // among longer sections, without increasing the full-paper character cap.
  for (const s of [...sections].sort((a,b) => a.size/a.weight-b.size/b.weight)) {
    s.budget = Math.min(s.size,Math.floor(space*s.weight/weight));
    space -= s.budget;
    weight -= s.weight;
  }
}

function selectPassages(section) {
  const { blocks, budget, maxRows, size } = section;
  const all = size <= budget && blocks.length <= maxRows;
  const ranked = all ? blocks : [...blocks].sort((a,b) => b.score-a.score);
  let remaining = budget;
  const chosen = [];
  for (const b of ranked) {
    if (!remaining || chosen.length >= maxRows) break;
    if (!all && chosen.length && remaining < Math.min(60, b.text.length)) continue;
    const cap = all ? 1800 : Math.min(1800, remaining, Math.max(420,Math.ceil(budget/3)));
    const text = excerpt(b.text,cap);
    chosen.push({...b,text});
    remaining -= text.length;
  }
  return chosen.sort((a,b) => a.index-b.index);
}

// When a numeric observation has no usable source quote, an exact, unique
// measurement on its own cited page can locate the surrounding comparison.
// Never search the rest of the paper or enlarge the existing quote budget.
function measurementContext(text, pages, limit) {
  if (!pages.length || limit < 80) return;
  const pattern = /(?<![.\w−+–-])[−+-]?\d+\.\d{2,}%?(?![\w%]|\.\d)/gu;
  const values = new Set(Array.from(text.matchAll(pattern),m=>m[0].replace('−','-')));
  if (!values.size) return;
  let page, offset;
  for (const candidate of pages) {
    for (const match of candidate.text.matchAll(pattern)) {
      if (!values.has(match[0].replace('−','-'))) continue;
      if (page && (page !== candidate || match.index-offset > limit/2)) return;
      page = candidate;
      offset ??= match.index;
    }
  }
  if (!page) return;
  const start = Math.max(0,Math.min(page.text.length-limit,offset-Math.floor(limit/3)));
  return { page:page.number, quote:page.text.slice(start,start+limit).trim() };
}

// One bounded evidence ledger for the whole paper. Every substantive chapter
// receives space before longer chapters can consume the remaining budget.
export function overviewSample(document) {
  if (!canMakeOverview(document)) return;
  const target = overviewChapter(document);
  const pages = chapter => chapterPages(chapter.sourcePages.map(n => document.pages[n-1]).filter(Boolean), chapter.sourceSpan);
  let backMatter = false;
  const sections = document.chapters.slice(document.chapters.indexOf(target)).flatMap((chapter, order) => {
    if (ignored.test(chapter.title)) {
      if (/references|bibliography|参考文献/iu.test(chapter.title)) backMatter = true;
      return [];
    }
    const title = chapter.title.trim();
    if (supplement.test(title)) backMatter = true;
    const appendix = backMatter || /^(?![IVX])[A-Z][.、:]\s*(?=\p{L})/u.test(title);
    const blocks = [], seen = new Set();
    for (const block of chapter.content.content || []) {
      if (!['paragraph','bulletList','orderedList','blockquote'].includes(block.type) || block.attrs?.origin === 'user') continue;
      const text = compact(bodyText(block));
      if (!text || seen.has(text)) continue;
      seen.add(text);
      blocks.push({block, text, index:blocks.length, score:score(text)});
    }
    return blocks.length ? [{ chapter, order, blocks, weight:sectionWeight(title,appendix) }] : [];
  });
  if (sections.length < 2 || sections[0].order !== 0) return;
  allocate(sections.slice(1));
  let count = 0;
  for (const section of sections.slice(1)) {
    section.passages = selectPassages(section);
    count += section.passages.length;
  }
  const quoteLimit = Math.min(220,Math.floor(10000/count));
  const evidence = [], bindings = [];
  for (const section of sections) {
    const { chapter, order, blocks } = section;
    if (order === 0) {
      // Keep the opening and overall argument of the draft together, even
      // for a paper with hundreds of subsequent sections.
      const draft = blocks.map(b => b.text).join(' ');
      evidence.push({ section: clip(chapter.title,100), order, text: draft.length <= 1800 ? draft :
        draft.slice(0,1200) + '…' + draft.slice(-599), quote: '' });
      bindings.push({ page: chapter.sourcePages[0], quote: '' });
      continue;
    }
    const source = pages(chapter).map(p => ({number:p.number, text:compact(p.text)}));
    for (const {block,text} of section.passages) {
      const quote = compact(block.attrs?.sourceQuote || '').slice(0, quoteLimit).trim();
      const pageNumbers = new Set(block.attrs?.sourcePages || []);
      const cited = source.filter(p => pageNumbers.has(p.number));
      const match = quote && (cited.find(p=>p.text.includes(quote)) || source.find(p=>p.text.includes(quote)));
      const binding = match ? {page:match.number,quote} : measurementContext(text,cited,quoteLimit)
        ?? {page:cited[0]?.number || chapter.sourcePages[0], quote:''};
      evidence.push({ section: clip(chapter.title,100), order, text, quote: binding.quote });
      bindings.push(binding);
    }
  }
  const settings = document.preparation.settings;
  // The first source span often starts at the paper's title. Split it once
  // to avoid sending the byline and abstract twice.
  const start = document.pages.find(p => p.text.trim())?.text || '';
  const source = pages(target).map(p => p.text).join('\n').trim();
  const marker = /(?:^|\n)\s*(?:a\s*b\s*s\s*t\s*r\s*a\s*c\s*t\b|摘\s*要)[ \t:：—-]*/iu;
  const heading = marker.exec(start);
  const body = marker.exec(source);
  const input = overviewRequestSchema.parse({
    header: start.slice(0, heading?.index ?? 3200).trim().slice(0,3200),
    originalTitle: document.naming?.originalTitle || '',
    abstract: source.slice(body ? body.index + body[0].length : 0).trim().slice(0,3500),
    goal: document.intent || '',
    style: [settings.writingTemplate?.organization, ...(settings.writingTemplate?.sample?.rules || [])].filter(Boolean).join('\n').slice(0,1200),
    evidence,
  });
  return { input, bindings, chapterId: target.id, revision: document.revision, documentId: document.id, notebookId: document.activeNotebookId };
}

export const overviewResultSchema = z.object({
  title: z.string().trim().min(1).max(400).optional(),
  paragraphs: z.array(z.object({
    text: z.string().trim().min(1).max(1200),
    // Comparisons may legitimately cite more than the requested four passages.
    // Keep every distinct reference and the primary anchor in first position.
    refs: z.array(z.number().int().nonnegative()).min(1).max(8).transform(ids => [...new Set(ids)]),
  }).strict()).min(2).max(12),
}).strict().refine(result => new Set(result.paragraphs.flatMap(p => p.refs)).size <= 32,
  '整篇速览最多引用 32 处不同的依据。');

export function applyOverview(document, sample, result) {
  const chapter = overviewChapter(document);
  if (!canMakeOverview(document) || document.id !== sample.documentId || document.activeNotebookId !== sample.notebookId ||
      document.revision !== sample.revision || chapter.id !== sample.chapterId) throw new Error('笔记已变动，保留当前正文。');
  const { paragraphs, title } = overviewResultSchema.parse(result);
  const blocks = paragraphs.map(({ text, refs }) => {
    const anchors = refs.map(i => sample.bindings[i]);
    if (anchors.some(a => !a)) throw new Error('速览依据与正文不一致。');
    // Bind the most relevant passage, not a range of unrelated pages.
    const prose = overviewProse(withoutPaperTitle(text,[title,document.naming?.originalTitle]));
    if (!prose) throw new Error('速览需要用文字讲清公式的含义。');
    return { type: 'paragraph', text:prose, sourcePages: [anchors[0].page], sourceQuote: anchors[0].quote };
  });
  const content = withIds({ type: 'doc', content: modelBlocks(blocks, { strict: true }) });
  const overview = { ...(title ? {title} : {}), pages: [...new Set(paragraphs.flatMap(p => p.refs.map(i => sample.bindings[i].page)))] };
  const readingAnchor = document.readingAnchor?.chapterId === chapter.id ? undefined : document.readingAnchor;
  return { ...document, readingAnchor, revision: document.revision + 1, updatedAt: Date.now(),
    chapters: document.chapters.map(c => c === chapter ? { ...c, content, overview } : c) };
}

export function overviewText(chapter, document = {}, link = '') {
  // Older notebooks store the paper title inline. Format a copy only, so a
  // user's edits, citations and attached explanations are never overwritten.
  const rows = (chapter.content.content || []).map(bodyText).filter(Boolean);
  const byline = overviewByline(document,chapter) || rows[0]?.match(/^《([^》]+)》/u)?.[1] || '';
  const titles = [byline,chapter.overview?.title,document.naming?.originalTitle,
    byline.replace(/^[^：\n]{1,100}：/u,'')].filter(Boolean);
  const paragraphs = rows.map(row=>copiedParagraph(row,titles)).filter(Boolean);
  if (!paragraphs.length) return '';
  return [byline,...paragraphs,localArxivLink(document) || arxivLink(link)].filter(Boolean).join('\n\n');
}
