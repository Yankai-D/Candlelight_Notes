import { pdfSections } from './pdf-outline.mjs';
import { chapterJumps, chapterOrdinal } from './chapter-numbers.mjs';
import limits from './source-limits.json' with {type:'json'};

const number = chapter => chapter && chapterOrdinal(chapter.title)?.value;
const at = chapter => chapter.sourcePages[0] + ':' + chapter.sourceSpan?.start;
const end = chapter => chapter.sourcePages.at(-1) + ':' + chapter.sourceSpan?.end;

// Detection does not depend on the ability to split a PDF. Even old outlines
// without source spans must report discontinuities, including partial repairs.
export function unresolvedPaperGaps(document, plan) {
  if (document?.kind !== 'pdf' || document.entryType || document.sourceState === 'deferred') return [];
  const missing = new Set();
  for (const {left,first,last} of chapterJumps(document.chapters)) {
    if (plan?.groups.has(left.id)) continue;
    for (let n=first;n<=last;n++) missing.add(n);
  }
  return [...missing];
}

export function paperGaps(document) {
  if (document?.kind !== 'pdf' || document.entryType || document.sourceState === 'deferred' ||
      !document.pages?.length || document.storageIssue) return;
  const {chapters,pages} = document;
  const candidates = chapterJumps(chapters).filter(({left,right})=>left.sourceSpan && right.sourceSpan);
  if (!candidates.length) return;
  const parsed = pdfSections(pages);
  const ids = new Set(chapters.map(c=>c.id));
  const groups = new Map(), missing = [], affected = [];
  for (const {left,right,first,last} of candidates) {
    const n = first-1, next = last+1;
    const i = parsed.findIndex(s => at(s) === at(left) && number(s) === n);
    const following = parsed[i+next-n];
    if (i < 0 || !following || at(following) !== at(right) || number(following) !== next) continue;
    const parts = parsed.slice(i,i+next-n);
    if (end(parts.at(-1)) !== end(left) || parts.some((s,j) => number(s) !== n+j) ||
        left.sourceSpan.firstLength !== parts[0].sourceSpan.firstLength ||
        left.sourceSpan.lastLength !== parts.at(-1).sourceSpan.lastLength ||
        [...new Set(parts.flatMap(s=>s.sourcePages))].join(',') !== left.sourcePages.join(',')) continue;
    const split = parts.map((s,j) => j === 0 ? {...s,id:left.id,title:left.title} :
      {...s,id:`split-${s.sourcePages[0]}-${s.sourceSpan.start}`});
    if (split.slice(1).some(c=>ids.has(c.id))) continue;
    groups.set(left.id,split);
    missing.push(...split.slice(1).map(number));
    affected.push(...split.map(number));
  }
  if (!groups.size || chapters.length + missing.length > limits.maxChapters) return;
  return {groups, missing, affected};
}

export function splitPaperChapters(chapters, plan) {
  if (!plan) return chapters;
  return chapters.flatMap(c => plan.groups.get(c.id)?.map(part=>({
    ...part, status:'empty', content:{type:'doc',content:[]},
  })) || [c]);
}

// Old versions and other reading modes keep their original IDs and contents.
// A difference is legal only when replaying a verified split on this same PDF
// gives the very same IDs and source boundaries on both sides.
export function compatiblePaperChapters(document, a, b) {
  if (a.length === b.length && a.every((c,i)=>c.id === b[i].id)) return true;
  if (document.kind !== 'pdf' || document.entryType) return false;
  const expand = chapters => splitPaperChapters(chapters, paperGaps({...document,chapters}));
  const first = expand(a), second = expand(b);
  return first.length === second.length && first.every((c,i) => c.id === second[i].id &&
    at(c) === at(second[i]) && end(c) === end(second[i]) && c.sourcePages.join(',') === second[i].sourcePages.join(','));
}
