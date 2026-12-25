import { z } from 'zod';
import { textOf } from './document.mjs';
import { landmarkHeading } from './paper-names.mjs';

export const namingCategories = { method: '方法论文', survey: '综述', research: '研究论文', lecture: '课程讲义', exercises: '练习题', notes: '学习笔记', article: '文章' };
const kind = z.enum(Object.keys(namingCategories));
const line = z.string().trim().min(1).max(400);
const provider = z.enum(['OpenReview', 'Crossref', 'PMLR', '原文']);
export const namingSchema = z.object({
  mode: z.enum(['auto', 'manual']),
  base: z.object({ title: line, subtitle: z.string(), label: line.optional() }),
  kind: kind.optional(), provider: provider.optional(),
  originalTitle: line.optional(),
});
export const nameRequestSchema = z.object({
  header: z.string().max(2000), excerpts: z.string().trim().min(1).max(2200), standalone: z.boolean(),
}).strict();
export const nameResultSchema = z.object({
  title: line.max(72), subtitle: z.string().max(650), kind, originalTitle: line.optional(),
  provider,
}).strict();

// A library item can have a completed translation and an empty adaptive
// version selected. Only sample a complete version, once per document.
export function completedForNaming(document) {
  if (document.demo || document.storageIssue || document.sourceState === 'deferred') return;
  return [document, ...Object.entries(document.notebooks || {}).filter(([id]) => id !== document.activeNotebookId)
    .map(([, value]) => value)].find(book => book?.chapters?.length &&
      (!book.preparation || book.preparation.status === 'complete') &&
      book.chapters.every(c => c.status === 'ready') &&
      book.chapters.some(c => c.content?.content?.some(block => block.type !== 'explanation' && textOf(block).trim())));
}

export function namingStatus(document) {
  if (!completedForNaming(document)) return 'unavailable';
  if (document.naming) return document.naming.mode;
  if (document.entryType === 'note') return 'manual';
  // Protect custom names saved by releases that had no manual-name marker.
  if (!document.library && document.filename && !document.subtitle?.startsWith('来源：') &&
      document.filename.replace(/\.[^.]+$/, '').trim() !== document.title.trim()) return 'manual';
  return 'new';
}

function firstPage(document) {
  return document.entryType === 'note' ? '' : (document.pages?.find(page => page.text?.trim())?.text || '').slice(0, 2000);
}

export function canNameWithoutModel(document) {
  return !!landmarkHeading(firstPage(document))?.confirmed;
}

export function namingSample(document) {
  const book = completedForNaming(document);
  if (!book) return;
  const standalone = document.entryType === 'note';
  const header = firstPage(document);
  const chapters = book.chapters, picks = [...new Set([0, Math.floor(chapters.length / 2), chapters.length - 1])];
  const perChapter = Math.floor(2040 / picks.length);
  const excerpts = picks.map(i => {
    const c = chapters[i], blocks = c.content.content.filter(block => block.type !== 'explanation');
    const start = blocks.slice(0, 5).map(textOf).join(' ').slice(0, Math.floor(perChapter * .65));
    const end = blocks.length > 5 ? blocks.slice(-2).map(textOf).join(' ').slice(-Math.floor(perChapter * .3)) : '';
    return [c.title.slice(0, 40), start, end].filter(Boolean).join('\n');
  }).join('\n').slice(0, 2200);
  return nameRequestSchema.parse({ header, excerpts, standalone });
}

export function originalName(document) {
  return document.naming?.base || { title: document.title, subtitle: document.subtitle,
    ...(document.library ? { label: document.library.label } : {}) };
}

export function setNoteName(document, proposal) {
  const automatic = typeof proposal !== 'string' && proposal !== null;
  const previous = originalName(document);
  // If the owner explicitly includes a custom title in a batch, restore
  // should recover that choice, including a distinct catalogue label.
  const base = automatic && document.naming?.mode === 'manual' ? {
    ...previous, title: document.title, ...(document.library ? { label: document.library.label } : {}),
  } : previous;
  const result = automatic ? nameResultSchema.parse(proposal) : null;
  // A transient lookup failure must not erase an already confirmed role.
  // Match both the paper and its edition, never transfer a role across years.
  if (result && document.naming?.provider==='OpenReview' && document.naming.originalTitle && result.originalTitle) {
    const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
    const oldRole=/^([\w.-]+ \d{4}) (Oral|Poster|Spotlight)：/.exec(document.subtitle);
    if (oldRole && normalize(result.originalTitle)===normalize(document.naming.originalTitle) &&
        (result.subtitle===oldRole[1]+'：'+result.originalTitle || result.subtitle===result.originalTitle)) {
      result.originalTitle=document.naming.originalTitle;
      result.provider='OpenReview';
      result.subtitle=oldRole[0]+result.originalTitle;
    }
  }
  const title = result?.title ?? (proposal === null ? base.title : proposal.trim());
  const label = proposal === null ? base.label || title : title;
  const naming = result ? { mode: 'auto', base, kind: result.kind, provider: result.provider, originalTitle: result.originalTitle }
    : { ...(proposal === null ? {} : document.naming), mode: 'manual', base };
  const subtitle = result ? [result.subtitle, base.subtitle.startsWith('来源：') ? base.subtitle : ''].filter(Boolean).join(' · ').slice(0, 1000)
    : proposal === null ? base.subtitle : document.subtitle;
  return { ...document, title, subtitle, naming, updatedAt: Date.now(),
    ...(document.library ? { library: { ...document.library, label } } : {}) };
}
