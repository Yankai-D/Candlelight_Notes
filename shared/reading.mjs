import { textOf } from './document.mjs';

const clamp = n => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const weight = block => Math.max(40, textOf(block).length);

// Original page references are stable across editing. Older notes without
// references fall back to a proportional position within the chapter.
export function sourceAt(chapter, blockId, withinBlock = 0) {
  const position = blockPosition(chapter, blockId, withinBlock);
  const span = chapter.sourceSpan;
  if (!span) return position;
  const first = position.page === chapter.sourcePages[0] && span.firstLength ? span.start / span.firstLength : 0;
  const last = position.page === chapter.sourcePages.at(-1) && span.lastLength ? span.end / span.lastLength : 1;
  return { ...position, fraction: clamp(first + position.fraction * (last-first)) };
}

function blockPosition(chapter, blockId, withinBlock) {
  const blocks = chapter.content.content || [];
  const index = blocks.findIndex(b => b.attrs?.id === blockId);
  if (index < 0) return { page: chapter.sourcePages[0], fraction: 0, quote: '', approximate: false };
  const block = blocks[index];
  const inScope = page => chapter.sourcePages.includes(page) || chapter.overview?.pages?.includes(page);
  if (block.type === 'explanation') {
    const previous = blocks.slice(0, index).findLast(b => b.type !== 'explanation');
    if (previous) {
      const nearby = blockPosition(chapter, previous.attrs?.id, 1);
      const page = block.attrs?.sourcePages?.find(inScope);
      return !page || nearby.page === page ? nearby : { page, fraction: 0.12, quote: '', approximate: true };
    }
  }
  const pages = [...new Set((block.attrs?.sourcePages || []).filter(inScope))].sort((a, b) => a - b);
  const progress = clamp(withinBlock);
  if (pages.length) {
    const position = Math.min(pages.length - 0.001, progress * pages.length);
    const page = pages[Math.floor(position)];
    const peers = blocks.filter(b => b.type !== 'explanation' && b.attrs?.sourcePages?.length === 1 && b.attrs.sourcePages[0] === page);
    const peerIndex = peers.indexOf(block);
    const total = peers.reduce((sum, b) => sum + weight(b), 0);
    const fraction = pages.length === 1 && peerIndex >= 0 ? (peers.slice(0, peerIndex).reduce((sum, b) => sum + weight(b), 0) + weight(block) * progress) / total : position % 1;
    const quote = page === pages[0] ? block.attrs?.sourceQuote || '' : '';
    return { page, fraction: clamp(0.08 + fraction * 0.82), quote, approximate: !quote };
  }
  const originals = blocks.filter(b => b.type !== 'explanation');
  const originalIndex = originals.indexOf(block);
  const total = originals.reduce((sum, b) => sum + weight(b), 0) || 1;
  const fraction = (originals.slice(0, Math.max(0, originalIndex)).reduce((sum, b) => sum + weight(b), 0) + weight(block) * progress) / total;
  const position = Math.min(chapter.sourcePages.length - 0.001, fraction * chapter.sourcePages.length);
  return { page: chapter.sourcePages[Math.floor(position)], fraction: clamp(position % 1), quote: '', approximate: true };
}

