import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemo } from '../src/demo.ts';
import { prepareDocument } from '../shared/preparation.mjs';
import { applyResult, markdown, textOf } from '../shared/document.mjs';
import { ensureNotebooks, selectNotebook, regenerateNotebook } from '../shared/notebooks.mjs';
import { storedDocumentSchema } from '../shared/backup.mjs';
import { sourceAt } from '../shared/reading.mjs';
import { paperOverview } from '../server/paper-overview.mjs';
import { overviewCase } from '../evals/notes/overview-case.mjs';
import { legacy } from './fixtures/merged-paper.mjs';
import { canMakeOverview, applyOverview, overviewSample, overviewText } from '../shared/paper-overview.mjs';

const title = 'Do We Need Adam? Surprisingly Strong and Sparse Reinforcement Learning with SGD in LLMs';
const content = ['论文的标题直接抛出两个判断。','如何理解更新的稀疏性？','以变量的变化量定义更新。','在相同设置下比较。','这里的结论受实验条件限制。','私人参考文献'];
function empty() {
  const chapters = ['Abstract','Introduction','Methods','Experiments','Discussion','References'].map((title,i) => ({
    id:'part'+i, title, sourcePages:[i+1], status:'empty', content:{ type:'doc', content:[] },
  }));
  const pages = chapters.map((c,i) => ({ number:i+1, text:i ? c.title+'\nEvidence '+i : title+'\nAuthor Name\nAbstract\nSource abstract.' }));
  return ensureNotebooks({ ...createDemo(), id:'test', demo:false, pages, chapters, title:'private-file-name', currentChapter:'part0', currentPage:1 });
}
const request = async (doc,id) => {
  const i = doc.chapters.findIndex(c => c.id === id);
  return { blocks:[{ type:'paragraph', text:content[i], sourcePages:[i+1], sourceQuote:'Evidence '+i }] };
};
const run = (document = empty(), options = {}) => prepareDocument({ document, request, save:async()=>{}, ...options });
const response = { title, paragraphs:[
  {text:'《原题》这篇论文的标题直接抛出两个判断。',refs:[0]},
  {text:'理解这两个判断，需要先分清**更新**与参数本身。',refs:[2,1]},
  {text:'相同设置下的对照能检验判断，结论也受这些条件限制。',refs:[3,4]},
] };
const answer = async () => JSON.stringify(response);

test('a natural ten-paragraph overview opens with the question and copies its verified title once',async()=>{
  const doc=await run(), sample=overviewSample(doc);
  const paragraphs=['训练目标变了，过去有效的做法还值得沿用吗？','先看两种做法赖以生效的条件。','观察本身还不足以作出判断。',
    '作者因此分别去掉两个组件。','对照实验考察了这种改变的后果。','成绩接近时，参数发生的变化却不同。',
    '有两种可能的解释。','第二组实验把它们区分开来。','第一项发现解释了为何原有机制的收益减小。','后一项发现则限制了推论的适用范围。']
    .map((text,i)=>({text,refs:[Math.min(i,4)]}));
  const result=await paperOverview(sample.input,async messages=>{
    assert.match(messages[0].content,/正文从研究背景直接起笔/);
    assert.match(messages[0].content,/禁止公式/);
    return JSON.stringify({title,paragraphs});
  });
  const updated=applyOverview(doc,sample,result);
  const chapter=storedDocumentSchema.parse(updated).chapters[0];
  assert.equal(textOf(chapter.content.content[0]),paragraphs[0].text);
  assert.equal(overviewText(chapter),title+'\n\n'+paragraphs.map(p=>p.text).join('\n\n'));
});

test('a question-led finding keeps its paired observations even when many appendices mention experiments',async()=>{
  const doc=await run();
  const main=doc.chapters[2];
  main.title='2. Which signal still matters?';
  const original=main.content.content[0];
  const passage=(text,i)=>({...original,attrs:{id:'p'+i,sourcePages:[3]},content:[{type:'text',text}]});
  const lines=Array.from({length:24},(_,i)=>'相较于基线，作者指出假设成立的前提，因此观察到不同结果。'.repeat(5)+i);
  lines.splice(12,0,'余弦相似度由 0.738 降至 -0.126，这一对照引出了新的假设。');
  main.content.content=lines.map(passage);
  for(let i=0;i<10;i++) doc.chapters.push({...main,id:'supp'+i,title:String.fromCharCode(65+i)+'. Experimental Details',
    content:{type:'doc',content:lines.map((_,j)=>passage('复查参数设置。'.repeat(25)+j,j))}});
  const {input}=overviewSample(doc);
  const size=rows=>rows.reduce((n,row)=>n+row.text.length,0);
  assert.ok(input.evidence.some(r=>r.section===main.title&&r.text.includes('0.738')&&r.text.includes('-0.126')));
  assert.ok(size(input.evidence.filter(row=>row.order===2))>size(input.evidence.filter(row=>row.order===6))*2);
  assert.ok(size(input.evidence)<=14000);
});

