// The reader and server agree on the only text a local, unreviewed index
// may contain. Its links never change the original chapter's PDF boundaries.
function indexBlock(label, numbers) {
  const ranges = [];
  for (const page of numbers) {
    const last = ranges.at(-1);
    if (last && last[1] + 1 === page) last[1] = page;
    else ranges.push([page,page]);
  }
  const range = ranges.map(([a,b]) => a === b ? a : `${a}–${b}`).join('、');
  return {type:'paragraph',sourcePages:numbers,sourceQuote:'',text:`${label}见原文第 ${range} 页。`};
}

export function navigationIndex({ pages, contents = [], contentsLabel } = {}) {
  if (!Array.isArray(pages) || !Array.isArray(contents) || !(pages.length || contents.length)
      || contents.length && !['目录','附录目录'].includes(contentsLabel)) return;
  const blocks = [];
  if (pages.length) blocks.push(indexBlock('参考文献', pages));
  if (contents.length) blocks.push(indexBlock(contentsLabel, contents));
  blocks.sort((a,b) => a.sourcePages[0] - b.sourcePages[0]);
  return { blocks, summary: pages.length ? '参考文献原文索引' : '目录原文索引' };
}

export function verifiedIndexTitle(event, result, chapter) {
  const expected = navigationIndex(event);
  if (!expected || result?.blocks?.length !== expected.blocks.length) return;
  const valid = expected.blocks.every((block,i) => {
    const actual = result.blocks[i];
    return actual?.type === block.type && actual.text === block.text && !actual.sourceQuote &&
      JSON.stringify(actual.sourcePages) === JSON.stringify(block.sourcePages) &&
      block.sourcePages.every((n,j) => chapter.sourcePages.includes(n) && (!j || n > block.sourcePages[j-1]));
  });
  if (!valid) return;
  const {pages,contents,contentsLabel} = event;
  if (!pages.length) return contentsLabel;
  if (contents?.length) return `参考文献与${contentsLabel}`;
  return expected.blocks[0].text.replace('见原文',' · ').replace(/。$/, '');
}
