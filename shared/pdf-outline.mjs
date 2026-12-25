import limits from './source-limits.json' with { type: 'json' };
import { z } from 'zod';
import { chapterJumps, chapterOrdinal } from './chapter-numbers.mjs';

const offset = z.number().int().nonnegative();
export const sourceSpanSchema = z.object({ start:offset, end:offset, firstLength:offset, lastLength:offset });

// Offsets are measured in the stored PDF.js text, never in a normalized copy.
// Font information is used at import time only.
export function pdfText(items) {
  let text = '', height = 0;
  const lineHeights = [];
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    text += item.str + (item.hasEOL ? '\n' : ' ');
    if (item.str.trim()) height = Math.max(height, Math.round(item.height || 0));
    if (item.hasEOL) { lineHeights.push(height); height = 0; }
  }
  lineHeights.push(height);
  const leading = text.length - text.trimStart().length;
  return { text: text.trim(), heights: lineHeights.slice(text.slice(0, leading).split('\n').length - 1) };
}

const key = s => s.normalize('NFKC').toLowerCase().replace(/[\s.:：、]+/gu, '');
const plain = s => s.replace(/^(?:\d+|[IVX]+|[A-Z])[.、]?\s+/u, '');
const legacy = /^(?:第\s*\d+(?:\s*[-–—]\s*\d+)?\s*页|原文 p\.\d+)(?:\s*—\s*第\s*\d+(?:\s*[-–—]\s*\d+)?\s*页)?$/u;
const named = /^(?:abstract|summary|introduction|background|relatedwork|preliminaries|methods?|methodology|approach|experiments?|evaluation|results|discussion|conclusions?|conclusionsandfuturework|references|bibliography|appendix|appendices|摘要|引言|绪论|研究背景|相关工作|研究方法|方法|实验|实验结果|讨论|结论|总结与展望|参考文献|附录)$/u;
const endMatter = /^(?:references|bibliography|参考文献|appendix|appendices|附录)$/u;
const contents = /^(?:contents|tableofcontents|目录)$/u;
const notHeading = /(?:[.。…·]{3,}\s*\d*|[。；;!?！？,，]|[a-z]\.)$|https?:|arxiv:|[=≤≥∑∫%]|^\d+\s*[:/]/iu;
const question = /[?!？！]$/u;
const numeral = /^(?:(\d{1,3})(?:[.、．]\s*|\s+)|([IVX]{1,5})[.、]?\s+|([一二三四五六七八九十百]+)、\s*|((?:第[一二三四五六七八九十百\d]+[章篇])|(?:Chapter\s+\d+))[\s:：.]*)[\p{L}]/u;
// A cross-reference ("Appendix A.1. We then ...") isn't an appendix heading.
const appendix = /^(?:appendix\s+[A-Z\d]|附录\s*[A-Z\d])(?:[.](?!\d)|[:：、\s]|$)/iu;

function clean(line) {
  // Small caps often arrive as "I NTRODUCTION" or "M ODEL   A RCHITECTURE".
  return line.trim().replace(/\b([A-Z]) (?=[A-Z]{2,}\b)/gu, '$1').replace(/\s+/gu, ' ').slice(0,400);
}

function linesOf(page, heights) {
  const rows = [];
  let index = 0;
  for (const match of page.text.matchAll(/[^\n]*(?:\n|$)/g)) {
    const raw = match[0].trim(), size = heights?.[index++] || 0;
    if (raw) rows.push({ title: clean(raw), offset: match.index, size, length: raw.length,
      spaced: /^(?:\d+|[A-Z])\.?\s{2,}/u.test(raw) });
  }
  return rows;
}