test('recover the neighboring control from a cited page only, never from a similar number or a different page',async()=>{
  const doc=await run();
  const block=doc.chapters[2].content.content[0];
  block.content=[{type:'text',text:'观测值为 0.738，第二种设置则接近零。'}];
  block.attrs.sourceQuote='';
  doc.pages[2].text='The paired results are 0.738 and −0.012 in the control.';
  const row=()=>overviewSample(doc).input.evidence.find(e=>e.order===2);
  assert.match(row().quote,/−0.012/);
  doc.pages[1].text=doc.pages[2].text;
  doc.pages[2].text='10.738 and -0.738 are different numbers.';
  assert.equal(row().quote,'');
  doc.pages[2].text='0.738 '+'other text '.repeat(40)+'0.738';
  assert.equal(row().quote,'');
  doc.chapters[2].sourcePages=[3,4];
  block.attrs.sourcePages=[3,4];
  doc.pages[2].text='Definition and motivation.';
  doc.pages[3].text='Comparison of 0.738 with −0.012.';
  assert.match(row().quote,/−0.012/);
  const {input,bindings}=overviewSample(doc);
  assert.equal(bindings[input.evidence.findIndex(e=>e.order===2)].page,4);
  doc.pages[2].text='Another 0.738 here.';
  assert.equal(row().quote,'');
});

test('repair overview wire math and keep long comparison evidence without requesting a rewrite',async()=>{
  const doc=await run(),sample=overviewSample(doc);
  const key='模型的训练目标不同，因此更新方式也不同。';
  sample.input.evidence[0].text=key;
  sample.input.evidence.push({...sample.input.evidence[3],text:'实验报告有 3.2% 的差距。'});
  sample.bindings.push(sample.bindings[3]);
  const paragraphs=[
    {text:'《原题》'+key+'初始参数 \\(\\theta_0\\) 代表起点。',refs:[1,2]},
    {text:'实验测到 3.2% 的差距。'+('判断的条件取决于模型和数据。'.repeat(22)),refs:[1,2,3,4,5,5]},
    {text:'训练中还要区分变量的尺度。'+('比较的是归一化的更新量，即 \\(\\frac{\\theta_1-\\theta_0}{\\theta_0}\\)。'.repeat(21)),refs:[3,4]},
  ];
  const wire=JSON.stringify({title,paragraphs}).replaceAll('\\\\','\\');
  assert.ok(paragraphs.reduce((n,p)=>n+p.text.length,0)>1400);
  let calls=0;
  const result=await paperOverview(sample.input,async()=>{calls++;return wire});
  assert.equal(calls,1);
  assert.deepEqual(result.paragraphs[1].refs,[1,2,3,4,5]);
  assert.deepEqual(result.paragraphs[0].refs,[1,2]);
  const updated=applyOverview(doc,sample,result);
  assert.equal(storedDocumentSchema.safeParse(updated).success,true);
  assert.equal(updated.chapters[0].content.content.some(p=>p.content.some(n=>n.type==='math')),false);
  assert.match(textOf(updated.chapters[0].content),/初始参数代表起点/);
  await assert.rejects(paperOverview(sample.input,async()=>wire.replace('3.2%','31.2%')),/百分比/);
  await assert.rejects(paperOverview(sample.input,async()=>wire.replace(key,'没有相同表述。')),/后续章节/);
});

test('withhold synthesis when a finished legacy notebook contains recoverable chapter gaps',()=>{
  const doc=legacy();
  doc.preparation.settings={mode:'adaptive'};
  assert.equal(canMakeOverview(doc),false);
});

test('keep a mid-section paired comparison, its definition and limitations in the evidence budget',()=>{
  const {input}=overviewSample(overviewCase());
  const texts=input.evidence.map(row=>row.text);
  assert.ok(texts.some(t=>t.includes('0.01%') && t.includes('10%')));
  assert.ok(texts.some(t=>t.includes('10⁻⁵') && t.includes('非零梯度')));
  assert.ok(texts.some(t=>t.includes('RMSProp')));
  assert.ok(texts.reduce((sum,t)=>sum+t.length,0)<=12200);
});

