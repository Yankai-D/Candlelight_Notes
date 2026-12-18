import { hasPageTitles, pageTitle, pdfSections } from './pdf-outline.mjs';
import { textOf } from './document.mjs';

// Legacy notes group several pages in a single editable chapter. Reuse
// existing block anchors for navigation without moving prose or annotations.
export function legacyPaperRoute(document, sections) {
  if (!sections || !hasPageTitles(document)) return;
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
  return hasPageTitles(document) && document.pages.length ? pdfSections(document.pages) : undefined;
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