function detect(pages, bookmarks, heights) {
  const sizes = new Map(), repeats = new Map(), byPage = new Map();
  const candidates = [], styles = new Map();
  for (const page of pages) {
    const rows = linesOf(page, heights?.[page.number - 1]);
    const toc = rows.slice(0, 6).some(row => contents.test(key(row.title))) ||
      rows.filter(row => /[.·…]{3,}\s*\d+$/.test(row.title)).length >= 3;
    for (const [i, row] of rows.entries()) {
      if (row.size) sizes.set(row.size, (sizes.get(row.size) || 0) + row.length);
      if (row.length > 180 || (toc && /[.·…\s]\s*\d+$/u.test(row.title))) continue;
      if (i < 2 || i >= rows.length - 2) {
        const k = key(row.title);
        repeats.set(k, (repeats.get(k) || 0) + 1);
      }
      const next = rows[i+1];
      const separated = /^(?:\d{1,3}|[IVX]{1,5})\.?$/u.test(row.title) && next && next.length < 130 &&
        /^\p{L}/u.test(next.title) && (!row.size || row.size === next.size);
      if (row.length > 140 && row.size < 1) continue;
      const title = separated ? row.title + ' ' + next.title : row.title;
      const match = numeral.exec(title);
      const k = key(title);
      // A numbered research question is common in an outline. Keep it as
      // a candidate, still subject to the font, sequence and TOC checks below.
      const punctuated = question.test(title) && !!(match || /^[A-Z]\.\s+\p{Lu}/u.test(title));
      if (notHeading.test(punctuated ? title.slice(0,-1) : title)) continue;
      const styled = !toc && row.size > 0 && !match && row.length >= 3 && row.length <= 75 &&
        /^[\p{Lu}\p{Script=Han}]/u.test(title) && !/^(?:fig(?:ure)?|table|图|表|page|vol\.?)\s*[.\d]/iu.test(title) &&
        !/[,，;；|@]|\s\d+$/u.test(title);
      if (styled) styles.set(row.size, (styles.get(row.size) || 0) + 1);
      if (styled || match || named.test(k) || appendix.test(title) || /^[A-Z]\.?\s+[A-Z]/u.test(title)) {
        candidates.push({ title, page: page.number, offset: row.offset, size: row.size, k, styled, punctuated,
          continuation: rows[i+(separated ? 2 : 1)],
          pairedOffset:separated ? next.offset : undefined,
          number: match?.[1] ? Number(match[1]) : undefined, numbered: !!match, spaced:row.spaced, edge: i < 2 || i >= rows.length - 2 });
      }
    }
    const marks = bookmarks.filter(mark => mark.page === page.number);
    for (const mark of marks) {
      const title = mark.title.trim().replace(/\s+/gu,' ').slice(0,400);
      if (!title || legacy.test(title) || /^\d+$/.test(title)) continue;
      const k = key(title), short = key(plain(title));
      let index = rows.findIndex((row, i) => {
        if (row.length > 400) return false;
        const first = key(row.title);
        return first === k || key(plain(row.title)) === short ||
          (first.length < k.length && k.startsWith(first) && first + key(rows[i+1]?.title || '') === k);
      });
      if (index > 0 && /^(?:\d{1,3}|[IVX]{1,5})\.?$/u.test(rows[index-1].title) &&
          rows[index-1].size === rows[index].size && key(rows[index].title) === short) index--;
      const list = byPage.get(page.number) || [];
      list.push({ title, page: page.number, offset: index < 0 ? 0 : rows[index].offset, matched: index >= 0 });
      byPage.set(page.number, list);
    }
  }
  const bodySize = [...sizes].sort((a,b) => b[1]-a[1])[0]?.[0] || 0;
  const used = new Set(), starts = [];
  let lastNumber = 0, inReferences = false, dotted = false, spaced = false, letter = 65;
  const hasHeadingSize = candidates.some(row => row.number === 1 && row.size > bodySize);
  // A missed heading must not invalidate every later section in a stored
  // text-only outline. Resume on a matching, consecutive pair of numbers.
  const numberedStyle = row => /^\d+\./u.test(row.title) ? 'dot' : row.spaced ? 'space' : '';
  const following = new Set(candidates.filter(row => row.number && numberedStyle(row) &&
    /^[\p{Lu}\p{Script=Han}]/u.test(plain(row.title))).map(row => numberedStyle(row) + row.number));
  const abstract = candidates.find(row => row.page === 1 && /^(abstract|摘要)$/u.test(row.k));
  // Unnumbered section titles must share a distinct, recurring display size.
  // Do not promote every bold subheading in an already numbered paper.
  const displaySize = !bookmarks.length && !candidates.some(r => r.numbered && r.size >= bodySize) &&
    Math.max(0,...[...styles].filter(([size,n]) => n >= 2 && size >= 1.15 * bodySize).map(([size])=>size));
  let paired;
  for (const row of candidates) {
    const { title, page, k, number } = row;
    if (paired?.page === page && paired.pairedOffset === row.offset) continue;
    // Numbered author affiliations above an abstract must not consume the
    // introduction's section number, even in stored text without font sizes.
    if (page===1 && abstract && row.offset < abstract.offset && number) continue;
    if (used.has(k) || row.edge && repeats.get(k) >= 3) continue;
    const larger = row.size > bodySize;
    if (row.punctuated && row.size && !larger && !named.test(key(plain(title).slice(0,-1))) &&
        !(number === lastNumber + 1 && lastNumber && (dotted || spaced) && row.size === bodySize && !hasHeadingSize)) continue;
    const explicit = named.test(k) || appendix.test(title) || /^(?:第.+[章篇]|Chapter\s+\d+)/u.test(title) ||
      row.styled && row.size === displaySize && !inReferences;
    const lettered = lastNumber && title.charCodeAt(0) === letter && (larger || !bodySize && (inReferences || row.spaced)) &&
      !/^[A-Z](?:\s+[A-Z](?:\+[A-Z])?){3,}$/u.test(title) &&
      /^[A-Z]\.?\s+[A-Z]/u.test(title) && !/[,;]|\b(?:19|20)\d\d\b|\.\s/.test(title.slice(2));
    if (!explicit && !row.numbered && !lettered) continue;
    const resumes = number && lastNumber && number > lastNumber+1 && (
      (dotted || spaced) && numberedStyle(row) === (dotted ? 'dot' : 'space') &&
        following.has(numberedStyle(row) + (number+1)) ||
      // The last section has no following number to vouch for it. A matching
      // display heading or an unmistakable closing title is enough to audit it.
      (larger && hasHeadingSize && row.size === starts.find(s=>s.number===1)?.size ||
        /^(?:conclusions?|discussion|results|结论|讨论|结果)$/u.test(key(plain(title))) && (!row.size || larger)));
    if (number !== undefined && (number <= lastNumber || number > lastNumber + 3 && !resumes)) continue;
    if (number && !explicit && !larger && (hasHeadingSize || (dotted && !/^\d+\./.test(title)) || (spaced && !row.spaced))) continue;
    if (!explicit && !lettered && !larger && !named.test(key(plain(title))) &&
        (row.size && row.size < bodySize || title.length > 85 || !/^[\p{Lu}\p{Script=Han}]/u.test(plain(title)) ||
         number && number !== lastNumber + 1 && !resumes)) continue;
    if (inReferences && !lettered && !appendix.test(title) && !/^(?:append|附录)/u.test(key(plain(title))) && !larger) continue;
    if (number === 1) { dotted = /^1\./.test(title); spaced = row.spaced; }
    if (number) lastNumber = number;
    if (lettered) letter++;
    if (endMatter.test(k)) inReferences = /^(?:references|bibliography|参考文献)$/u.test(k);
    if (appendix.test(title)) inReferences = false;
    used.add(k);
    paired = row;
    const marks = byPage.get(page);
    if (marks?.some(mark => mark.matched && mark.offset === row.offset)) continue;
    // A display heading may wrap inside a narrow column. Do not merge a
    // following heading, caption, or a regular line of paragraph text.
    const tail = row.continuation;
    if ((row.numbered || lettered) && larger && tail?.size === row.size && !row.punctuated &&
        tail.length <= 100 && !/^(?:\d|[A-Z]\.\s|Figure\b|Table\b)/u.test(tail.title) &&
        !named.test(key(tail.title)) && !notHeading.test(tail.title.replace(question,'')) &&
        !numeral.test(tail.title) && !appendix.test(tail.title))
      starts.push({...row,title: title + ' ' + tail.title});
    else starts.push(row);
  }
  for (const marks of byPage.values()) {
    for (const mark of marks) {
      if (!mark.matched && (marks.some(other => other.matched) || starts.some(row => row.page === mark.page))) continue;
      starts.push(mark);
    }
  }
  return starts.sort((a,b) => a.page-b.page || a.offset-b.offset)
    .filter((start, i, all) => !i || start.page !== all[i-1].page || start.offset !== all[i-1].offset)
    .filter((start, i, all) => {
      const next = all[i+1];
      if (!next || next.page !== start.page || !/^(?:appendix|appendices|附录)$/u.test(key(start.title))) return true;
      return key(pages[start.page-1].text.slice(start.offset,next.offset)) !== key(start.title);
    });
}