test('a theoretical argument needs no experiment, a cited sign and exponent must survive synthesis',async()=>{
  const {input}=overviewSample(await run());
  input.evidence[3].section='Proof';
  input.evidence[3].quote='An exponent 10^{-5} and a value of -0.007.';
  const synth=(n,e)=>paperOverview(input,async()=> (await answer()).replace('相同设置','模型误差为'+n+'，阈值为'+e+'，相同设置'));
  const result = await synth('−0.007','10⁻⁵');
  assert.match(result.paragraphs[2].text,/−0\.007，阈值为0\.00001/);
  await assert.rejects(synth('0.007','10⁻⁵'),/百分比/);
  await assert.rejects(synth('-0.007','10⁻⁶'),/百分比/);
});

test('essential math prompts a targeted prose revision and cannot be saved as a formula',async()=>{
  const doc=await run(), sample=overviewSample(doc);
  const bad=structuredClone(response);
  bad.paragraphs[1].text='权重变化满足 \\(y=2x\\)。';
  let attempts=0;
  const result=await paperOverview(sample.input,async messages=>{
    if (!attempts++) return JSON.stringify(bad);
    assert.match(messages.at(-1).content,/第 2 段仍有公式/);
    const good=structuredClone(bad);
    good.paragraphs[1].text='输入翻倍时，输出也翻倍。';
    return JSON.stringify(good);
  });
  assert.equal(attempts,2);
  assert.equal(result.paragraphs[1].text,'输入翻倍时，输出也翻倍。');
  assert.throws(()=>applyOverview(doc,sample,bad),/公式/);
  await assert.rejects(paperOverview(sample.input,async()=>JSON.stringify(bad)),/公式/);
});

