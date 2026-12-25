import assert from 'node:assert/strict';
import test from 'node:test';
import { overviewText } from '../shared/paper-overview.mjs';
import { arxivLink, localArxivLink, overviewProse } from '../shared/overview-copy.mjs';
import { resolveOverviewLink } from '../server/overview-link.mjs';
import { createArxivSearch } from '../server/ideal-tree/arxiv.mjs';

const title = "Don't Force the Fit: Bounded Log-Likelihood Loss for Enhanced Reasoning in Large Language Models";
const subtitle = 'ICML 2026 Spotlight：'+title;
const p = text => ({type:'paragraph',content:[{type:'text',text}]});
const make = (...blocks) => ({overview:{title,pages:[1,2]},content:{type:'doc',content:blocks}});

test('copy preserves the original venue and punctuation exactly once, with only prose between blank lines',()=>{
  const chapter=make(p(subtitle),p('《'+title+'》这篇论文讨论训练。'),
    {type:'explanation',content:[p('私人的追问。')]},
    {...p('额外的小记。'),attrs:{origin:'user'}},
    p('训练目标改变了。'),p('来源：https://arxiv.org/abs/2201.00220'));
  const before=structuredClone(chapter);
  assert.equal(overviewText(chapter,{subtitle,title:'短名'}),subtitle+'\n\n这篇论文讨论训练。\n\n训练目标改变了。');
  assert.deepEqual(chapter,before);
});

test('import provenance is moved to the last line and an unverified URL cannot override it',()=>{
  const source='来源：https://arxiv.org/pdf/2301.01234v4.pdf?download=1';
  const doc={subtitle:'ICML 2026 Spotlight：Example Article · '+source,naming:{base:{subtitle:source}}};
  const chapter=make(p('开篇。'),p('结论。'));
  chapter.overview.title='Example Article';
  assert.equal(overviewText(chapter,doc,'2301.99999'),
    'ICML 2026 Spotlight：Example Article\n\n开篇。\n\n结论。\n\nhttps://arxiv.org/abs/2301.01234');
  assert.equal(overviewText(chapter,{subtitle:'研究论文'},'https://arxiv.org.evil/abs/2301.01234'),'Example Article\n\n开篇。\n\n结论。');
  assert.equal(overviewText(chapter,{subtitle:'ICML 2026 Spotlight'},'2301.01234'),
    'ICML 2026 Spotlight：Example Article\n\n开篇。\n\n结论。\n\nhttps://arxiv.org/abs/2301.01234');
});

test('extract single first-page arXiv stamps and import ids without harvesting citations',()=>{
  const local=(text,filename)=>localArxivLink({pages:[{text}],filename});
  assert.equal(local('Paper\narXiv:2301.01234v3 [cs.LG] 21 Jan 2023\n'), 'https://arxiv.org/abs/2301.01234');
  assert.equal(local('See arXiv:2301.11111\nReferences\narXiv:2301.01234'),'');
  assert.equal(local('arXiv:2301.11111\narXiv:2301.01234'),'');
  assert.equal(local('Paper','2301.01234v5.pdf'),'https://arxiv.org/abs/2301.01234');
  assert.equal(local('Paper\nhttps://arxiv.org/pdf/2301.01234v3.pdf\nAbstract'),'https://arxiv.org/abs/2301.01234');
  assert.equal(arxivLink('https://arxiv.org/abs/math.GT/0309136v1'),'https://arxiv.org/abs/math.GT/0309136');
  assert.equal(arxivLink('https://arxiv.org/search/?query=2301.01234'),'');
  assert.equal(arxivLink('2313.12345'),'');
});

test('a legacy overview keeps ordinary measurements and explanatory prose without emitting math syntax',()=>{
  const block=p('历史动量 ');
  block.content.push({type:'math',attrs:{latex:'m_{t-1}'}},{type:'text',text:' 与当前梯度近乎正交。'});
  const chapter=make(block,p('差异是 \\(10^{-6}\\)，只影响 0.02%。'),
    p('计算式为 $y=2x$。输入翻倍时，输出也翻倍。'));
  assert.equal(overviewText(chapter),title+'\n\n历史动量与当前梯度近乎正交。\n\n差异是 0.000001，只影响 0.02%。\n\n输入翻倍时，输出也翻倍。');
  assert.equal(overviewProse('这里的数值是 \\(-0.007\\)。'),'这里的数值是 -0.007。');
  for (const text of ['计算 $x^2$。','误差为 x = 1。','改变量为 \\(\\frac{x}{y}\\)。','复杂度 O(n)。','损失满足 a ≤ b。'])
    assert.equal(overviewProse(text),undefined,text);
});

test('only the title is searched, and one matching author and a unique exact title are required',async()=>{
  const title='A Study of Sample Selection';
  const header=title+'\nJ. Chen and K. Sample\nAbstract';
  const input={title,header};
  const good={title,authors:['Jia Chen'],arxivId:'2301.01234v2'};
  const lookup=items=>async query=>{assert.deepEqual(query,{title});return {sources:items}};
  const resolve=items=>resolveOverviewLink(input,undefined,lookup(items));
  assert.equal(await resolve([{...good,title:'A Similar Study'},good]),'https://arxiv.org/abs/2301.01234');
  assert.equal(await resolve([{...good,authors:['F. Li']}]),'');
  assert.equal(await resolve([good,{...good,arxivId:'2312.23456'}]),'');
  assert.equal(await resolveOverviewLink(input,undefined,async()=>{throw Error('offline')}),'');
  let count=0;
  for (const invalid of [{title,header:'Unrelated\nAbstract\n'+title},{title,header:'Confidential\n'+header},{title:'secret@email.example',header}])
    assert.equal(await resolveOverviewLink(invalid,undefined,async()=>{count++;return {sources:[good]}}),'');
  assert.equal(count,0);
});

test('title searches use the official index, with no authors or note text in the request', async()=>{
  let request;
  const search=createArxivSearch(async url=>{request=new URL(url);return {bytes:Buffer.from('<feed/>')}},url=>url);
  await search({title});
  assert.equal(request.origin,'https://export.arxiv.org');
  assert.match(request.searchParams.get('search_query'),/^ti:"\w+"(?: AND ti:"\w+")+$/);
});
