import { parseMath, mathText } from './math-syntax.mjs';
import { modelBlocks, resultRendering } from './note-format.mjs';
import { sourceLabel } from './bundle-context.mjs';
import { makeTeachingRecord } from './teaching-plan.mjs';
export const uid = () => globalThis.crypto.randomUUID();

export function textOf(node) {
  if (node.type === 'math') return mathText(node);
  if (node.type === 'hardBreak') return '\n';
  if (node.text) return node.text;
  return (node.content || []).map(textOf).join(['doc', 'bulletList', 'orderedList', 'explanation'].includes(node.type) ? '\n' : '');
}

// Match the whole title only. A subsection such as "2.1 Model" or a sentence
// starting with "Results" must not consume its parent heading.
const paperNames = [
  ['abstract','摘要'], ['introduction','引言','绪论'], ['background','背景','研究背景'],
  ['relatedwork','相关工作','相关研究'], ['preliminaries','预备知识','预备概念'],
  ['method','methods','方法','研究方法'], ['experiments','实验'], ['results','结果'],
  ['experimentalresults','实验结果'], ['discussion','讨论'], ['conclusion','conclusions','结论'],
  ['references','参考文献'], ['appendix','附录'], ['acknowledgments','acknowledgements','致谢'],
];
const literalTitle = value => (value || '').normalize('NFKC').toLowerCase().trim().replace(/[\s:。]+$/u,'').replace(/\s+/gu,' ');
function titleParts(value) {
  const title = literalTitle(value);
  const prefix = /^(?:(?:chapter\s+)?(\d+(?:\.\d+)*)(?:[.、]\s*|\s+)|第\s*(\d+)\s*章\s*)/u.exec(title);
  const name = title.slice(prefix?.[0].length || 0);
  const compact = name.replace(/\s+/gu,'');
  const alias = paperNames.find(group=>group.includes(compact));
  return {number:prefix?.[1] || prefix?.[2], name:alias?.[0] || name};
}
export function sameNoteTitle(left, right) {
  if (!left || !right) return false;
  const a=titleParts(left), b=titleParts(right);
  return !!a.name && a.name===b.name && (!a.number || !b.number || a.number===b.number);
}

function openingHeading(chapter) {
  const first = chapter?.content?.content?.[0];
  if (first?.type==='heading') return textOf(first);
  // A Markdown title can arrive as a paragraph made entirely of bold text.
  if (first?.type==='paragraph' && first.content?.length &&
      first.content.every(n=>n.type==='text' && n.marks?.some(m=>m.type==='bold'))) return textOf(first);
  return '';
}

// Prefer an editable heading that already exists. Never remove a block from
// the editor, renumber source anchors, or rewrite saved notebooks to do this.
export function chapterHeading(document, chapter, index) {
  if (chapter.overview?.pages) return { fromBody: false, title: '原文速览', subtitle: '' };
  const leading = openingHeading(chapter);
  const fromBody = sameNoteTitle(chapter.title,leading);
  const fromCover = index===0 && sameNoteTitle(document.title,chapter.title);
  return { fromBody, title: fromBody || fromCover ? '' : chapter.title,
    subtitle: sameNoteTitle(chapter.subtitle,chapter.title) || sameNoteTitle(chapter.subtitle,leading) ? '' : chapter.subtitle };
}

export function noteCover(document) {
  const opening = literalTitle(openingHeading(document.chapters?.[0]));
  const title = literalTitle(document.title), subtitle = literalTitle(document.subtitle);
  return { title: title && title===opening ? '' : document.title,
    subtitle: subtitle===title || subtitle===opening ? '' : document.subtitle };
}

export function withIds(node) {
  const next = { ...node };
  if (['paragraph', 'heading', 'explanation', 'bulletList', 'orderedList', 'blockquote'].includes(node.type)) {
    next.attrs = { ...node.attrs, id: node.attrs?.id || uid() };
  }
  if (node.content) next.content = node.content.map(withIds);
  return next;
}

export function paragraph(text, attrs = {}) {
  return { type: 'paragraph', attrs: { id: uid(), ...attrs }, ...(text ? { content: parseMath(text) } : {}) };
}

export function normalizeBlocks(blocks) {
  return modelBlocks(blocks).map(withIds);
}

export function editableBlocks(chapters) {
  const blocks = [];
  const walk = (node, chapterId, inNote = false) => {
    if (['paragraph', 'heading'].includes(node.type) && node.attrs?.id && textOf(node)) {
      blocks.push({ id: node.attrs.id, chapterId, type: node.type, inNote, text: textOf(node) });
    }
    node.content?.forEach(child => walk(child, chapterId, inNote || node.type === 'explanation'));
  };
  chapters.forEach(c => walk(c.content, c.id));
  return blocks;
}

