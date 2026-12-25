import { arxivLink } from '../shared/overview-copy.mjs';
import { createArxivSearch } from './ideal-tree/arxiv.mjs';
import { publicFetch } from './ideal-tree/research.mjs';
import { matchPaper, searchablePaperTitle } from './note-naming.mjs';
import { cleanPaperHeader, paperHeader } from './paper-header.mjs';

const search = createArxivSearch(publicFetch, url=>url);
const key = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

// Author matching stays local. Only title terms go to the public index.
export async function resolveOverviewLink({title,header}, signal, lookup=search) {
  const front = cleanPaperHeader(header);
  const byline = front.split(/(?:^|\n)\s*(?:abstract\b|摘要)/iu,1)[0];
  if (!searchablePaperTitle(title,front,paperHeader(front)) || !key(byline).includes(key(title)) ||
      /confidential|unpublished draft|under review|not for distribution|内部资料|保密/iu.test(front)) return '';
  try {
    const {sources} = await lookup({title},signal);
    const matches = new Set();
    for (const record of sources) {
      const names = record.authors.map(a=>a.trim().split(/\s+/u).at(-1)).filter(n=>key(n).length>=2);
      if (!names.length || !matchPaper(title,record.title,names,byline)) continue;
      const url = arxivLink(record.arxivId);
      if (url) matches.add(url);
    }
    return matches.size === 1 ? [...matches][0] : '';
  } catch { return ''; }
}
