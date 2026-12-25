const chinese = '零一二三四五六七八九';
const roman = ['','I','II','III','IV','V','VI','VII','VIII','IX'];

function ordinal(value) {
  if (/^\d+$/.test(value)) return Number(value);
  if (/^[IVX]+$/.test(value)) {
    const tens = value.match(/^X{0,3}/)[0].length;
    const units = roman.indexOf(value.slice(tens));
    return units < 0 ? 0 : tens * 10 + units;
  }
  const match = /^(?:([一二三])百)?零?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九])?$/.exec(value);
  if (!match) return 0;
  return (match[1] ? chinese.indexOf(match[1])*100 : 0) +
    (match[2] == null ? 0 : chinese.indexOf(match[2] || '一')*10) + (match[3] ? chinese.indexOf(match[3]) : 0);
}

// Only count top-level section numbers. Never infer a chapter from page
// labels, decimal subsection numbers, years or a reference to a numbered item.
export function chapterOrdinal(title) {
  if (typeof title !== 'string') return;
  const text = title.trim().normalize('NFKC');
  const explicit = /^(?:第\s*([一二三四五六七八九十百零]+|\d{1,3})\s*[章篇]|chapter\s+(\d{1,3}|[IVX]{1,5})(?![\p{L}\d]|\.\d))/iu.exec(text);
  if (explicit) return {series:'chapter', value:ordinal((explicit[1] || explicit[2]).toUpperCase())};
  const numeric = /^(\d{1,3}|[IVX]{1,5}|[一二三四五六七八九十百零]+)(?:\s*[.、:–—-]\s*|\s+)(?=[\p{L}“「"(])/u.exec(text);
  if (!numeric) return;
  const value = ordinal(numeric[1]);
  if (value) return {series:/^[IVX]/.test(numeric[1]) ? 'roman' : 'section', value};
}

export function chapterJumps(rows) {
  let previous;
  const gaps = [];
  for (const row of rows) {
    if (/^(?:references|bibliography|appendi(?:x|ces)|参考文献|附录)(?:\s|$|[:：])/iu.test(row.title)) previous = undefined;
    const current = chapterOrdinal(row.title);
    if (!current?.value) continue;
    if (current.series === previous?.series && current.value > previous.value + 1)
      gaps.push({left:previous.row,right:row,series:current.series,first:previous.value+1,last:current.value-1});
    previous = {...current,row};
  }
  return gaps;
}
