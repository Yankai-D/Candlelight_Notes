import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pdfSections, chapterPages } from '../shared/pdf-outline.mjs';
import { legacySections, legacyPaperRoute, routePosition } from '../shared/paper-route.mjs';
import { ensureNotebooks, selectNotebook } from '../shared/notebooks.mjs';
import { sourceAt } from '../shared/reading.mjs';
import { paragraph } from '../shared/document.mjs';
import { buildMessages, validateResult, runModel } from '../server/harness.mjs';
import { referenceSource } from '../server/source-references.mjs';
import { restoreBackup } from '../shared/backup.mjs';

const pages = (...texts) => texts.map((text,i)=>({number:i+1,text}));
const titles = sections => sections.map(s=>s.title);
const first = 'A BSTRACT\nAn open problem.\n1   I NTRODUCTION\nThe original objective.';
const second = 'End of introduction.\n2   M ODEL\nA residual shortcut is an identity path.';
const last = '3   R ESULTS\nTesting a residual shortcut on held-out data.';
function book() {
  const chapters = [{ id:'legacy',title:'第 1–3 页',sourcePages:[1,2,3],content:{type:'doc',content:[]},status:'empty' }];
  return {id:'doc',kind:'pdf',filename:'x.pdf',intent:'学习',title:'Example',subtitle:'',pages:pages(first,second,last),
    currentChapter:'legacy',currentPage:1,revision:0,versions:[],createdAt:1,updatedAt:1,chapters};
}
const generate = (document,index=1) => ({ action:'generate',scope:'chapter',chapterId:document.chapters[index].id,
  document,revision:0,instruction:'讲解',learning:{mode:'adaptive',template:'guided-v3'} });
const context = request => JSON.parse(buildMessages(request)[1].content);

test('identify genuine headings, ignore contents, equation numbers, numbered tables, footnotes and smaller subdivisions',()=>{
  const source=pages('Contents\n1 Introduction   2\n2 Method   5\n3 Results   6',
    '1 Introduction\nOpening problem.\n2 CNNs  45%  15%\n2 Footnote with an unrelated claim\n1.1 Background\n(2)',
    '2 Method\nDescription.\n2.1   Analysis\n3 Results\nExperiments.');
  const sections=pdfSections(source,[],[[13,10,10,10],[14,10,10,8,11,10],[14,10,11,14,10]]);
  assert.deepEqual(titles(sections),['开篇','1 Introduction','2 Method','3 Results']);
  const chinese = pdfSections(pages('摘要\n研究的问题。\n第一章 问题背景\n具体背景。\n第二章 实验\n实验设计。'));
  assert.deepEqual(titles(chinese),['摘要','第一章 问题背景','第二章 实验']);
  assert.deepEqual(titles(pdfSections(pages('Abstract\nSummary.\n1\nIntroduction\nBody.\n2\nMethod\nDetails.'))),['Abstract','1 Introduction','2 Method']);
  assert.deepEqual(titles(pdfSections(pages('Abstract\nSummary.\n1\nIntroduction\nBody.\n2\nMethod\nDetails.'),[{page:1,title:'Introduction'}])),['Abstract','Introduction','2 Method']);
  const styled = pages('A Paper\nLoss Landscapes\nA long section that explains the first topic in detail.\nFigure 1\nA short label',
    'Robust Features\nA second section describing the second topic in detail.');
  assert.deepEqual(titles(pdfSections(styled,[],[[20,14,10,14,10],[14,10]])),['Loss Landscapes','Robust Features']);
  const withCrossReferences=pages('1   University of Example\nA BSTRACT\nResearch question.\n1   I NTRODUCTION\nOur results follow from',
    'Appendix A.1. We then apply the construction again and conclude. We\ncompare two cases.\n2   R ESULTS\nAnalysis.');
  assert.deepEqual(titles(pdfSections(withCrossReferences)),['ABSTRACT','1 INTRODUCTION','2 RESULTS']);
});