// A line at the top of the second column follows the bottom of the first.
// During scrolling, use citations to locate *page boundaries* only. Interpolate
// between them by rendered height, including paragraph gaps and inserted slips.
// Explicit clicks still use sourceAt and can land on the exact PDF quotation.
function pdfFlow(chapters, layouts, chapter, layout, line) {
  const pages = chapter.sourcePages;
  const span = chapter.sourceSpan;
  const index = layouts.indexOf(layout);
  const bottom = layouts[index+1]?.top ?? layout.top + layout.height;
  const extent = Math.max(1, bottom - layout.top);
  let start = span?.firstLength ? clamp(span.start / span.firstLength) : 0;
  let end = span?.lastLength ? clamp(span.end / span.lastLength) : 1;
  // Legacy chapters can share a page without having stored text offsets.
  // Divide that page by the visible height of the adjoining sections.
  if (!span) {
    const current = chapters.indexOf(chapter);
    const share = (page,step) => {
      let height = 0;
      for (let i = current+step; chapters[i]?.sourcePages.includes(page); i+=step) {
        const box = layouts[index+i-current];
        if (box?.id !== chapters[i].id || chapters[i].overview?.pages) break;
        height += ((layouts[index+i-current+1]?.top ?? box.top+box.height) - box.top) / chapters[i].sourcePages.length;
      }
      return height;
    };
    const before = share(pages[0],-1), after = share(pages.at(-1),1);
    const size = extent / pages.length;
    start = before / (before+size+(pages.length===1 ? after : 0));
    end = 1 - after / (after+size+(pages.length===1 ? before : 0));
  }
  let y = layout.top, position = start;
  let limit = pages.length - 1 + end, nextY = bottom;
  if (pages.length > 1) {
    const blocks = new Map((chapter.content.content || []).map(b=>[b.attrs?.id,b]));
    const order = new Map(pages.map((page,i)=>[page,i]));
    // A later comparison can cite earlier work. It does not start that page
    // a second time. Ignore backward references and repeated page ranges.
    outer: for (const box of layout.blocks) {
      const block = blocks.get(box.id);
      if (!block || block.type === 'explanation') continue;
      const refs = [...new Set((block.attrs?.sourcePages || []).filter(p=>order.has(p)))].sort((a,b)=>a-b);
      for (const [i,ref] of refs.entries()) {
        const boundary = order.get(ref);
        const top = box.top + box.height * i / refs.length;
        if (boundary <= position || top <= y || top >= bottom) continue;
        if (top > line) { limit = boundary; nextY = top; break outer; }
        y = top; position = boundary;
      }
    }
  }
  const value = position + (limit-position) * clamp((line-y)/Math.max(1,nextY-y));
  const pageIndex = Math.min(pages.length-1,Math.floor(value));
  return { page:pages[pageIndex], fraction:clamp(value-pageIndex), quote:'', approximate:true };
}

// Layouts are expressed in scroll-content coordinates, so the same calculation
// works for wheel, touch, keyboard, and explicit chapter navigation.
export function locateReading(chapters, layouts, scrollTop, viewportHeight, scrollHeight, pdf = false) {
  if (!layouts.length) return null;
  const line = scrollTop + Math.min(88, viewportHeight * 0.18);
  let layout = layouts[0];
  for (const candidate of layouts) { if (candidate.top <= line) layout = candidate; else break; }
  const chapter = chapters.find(c => c.id === layout.id);
  if (!chapter) return null;
  let block;
  for (const candidate of layout.blocks) { if (candidate.top <= line) block = candidate; else break; }
  const withinBlock = block ? clamp((line - block.top) / Math.max(1, block.height)) : 0;
  return {
    chapterId: chapter.id, blockId: block?.id || '', withinBlock,
    chapterProgress: clamp((line - layout.top) / Math.max(1, layout.height)),
    progress: clamp(scrollTop / Math.max(1, scrollHeight - viewportHeight)),
    source: pdf && !chapter.overview?.pages && chapter.sourcePages.length
      ? pdfFlow(chapters, layouts, chapter, layout, line)
      : sourceAt(chapter, block?.id, withinBlock),
  };
}

export function collectReadingLayout(root) {
  const origin = root.getBoundingClientRect().top - root.scrollTop;
  return [...root.querySelectorAll('[data-note-chapter]')].map(section => {
    const rect = section.getBoundingClientRect();
    const prose = section.querySelector('.note-prose');
    const blocks = [...(prose?.children || [])].map(element => {
      const id = element.getAttribute('data-block-id') || element.querySelector('[data-block-id]')?.getAttribute('data-block-id');
      const box = element.getBoundingClientRect();
      return { id, top: box.top - origin, height: box.height };
    }).filter(b => b.id);
    return { id: section.getAttribute('data-note-chapter'), top: rect.top - origin, height: rect.height, blocks };
  });
}
