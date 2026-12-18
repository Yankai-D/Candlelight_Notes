import { hasPageTitles, pageTitle, pdfSections } from './pdf-outline.mjs';
import { textOf } from './document.mjs';

// An older outline parser could break a sentence at an appendix reference.
// Only join the route if the two original source ranges are contiguous.
function continuedReference(document, chapter, index) {
  if (!index || !chapter.sourceSpan?.start || !/^Appendix\s+[A-Z]\.\d+\.\s+\p{Lu}/u.test(chapter.title)) return false;
  const page = chapter.sourcePages[0], text = document.pages[page-1]?.text;
  const prior = document.chapters[index-1];
  if (!text || prior.sourcePages.at(-1)!==page || prior.sourceSpan?.end!==chapter.sourceSpan.start) return false;
  const offset=chapter.sourceSpan.start;
  return /\b(?:in|see|of|from|to)\s*$/iu.test(text.slice(Math.max(0,offset-50),offset)) &&
    text.slice(offset).trimStart().startsWith('Appendix ');
}

// Reuse existing block anchors without moving prose or annotations.
export function legacyPaperRoute(document, sections) {
  if (!sections) return;
  const route = [];
  const chapters = document.chapters.map((chapter, chapterIndex) => {
    const starts = sections.filter(s => chapter.sourcePages.includes(s.sourcePages[0]) &&
      (!chapterIndex || s.sourcePages[0] > document.chapters[chapterIndex-1].sourcePages.at(-1)));
    const blocks = chapter.content.content || [];
    const add = (title, from = 0, page = chapter.sourcePages[0]) => {
      const blockId = from ? blocks[from].attrs.id : '';
      route.push({ ...chapter, id:`route-${chapterIndex}-${from}`, title, sourcePages:[page],
        chapterIndex, target:chapter.id, blockId, from });
    };
    if (continuedReference(document,chapter,chapterIndex)) {
      route.at(-1).through = chapterIndex;
      return { ...chapter,title:(route.at(-1).title+' · 续').slice(0,400) };
    }
    if (!pageTitle(chapter)) { add(chapter.title); return chapter; }
    const heading = blocks.find(block => block.type === 'heading' && textOf(block).trim());
    const previous = sections.findLast(s => s.sourcePages.includes(chapter.sourcePages[0]));
    const fallback = heading ? textOf(heading).trim().slice(0,100) : (previous?.title || '正文') + ' · 续';
    // Several old editable windows can belong to the same logical section.
    // Keep one navigation stop even though each window retains its own editor.
    if (!starts.length && !heading && route.length && previous && route.at(-1).title.endsWith(previous.title)) {
      route.at(-1).through = chapterIndex;
      return { ...chapter, title:fallback };
    }
    if (!starts.length || starts[0].sourcePages[0] !== chapter.sourcePages[0]) add(fallback);
    for (const section of starts) {
      const page = section.sourcePages[0], raw = document.pages[page-1]?.text || '';
      if (route.at(-1)?.target !== chapter.id) { add(section.title); continue; }
      const from = blocks.findIndex((block, index) => {
        if (index <= route.at(-1).from || !block.attrs?.id || block.type === 'explanation') return false;
        const first = block.attrs.sourcePages?.[0];
        if (!section.sourcePages.includes(first)) return false;
        const quote = block.attrs.sourceQuote?.trim();
        const sharedEnd = first === section.sourcePages.at(-1) && section.sourceSpan.end !== section.sourceSpan.lastLength;
        if (first === page && section.sourceSpan.start || sharedEnd) {
          if (!quote) return false;
          const text = first === page ? raw : document.pages[first-1]?.text || '';
          const start = first === page ? section.sourceSpan.start : 0;
          const end = sharedEnd ? section.sourceSpan.end : text.length;
          const normalize = s => s.replace(/\s+/gu,'').toLowerCase();
          const q = normalize(quote);
          return q.length >= 4 && normalize(text.slice(start,end)).includes(q) &&
            !normalize(text.slice(0,start)).includes(q) && !normalize(text.slice(end)).includes(q);
        }
        return true;
      });
      if (from > 0) add(section.title, from, page);
      else route.at(-1).title = (route.at(-1).title + ' · ' + section.title).slice(0,400);
    }
    const title = starts.length ? starts.map(s => s.title).join(' · ').slice(0,400) : fallback;
    return { ...chapter, title };
  });
  return { chapters, route };
}

export function legacySections(document) {
  if (document?.kind !== 'pdf' || document.entryType || !document.pages.length) return;
  if (hasPageTitles(document)) return pdfSections(document.pages);
  if (document.chapters.some((chapter,i)=>continuedReference(document,chapter,i))) return [];
}

export function routePosition(route, chapterIndex, chapter, anchor, progress) {
  if (!route) return { index:chapterIndex, progress };
  const blocks = chapter.content.content || [];
  const block = Math.max(0, blocks.findIndex(b => b.attrs?.id === anchor?.blockId));
  const index = route.findLastIndex(r => r.chapterIndex < chapterIndex || r.chapterIndex === chapterIndex && r.from <= block);
  const start = route[index].from, next = route[index+1];
  if (route[index].through !== undefined) {
    const first = route[index].chapterIndex;
    const local = chapterIndex !== first || !start ? progress : (block-start+(anchor?.fraction || 0))/Math.max(1,blocks.length-start);
    return { index, progress:(chapterIndex-first+local)/(route[index].through-first+1) };
  }
  const end = next?.chapterIndex === chapterIndex ? next.from : blocks.length;
  return { index, progress: !start && end === blocks.length ? progress :
    (block - start + (anchor?.fraction || 0)) / Math.max(1, end - start) };
}