test('bookmark positions on the same page and a long chapter keep all text and one logical chapter',()=>{
  const source = pages('Scope\nThe problem.\nA different approach\nSetup.', ...Array(9).fill('A long derivation.'),'End of the derivation.\nClosing remarks\nDone.');
  const sections = pdfSections(source,[{page:1,title:'Scope'},{page:1,title:'A different approach'},{page:11,title:'Closing remarks'}]);
  assert.deepEqual(titles(sections),['Scope','A different approach','Closing remarks']);
  assert.equal(sections[1].sourcePages.length,11);
  assert.equal(sections.flatMap(s=>chapterPages(s.sourcePages.map(n=>source[n-1]),s.sourceSpan)).map(p=>p.text).join(''),source.map(p=>p.text).join(''));
  assert.deepEqual(titles(pdfSections(pages(...Array(8).fill('Unstructured material.')))),['正文']);
  assert.deepEqual(titles(pdfSections(pages('Beginning.','','End.'),[{title:'Start',page:1},{title:'Divider',page:2},{title:'End',page:3}])),['Start','End']);
});

test('upgrade never-started editions together, round-trip spans and scope citations within shared pages',()=>{
  const original = book();
  const doc = selectNotebook(ensureNotebooks(original),'translation');
  assert.deepEqual(titles(doc.chapters),['ABSTRACT','1 INTRODUCTION','2 MODEL','3 RESULTS']);
  assert.equal(original.chapters.length,1);
  const restored = restoreBackup(JSON.stringify({format:'reading-tree-v1',document:doc}));
  assert.deepEqual(restored.notebooks.adaptive.chapters.map(c=>c.id),restored.notebooks.translation.chapters.map(c=>c.id));
  const intro=generate(restored);
  assert.deepEqual(referenceSource(intro).map(p=>p.text),['1   I NTRODUCTION\nThe original objective.', 'End of introduction.\n']);
  assert.equal(sourceAt(restored.chapters[1],'').fraction,first.indexOf('1   I')/first.length);
  assert.equal(validateResult(intro,{blocks:[{type:'paragraph',text:'Example',sourcePages:[1],sourceQuote:'An open problem.'}]}).blocks[0].sourceQuote,'');
  assert.match(context(generate(restored,2)).source[0].text,/residual/);
});

test('edited legacy notebooks use real paragraph targets without touching IDs, annotations, history or progress',()=>{
  const doc = book(), c=doc.chapters[0];
  c.status='ready';
  c.content.content=[paragraph('摘要',{sourcePages:[1],sourceQuote:'An open problem.'}),
    {type:'explanation',attrs:{id:'sticky'},content:[paragraph('私人旁注')]},
    paragraph('引言',{sourcePages:[1],sourceQuote:'original objective'}),
    paragraph('方法',{sourcePages:[2],sourceQuote:'residual shortcut'}),
    paragraph('结果',{sourcePages:[3]})];
  doc.versions.push({id:'v',time:1,label:'edit',chapters:structuredClone(doc.chapters)});
  doc.readingAnchor={chapterId:c.id,blockId:c.content.content[2].attrs.id,fraction:0.4};
  const before=structuredClone(doc);
  const current=ensureNotebooks(doc), view=legacyPaperRoute(current,legacySections(current));
  assert.deepEqual(titles(view.route),['ABSTRACT','1 INTRODUCTION','2 MODEL','3 RESULTS']);
  assert.equal(routePosition(view.route,0,c,doc.readingAnchor,0.3).index,1);
  assert.equal(view.route[1].blockId,doc.readingAnchor.blockId);
  assert.equal(view.chapters[0].content,c.content);
  assert.deepEqual(doc,before);
  c.content.content[2].attrs.sourceQuote='';
  const uncertain=legacyPaperRoute(current,legacySections(current));
  assert.equal(uncertain.route[0].title,'ABSTRACT · 1 INTRODUCTION');
  assert.equal(uncertain.route[0].blockId,'');
});

