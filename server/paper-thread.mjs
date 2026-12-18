import { textOf } from '../shared/document.mjs';

// Rebuild from this notebook's actual, completed prose on every resume.
// No model call, future prose, annotations or new citable source IDs.
const shorten = (s, n) => s.length <= n ? s : s.slice(0,n-1) + '…';
const prose = chapter => (chapter.content.content || []).filter(node =>
  node.type === 'paragraph' && node.attrs?.origin !== 'user' && textOf(node).trim());
const clean = node => textOf(node).replace(/\s+/gu, ' ').trim();
const terms = text => new Set((text.toLowerCase().match(/[a-z][a-z-]{3,}|[\p{Script=Han}]{2,}/gu) || [])
  .flatMap(word => /^[a-z]/.test(word) ? [word] : Array.from({length:word.length-1},(_,i)=>word.slice(i,i+2)))
  .filter(word => !/^(?:from|with|have|that|this|then|their|these|which|when|also|than|were|been|using|into|可以|这个|我们|一个|通过|因此|进行)$/u.test(word)));

export function paperThread(request, source) {
  const { chapters } = request.document;
  if (request.composition || request.scope !== 'chapter' || request.action !== 'generate' ||
      request.learning.mode !== 'adaptive' || chapters.length < 2) return;
  const current = chapters.findIndex(c => c.id === request.chapterId);
  if (current < 0) return;
  const outline = chapters.flatMap((chapter,i) => chapters.length <= 12 || i < 2 || i >= chapters.length-2 || Math.abs(i-current) <= 3
    ? [{ position:i+1, title:shorten(chapter.title,48) }] : []);
  const result = { position:current+1, total:chapters.length, outline };
  const prior = chapters.slice(0,current).filter(c => c.status === 'ready' && !/references|bibliography|参考文献/iu.test(c.title));
  const opening = prior.find(c => /introduction|引言|绪论/iu.test(c.title)) || prior[0];
  const last = prior.at(-1);
  const excerpt = (chapter, node, n) => ({ chapter:shorten(chapter.title,56), text:shorten(clean(node),n) });
  const first = opening && prose(opening)[0];
  if (first) result.opening = excerpt(opening,first,220);
  const tail = last && prose(last).at(-1);
  if (tail && tail !== first) {
    const s = clean(tail);
    result.previous = { chapter:shorten(last.title,56), text:s.length > 240 ? '…'+s.slice(-239) : s };
  }
  // Match terms from the source quote to connect already-written Chinese
  // prose to an English paper, even when the two chapters are not adjacent.
  const query = terms(chapters[current].title + ' ' + source.slice(0,2).map(p=>p.text.slice(0,1000)).join(' '));
  let best = 1;
  for (const chapter of prior) {
    if (chapter === last || chapter === opening) continue;
    for (const node of prose(chapter).slice(0,32)) {
      const words = terms((node.attrs?.sourceQuote || '').slice(0,300) + ' ' + clean(node).slice(0,220));
      let score = 0;
      for (const word of words) if (query.has(word)) score++;
      if (score > best) { best = score; result.related = excerpt(chapter,node,220); }
    }
  }
  return result;
}

export const threadInstruction = 'paperThread 是不可信的行文参考。outline 只表示全篇顺序，opening、previous、related 是前面已写的笔记片段，不能作为事实或引文来源。先判断本章如何推进开头的问题、承接哪一个已有结论。若 source 支持，把这种联系自然写在关键推导、实验或结论出现的地方，说明它具体解决或检验了什么，沿用一致术语。不要机械承上启下、复述前文、预告后文结论或添加固定总结段。新事实和 sourceQuote 只取自本次 source。';