test('save immutable first pass before cross-chapter synthesis and keep the source outline intact', async () => {
  const saved = [];
  const original = await run(empty(), {save:async d=>saved.push(d)});
  assert.equal(canMakeOverview(original,true),true);
  assert.equal(saved.slice(0,-1).some(d=>canMakeOverview(d,true)),false);
  const sample = overviewSample(original);
  assert.equal(sample.input.evidence.length,5);
  assert.match(sample.input.abstract,/Source abstract/);
  assert.doesNotMatch(sample.input.abstract,/Author Name/);
  assert.doesNotMatch(sample.input.header,/Source abstract/);
  assert.equal(sample.input.evidence[2].quote,'Evidence 2');
  const result = await paperOverview(sample.input, async messages=>{
    const prompt=JSON.stringify(messages);
    assert.doesNotMatch(prompt, /私人参考文献|private-file-name|workspaceToken/);
    assert.match(prompt, /这里的结论受实验条件限制/);
    return answer();
  });
  const updated = applyOverview(original,sample,result);
  const chapter = updated.chapters[0];
  assert.equal(canMakeOverview(updated),false);
  assert.equal(textOf(original.chapters[0].content),content[0]);
  assert.equal(overviewText(chapter).startsWith(title+'\n\n这篇论文'),true);
  assert.match(markdown(updated),/## 原文速览/);
  assert.deepEqual(updated.chapters.slice(1),original.chapters.slice(1));
  assert.equal(updated.preparation,original.preparation);
  assert.deepEqual(chapter.sourcePages,[1]);
  assert.equal(sourceAt(chapter,chapter.content.content[2].attrs.id).page,4);
  assert.deepEqual(storedDocumentSchema.parse(updated).chapters[0].overview.pages,[1,3,2,4,5]);
  assert.equal(regenerateNotebook(updated).chapters[0].overview,undefined);
  assert.equal(selectNotebook(updated,'translation').chapters[0].overview,undefined);
  const annotated = applyResult(updated,{action:'explain',revision:updated.revision,chapterId:chapter.id,anchorId:chapter.content.content[0].attrs.id},
    {title:'我的问题',paragraphs:['不应出现在帖子里'],sourcePages:[1]});
  assert.equal(overviewText(annotated.chapters[0]),overviewText(chapter));
  assert.throws(()=>applyOverview({...original,revision:original.revision+1},sample,result), /变动/);
});

test('resume completes a missing chapter without rewriting the first pass, edits opt out',async()=>{
  const partial=await run(empty(),{request:async(d,id)=>{if(id==='part3') throw Error('offline'); return request(d,id);}});
  assert.equal(overviewSample(partial),undefined);
  const called=[];
  const done=await run(partial,{request:(d,id)=>{called.push(id);return request(d,id);}});
  assert.deepEqual(called,['part3']);
  assert.ok(canMakeOverview(done,true));
  const changed = applyResult(partial,{action:'style',revision:partial.revision,chapterId:'part0'},
    {edits:[{id:partial.chapters[0].content.content[0].attrs.id,text:'保留我修改的第一段。'}]});
  assert.equal(canMakeOverview(await run(changed),true),false);
});

test('translation, bundles, non-paper templates and first-pass personal annotations are protected',async()=>{
  const doc = await run();
  for(const override of [{entryType:'note'},{storageIssue:{}},{demo:true}]) assert.equal(canMakeOverview({...doc,...override}),false);
  for(const settings of [{mode:'translation'}, ...['structured','exercise'].map(layout=>({mode:'adaptive',writingTemplate:{layout}}))])
    assert.equal(canMakeOverview({...doc,preparation:{...doc.preparation,settings}}),false);
  doc.chapters[0].overview=undefined;
  assert.equal(canMakeOverview(doc,true),false);
  assert.equal(canMakeOverview(doc),true);
  const slip={type:'explanation',content:[{type:'paragraph',content:[{type:'text',text:'私人的额外问题'}]}]};
  const quote={type:'blockquote',content:[doc.chapters[1].content.content[0],slip]};
  doc.chapters[1].content.content=[quote];
  assert.doesNotMatch(JSON.stringify(overviewSample(doc).input),/私人的额外问题/);
  doc.chapters[0].content.content.push(quote);
  assert.doesNotMatch(overviewText(doc.chapters[0]),/私人的额外问题/);
  assert.equal(canMakeOverview(doc),false);
  doc.chapters[0].content.content.pop();
  doc.chapters[0].content.content.push(slip);
  assert.equal(canMakeOverview(doc),false);
});

test('repair missing evidence once, reject unsupported numbers, references and invented titles without altering the saved notebook',async()=>{
  const doc = await run(), before=JSON.stringify(doc);
  const {input}=overviewSample(doc);
  let calls=0;
  await paperOverview(input,async messages=>{
    if (++calls===1) return JSON.stringify({...response,paragraphs:response.paragraphs.map(p=>({...p,refs:[0]}))});
    assert.match(messages.at(-1).content,/后续章节/);
    return answer();
  });
  assert.equal(calls,2);
  for(const invalid of ['bad-json',JSON.stringify({...response,title:'An invented paper title'}),(await answer()).replace('[3,4]','[1234]'),(await answer()).replace('相同设置','准确率提高99%，相同设置')]) {
    let attempts=0;
    await assert.rejects(paperOverview(input,async()=>{attempts++;return invalid;}));
    assert.equal(attempts,2);
  }
  const controller=new AbortController();
  await assert.rejects(paperOverview(input,async()=>{controller.abort();return answer();},controller.signal),{name:'AbortError'});
  assert.equal(JSON.stringify(doc),before);
});

test('long papers allocate space to the last chapter and do not resend all notes',async()=>{
  const doc=await run();
  const extra = Array.from({length:120},(_,i)=>({...structuredClone(doc.chapters[2]),title:'Method '+i}));
  for(const c of extra) c.content.content[0].content[0].text='详细说明。'.repeat(2000);
  doc.chapters.splice(3,0,...extra);
  const {input}=overviewSample(doc);
  assert.equal(new Set(input.evidence.map(b=>b.order)).size,125);
  assert.equal(input.evidence.at(-1).section,'Discussion');
  assert.ok(input.evidence.reduce((n,row)=>n+row.text.length,0)<=14000);
});

test('a short catalogue name cannot displace the full title, and 95% is not evidence for 5%',async()=>{
  const {input}=overviewSample(await run());
  input.originalTitle='Do We Need Adam?';
  input.evidence[3].quote='Accuracy was 95 %.';
  const answerWith = value => async () => (await answer()).replace('相同设置','准确率为'+value+'，相同设置');
  const good=await paperOverview(input,answerWith('95%'));
  assert.equal(good.title,title);
  assert.doesNotMatch(good.paragraphs[0].text,/《/u);
  await assert.rejects(paperOverview(input,answerWith('5%')),/百分比/);
});