test('long legacy sections retain one stop across editors and preserve individually named chapters',()=>{
  const doc=book();
  doc.pages=pages('1 Introduction\nFirst paragraph.',...Array(5).fill('More information.'),'References\n[1] Book');
  doc.chapters=[doc.chapters[0],{...doc.chapters[0],id:'cont',title:'第 4–6 页',sourcePages:[4,5,6]},
    {...doc.chapters[0],id:'refs',title:'参考文献 · 第 7 页',sourcePages:[7]}];
  const current=ensureNotebooks(doc);
  assert.equal(current.chapters,doc.chapters);
  const view=legacyPaperRoute(current,legacySections(current));
  assert.deepEqual(titles(view.route),['1 Introduction','参考文献 · 第 7 页']);
  assert.deepEqual(routePosition(view.route,1,doc.chapters[1],undefined,0.5),{index:0,progress:0.75});
  assert.equal(routePosition(view.route,2,doc.chapters[2],undefined,0.5).index,1);
});

test('a legacy in-sentence appendix reference shares the preceding route without merging editors',()=>{
  const doc=book(), text='4 Results\nThe claim is proved in\nAppendix A.1. We then compare the estimators.\nNext paragraph.';
  const start=text.indexOf('Appendix'), [original]=doc.chapters;
  doc.pages=pages(text);
  doc.chapters=[
    {...original,title:'4 Results',sourcePages:[1],sourceSpan:{start:0,end:start}},
    {...original,id:'old',title:'Appendix A.1. We then compare the estimators.',sourcePages:[1],sourceSpan:{start,end:text.length}},
  ];
  const saved=structuredClone(doc), view=legacyPaperRoute(doc,legacySections(doc));
  assert.deepEqual(titles(view.route),['4 Results']);
  assert.equal(view.chapters[1].id,'old');
  assert.equal(view.chapters[1].title,'4 Results · 续');
  assert.deepEqual(routePosition(view.route,1,view.chapters[1],null,0.5),{index:0,progress:0.75});
  assert.deepEqual(doc,saved);
  doc.pages=pages(text.replace(' in\n','.\n\n\n'));
  assert.equal(legacySections(doc),undefined);
});

test('a narrative chapter sees the reason for the work, the prior transition and a related earlier idea in one request',async()=>{
  const doc=book();
  doc.pages=pages('Opening.', 'Method.', 'Training.', 'Residual shortcut measurements.', 'PRIVATE FUTURE TEXT.');
  doc.chapters=['Introduction','Model','Training','Results','Conclusion'].map((title,i)=>({
    id:String(i),title,sourcePages:[i+1],status:i===3?'empty':'ready',content:{type:'doc',content:i===3?[]:[
      paragraph(['深度为何导致退化','残差路径的作用','固定训练设置','', 'FUTURE PROSE'][i],{sourceQuote:i===1?'residual shortcut':''}),
      {type:'explanation',content:[paragraph('PRIVATE QUESTION')]},paragraph('USER NOTE',{origin:'user'})]}
  }));
  const request=generate(doc,3);
  let calls=0;
  await runModel({baseUrl:'http://127.0.0.1:1',apiKey:'fixture',model:'fixture'},buildMessages(request),undefined,async(_,options)=>{
    calls++;
    const messages=JSON.parse(options.body).messages, ctx=JSON.parse(messages[1].content);
    assert.equal(ctx.paperThread.opening.text,'深度为何导致退化');
    assert.equal(ctx.paperThread.previous.text,'固定训练设置');
    assert.equal(ctx.paperThread.related.text,'残差路径的作用');
    assert.deepEqual(ctx.paperThread.outline.map(entry=>entry.title),titles(doc.chapters));
    assert.deepEqual(ctx.sourceReferences.allowedIds,[4]);
    assert.doesNotMatch(messages[1].content,/PRIVATE|FUTURE PROSE|USER NOTE/);
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({blocks:[{type:'paragraph',text:'结果。',sourcePages:[4]}]})}}]});
  },{action:'generate'});
  assert.equal(calls,1);
  assert.equal(context({...request,learning:{mode:'translation'}}).paperThread,undefined);
  assert.equal(context({...request,composition:true}).paperThread,undefined);
  assert.equal(JSON.parse(buildMessages(request,{isolatedSource:true})[1].content).paperThread,undefined);
  doc.chapters[2].content.content[0]=paragraph('更新过的训练设置');
  assert.equal(context(request).paperThread.previous.text,'更新过的训练设置');
});