// Apply validated block operations to an immutable document snapshot. Selection
// replacement uses ProseMirror's transaction so it can preserve rich-text marks.
function insertionPoint(content, anchorId, paragraphId) {
  const index = content.findIndex(node => node.attrs?.id === anchorId);
  if (!anchorId || index < 0 || content.some((n,i)=>i !== index && n.attrs?.id === anchorId))
    throw new Error('原段落已移动，请重新选择插入位置。');
  if (!paragraphId) return { content, index };
  const matches = [];
  function visit(node) {
    if (node.type === 'explanation') return;
    node.content?.forEach((child,i) => {
      if (['paragraph','heading','explanation'].includes(child.type) && child.attrs?.id === paragraphId)
        matches.push({content:node.content,index:i});
      else visit(child);
    });
  }
  visit(content[index]);
  if (matches.length !== 1) throw new Error('原段落已移动，请重新选择插入位置。');
  return matches[0];
}

/** @param {string} [paragraphId] */
export function applyResult(document, request, result, paragraphId) {
  if ((request.documentId && request.documentId !== document.id) ||
      (request.notebookId && request.notebookId !== document.activeNotebookId)) throw new Error('已切换笔记，未写入修改。');
  if (document.revision !== request.revision) throw new Error('笔记已发生变化。请重新发起修改，以免覆盖刚才的编辑。');
  const copy = structuredClone(document);
  const chapter = copy.chapters.find(c => c.id === request.chapterId);
  if (!chapter) throw new Error('找不到目标章节。');
  const rendering = resultRendering(request.action, result);
  if (request.action === 'explain') {
    const {content,index} = insertionPoint(chapter.content.content,request.anchorId,paragraphId);
    content.splice(index + 1, 0, withIds({
      type: 'explanation', attrs: { title: result.title, sourcePages: result.sourcePages, origin: 'ai' },
      content: structuredClone(rendering.blocks),
    }));
  } else if (request.action === 'generate') {
    chapter.content = withIds({ type: 'doc', content: structuredClone(rendering.blocks) });
    chapter.status = 'ready';
    const record = makeTeachingRecord(document.composition?.plan?.teachingPlan, result.blocks, chapter.content.content, block => modelBlocks([block]));
    if (record) chapter.teachingRecord = record;
    else delete chapter.teachingRecord;
  } else if (request.action === 'style') {
    const allowed = editableBlocks(request.scope === 'document' ? document.chapters : [chapter]);
    const ids = new Set(allowed.map(b => b.id));
    const edits = new Map(rendering.edits.map(edit => {
      if (!ids.has(edit.id)) throw new Error('模型试图修改范围之外的段落。');
      return [edit.id, edit.content];
    }));
    const walk = node => {
      if (edits.has(node.attrs?.id)) node.content = structuredClone(edits.get(node.attrs.id));
      else node.content?.forEach(walk);
    };
    for (const item of copy.chapters) if (item.overview === 'draft' && editableBlocks([item]).some(b => edits.has(b.id))) delete item.overview;
    copy.chapters.forEach(c => walk(c.content));
  } else throw new Error('未知修改类型。');
  copy.revision++;
  copy.updatedAt = Date.now();
  return copy;
}

export function markdown(document) {
  const render = (n) => {
    if (n.type === 'math') return mathText(n);
    const body = n.content?.map(render).join('') || '';
    if (n.type === 'text') {
      if (n.marks?.some(m => m.type === 'code')) {
        const ticks = '`'.repeat(Math.max(0, ...(n.text.match(/`+/g) || []).map(s => s.length)) + 1);
        return `${ticks} ${n.text} ${ticks}`;
      }
      let text = n.text.replace(/[\\`*_$~<>\[\]]/g, '\\$&');
      for (const mark of n.marks || []) {
        if (mark.type === 'bold') text = `**${text}**`;
        if (mark.type === 'italic') text = `*${text}*`;
        if (mark.type === 'strike') text = `~~${text}~~`;
        if (mark.type === 'link') text = `[${text}](${mark.attrs.href})`;
      }
      return text;
    }
    if (n.type === 'heading') return `${'#'.repeat(Math.min(6, (n.attrs?.level || 2) + 1))} ${body}\n\n`;
    if (n.type === 'paragraph') return `${body}\n\n`;
    if (n.type === 'listItem') return `- ${body.trim()}\n`;
    if (n.type === 'bulletList' || n.type === 'orderedList') return `${body}\n`;
    if (n.type === 'explanation') return `> **小纸条 · ${n.attrs?.title || '换个角度理解'}**\n>\n${body.trim().split('\n').map(l => `> ${l}`).join('\n')}\n${n.attrs?.sourcePages?.length ? `> ${document.entryType === 'note' ? sourceLabel(document.pages, n.attrs.sourcePages) : `原文：第 ${n.attrs.sourcePages.join('、')} 页`}\n` : ''}\n`;
    if (n.type === 'hardBreak') return '\n';
    if (n.type === 'blockquote') return `${body.trim().split('\n').map(l => `> ${l}`).join('\n')}\n\n`;
    return body;
  };
  const cover = noteCover(document);
  const sections = document.chapters.map((chapter, index) => {
    const { title, fromBody } = chapterHeading(document, chapter, index);
    const coverInBody = !cover.title && index===0;
    const body = render(coverInBody ? { ...chapter.content, content:chapter.content.content.slice(1) } : chapter.content);
    if (fromBody && !coverInBody) return body.replace(/^(?:#{2,6} )?/u,'## ');
    return (title ? `## ${title}\n\n` : '') + body;
  });
  return `# ${document.title}\n\n学习目标：${document.intent}\n\n${sections.join('\n')}`;
}