// Second pass: inspect the text *between* known headings, independently of
// the first pass's typography and punctuation rules. Only a unique, ordered
// sequence is safe to promote. Ambiguous gaps stay visible in the reader.
/** @param {Array<{title:string,page:number,offset:number,size?:number}>} starts */
function recoverNumberedStarts(starts, pages, heights) {
  const found = [];
  for (const {left,right,first,last,series} of chapterJumps(starts)) {
    if (last-first+1 > limits.maxChapters) continue;
    const candidates = new Map();
    const headingSize = Math.min(left.size || 0,right.size || 0);
    for (let page=left.page;page<=right.page;page++) {
      const rows=linesOf(pages[page-1],heights[page-1]);
      if (rows.slice(0,6).some(r=>contents.test(key(r.title)))) continue;
      for (const [i,row] of rows.entries()) {
        if ((page===left.page && row.offset<=left.offset) || (page===right.page && row.offset>=right.offset)) continue;
        if (row.length>160 || (row.size && row.size<headingSize*0.78)) continue;
        let title=row.title;
        const next=rows[i+1];
        if (/^(?:\d{1,3}|[IVX]{1,5})[.:：]?$/.test(title) && next && next.length<125 &&
            (!row.size || row.size===next.size) && !(page===right.page && next.offset>=right.offset))
          title+=' '+next.title;
        const match=chapterOrdinal(title);
        if (match?.series!==series || match.value<first || match.value>last) continue;
        const body=title.replace(/^(?:\d{1,3}|[IVX]{1,5})\s*[.、．:：–—-]?\s*/u,'');
        if (notHeading.test(body.replace(question,'')) || /(?:\.{2,}|…|\s{2,})\s*\d+$/.test(title) ||
            /^(?:figure|table|eq(?:uation)?|page|图|表)\s*[.\d]/iu.test(body) ||
            /\b\d+\.\d+\s+\d+/.test(title) || /^\d+\s+[a-z]/.test(title) && !(headingSize && row.size>=headingSize)) continue;
        const entries=candidates.get(match.value) || [];
        entries.push({title,page,offset:row.offset,size:row.size});
        candidates.set(match.value,entries);
      }
    }
    let expected=first;
    const recovered=[];
    for (const [value,entries] of candidates) {
      if (value!==expected || entries.length!==1) break;
      recovered.push(entries[0]); expected++;
    }
    if (expected===last+1 && starts.length+found.length+recovered.length<=limits.maxChapters)
      found.push(...recovered);
  }
  if (!found.length) return starts;
  return [...starts,...found].sort((a,b)=>a.page-b.page || a.offset-b.offset)
    .filter((s,i,all)=>!i || s.page!==all[i-1].page || s.offset!==all[i-1].offset);
}

