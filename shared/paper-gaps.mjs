import { pdfSections } from './pdf-outline.mjs';
import limits from './source-limits.json' with {type:'json'};

const number = chapter => Number(/^(\d{1,3})(?:[.．、](?!\d)\s*|\s+)\p{L}/u.exec(chapter?.title)?.[1]);
const at = chapter => chapter.sourcePages[0] + ':' + chapter.sourceSpan?.start;
const end = chapter => chapter.sourcePages.at(-1) + ':' + chapter.sourceSpan?.end;

// A numbering jump is only a request to check the source. Never invent a
// missing chapter or discard bookmarks, edited headings or unrelated ranges.
export function paperGaps(document) {
  if (document?.kind !== 'pdf' || document.entryType || document.sourceState === 'deferred' ||
      !document.pages?.length || document.storageIssue) return;
  const {chapters,pages} = document;
  const candidates = [];
  for (let i=0; i+1<chapters.length; i++) {
    const left = chapters[i], right = chapters[i+1];
    const n = number(left), next = number(right);
    if (n && next > n+1 && left.sourceSpan && right.sourceSpan) candidates.push({left,right,n,next});
  }
  if (!candidates.length) return;
  const parsed = pdfSections(pages);
  const ids = new Set(chapters.map(c=>c.id));
  const groups = new Map(), missing = [], affected = [];
  for (const {left,right,n,next} of candidates) {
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