export function pdfSections(pages, bookmarks = [], heights = []) {
  if (!pages.length) return [];
  const starts = recoverNumberedStarts(detect(pages, bookmarks, heights),pages,heights).filter((start,i,all) => {
    // A bookmark can point to a blank divider or image-only page. Keep the
    // original pages without creating a writing task with no readable source.
    if (pages[start.page-1].text.trim()) return true;
    const next = all[i+1];
    return pages.slice(start.page-1, next ? next.page-1 : pages.length).some(p=>p.text.trim());
  });
  if (!starts.length) {
    // Untitled prose has no recoverable TOC. Keep adjacent pages together,
    // leaving the model's smaller writing windows to the generation harness.
    let size = 0;
    for (const page of pages) {
      if (!starts.length || size >= 48000 && page.text.trim()) {
        starts.push({ title: starts.length ? '正文 · ' + (starts.length+1) : '正文', page: page.number, offset: 0 });
        size = 0;
      }
      size += page.text.length;
    }
  }
  if (starts[0].page > 1 && pages.slice(0,starts[0].page-1).some(p=>p.text.trim())) starts.unshift({ title:'开篇', page:1, offset:0 });
  else { starts[0].page = 1; starts[0].offset = 0; }
  // Coalesce before computing spans so the last half of a shared page is
  // never dropped when the storage limit is reached.
  const stride = Math.ceil(starts.length / limits.maxChapters);
  const chosen = starts.filter((_, i) => i % stride === 0);
  return chosen.map((start,i) => {
    const next = chosen[i+1];
    const last = next ? next.page - (next.offset ? 0 : 1) : pages.length;
    const end = next?.offset || pages[last-1].text.length;
    const sourcePages = Array.from({ length:last-start.page+1 }, (_,j) => start.page+j);
    return { title:start.title, sourcePages, sourceSpan:{ start:start.offset, end,
      firstLength:pages[start.page-1].text.length, lastLength:pages[last-1].text.length } };
  });
}

export function chapterPages(pages, span) {
  if (!span || !pages.length || pages[0].text.length !== span.firstLength || pages.at(-1).text.length !== span.lastLength ||
      span.start > span.firstLength || span.end > span.lastLength || pages.length === 1 && span.start >= span.end) return pages;
  return pages.map((page,i) => ({...page, text:page.text.slice(i ? 0 : span.start, i === pages.length-1 ? span.end : undefined)}));
}

export const pageTitle = chapter => legacy.test(chapter.title);
export const hasPageTitles = document => document?.kind === 'pdf' && !document.entryType &&
  document.chapters.some(pageTitle);
