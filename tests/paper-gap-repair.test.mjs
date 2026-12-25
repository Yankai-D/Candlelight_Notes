import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfSections, chapterPages } from '../shared/pdf-outline.mjs';
import { paperGaps, unresolvedPaperGaps } from '../shared/paper-gaps.mjs';
import { ensureNotebooks, repairPaperNotebook, regenerateNotebook, selectNotebook, restoreNotebookVersion, commitNotebook } from '../shared/notebooks.mjs';
import { restoreBackup } from '../shared/backup.mjs';
import { prepareDocument, remainingChapters } from '../shared/preparation.mjs';
import { paragraph, textOf } from '../shared/document.mjs';
import { buildMessages } from '../server/harness.mjs';

import { pages, outline, legacy } from './fixtures/merged-paper.mjs';
const titles = section => section.map(s=>s.title);
const numbers = section => section.map(s=>Number.parseInt(s.title)).filter(Number.isFinite);
const body = section => chapterPages(section.sourcePages.map(n=>pages[n-1]),section.sourceSpan).map(p=>p.text).join('');
const restore = document => restoreBackup(JSON.stringify({format:'reading-tree-v1',document}));


test('question headings survive typed and plain extraction and nested questions stay inside the parent',()=>{
  for(const chapters of [outline,pdfSections(pages)]) {
    assert.deepEqual(numbers(chapters),[1,2,3,4,5,6,7,8,9,10]);
    assert.equal(chapters.map(body).join(''),pages.map(p=>p.text).join(''));
    assert.doesNotMatch(body(chapters[2]),/Do We Need/);
    assert.match(body(chapters[3]),/direction of momentum/);
    assert.match(body(chapters[4]),/4\.2\. Do Momentum/);
    assert.doesNotMatch(body(chapters[4]),/5\. Update/);
    assert.equal(body(chapters[6]),'6. Validation\nLonger training.\n');
    assert.match(body(chapters[7]),/Another cause/);
  }
  assert.equal(outline.at(-1).title,'A. Further details for the optimization experiment');
  const text='1. Introduction\nDoes this matter?\n2. A numbered prompt?\nA long line of ordinary text that should not be interpreted as a heading.\n2. Why does this work？\nSome details.\n3. Results\nFindings.';
  assert.deepEqual(titles(pdfSections([{number:1,text}],[],[[12,10,10,10,12,10,12,10]])),['1. Introduction','2. Why does this work？','3. Results']);
});

test('repair only merged ranges, keeping all other work, modes, historical versions and annotations restorable',async()=>{
  const original=legacy();
  original.chapters[2].content.content.push({type:'explanation',attrs:{id:'manual',origin:'user'},content:[paragraph('我的原始纸条')]});
  const before=structuredClone(original);
  assert.deepEqual(paperGaps(original).missing,[3,4,7]);
  assert.equal(ensureNotebooks(original).chapters,original.chapters);
  const next=repairPaperNotebook(original);
  assert.deepEqual(original,before);
  assert.deepEqual(numbers(remainingChapters(next)),[2,3,4,6,7]);
  assert.equal(paperGaps(next),undefined);
  assert.equal(repairPaperNotebook(next),next);
  assert.deepEqual(next.versions[0].chapters,before.chapters);
  const called=[];
  const result=commitNotebook(await prepareDocument({document:next, save:async()=>{}, request:async(doc,id)=>{
    const c=doc.chapters.find(c=>c.id===id);
    const messages=buildMessages({action:'generate',scope:'chapter',chapterId:id,revision:doc.revision,instruction:'按原文讲解',
      document:doc,learning:{mode:'adaptive',template:'guided-v3'}});
    const ctx=JSON.parse(messages[1].content);
    assert.equal(ctx.source.map(s=>s.text).join(''),body(c));
    if (c.title.startsWith('4.')) assert.deepEqual(ctx.chapterBoundary.subsections.map(s=>s.slice(0,3)),['4.1','4.2','4.3']);
    called.push(c);
    return {blocks:[{type:'paragraph',text:'Repaired '+c.title,sourcePages:[c.sourcePages[0]]}]};
  }}));
  assert.deepEqual(numbers(called),[2,3,4,6,7]);
  assert.equal(result.preparation.status,'complete');
  assert.equal(textOf(result.chapters[5].content),'Saved 3');
  const restored=restore(result);
  const old=restoreNotebookVersion(restored,restored.versions[0].chapters);
  assert.match(textOf(old.chapters[2].content),/我的原始纸条/);
  assert.deepEqual(numbers(restore(old).chapters),[1,2,5,6,8,9,10]);
  const other=selectNotebook(original,'adaptive');
  assert.deepEqual(numbers(other.chapters),[1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(restore(other).notebooks.translation.chapters,original.chapters);
  const broken=structuredClone(result);
  broken.versions[0].chapters[2].sourceSpan.end--;
  assert.throws(()=>restore(broken),/章节或原文页码/);
});

test('unused books and full regeneration repair the outline, numbering alone cannot manufacture missing text',()=>{
  assert.deepEqual(numbers(legacy(false).chapters),[1,2,3,4,5,6,7,8,9,10]);
  const regenerated=regenerateNotebook(legacy());
  assert.deepEqual(numbers(restore(regenerated).chapters),[1,2,3,4,5,6,7,8,9,10]);
  const incomplete=structuredClone(legacy());
  incomplete.pages[1].text=incomplete.pages[1].text.replace('3. Do','   Do');
  assert.deepEqual(paperGaps(incomplete).missing,[7]);
  assert.deepEqual(unresolvedPaperGaps(incomplete,paperGaps(incomplete)),[3,4]);
  assert.equal(paperGaps({...incomplete,entryType:'note'}),undefined);
  assert.equal(paperGaps({...incomplete,kind:'text'}),undefined);
});

test('audit the full sequence even if no text offset, usable source or automatic split exists',()=>{
  const check=(...titles)=>unresolvedPaperGaps({kind:'pdf',chapters:titles.map(title=>({title}))});
  assert.deepEqual(check('1. Introduction','2. Model','2.1. Test','Discussion','5. Results','7. End'),[3,4,6]);
  assert.deepEqual(check('第一章 引言','第三章 方法','第六章 讨论'),[2,4,5]);
  assert.deepEqual(check('Chapter 3: Test','Chapter 5: Summary'),[4]);
  assert.deepEqual(check('Chapter II: Test','Chapter IV: Summary'),[3]);
  assert.deepEqual(check('第1章','第999999999999999999章'),[]);
  assert.deepEqual(check('II. Method','IV. Analysis'),[3]);
  assert.deepEqual(check('1 Introduction','1.3 Wrong depth','2 Results','References','8. Citation'),[]);
  assert.deepEqual(check('第 1–3 页','第 7–9 页'),[]);
});

test('a second, bounded pass recovers missed heading styles but never guesses between duplicates',()=>{
  const source = middle => [{number:1,text:'1. Introduction\nText.\n2. Background\nBody.\n'+middle+'\n5. Results\nExperiments.\n6. Discussion\nConclusion.'}];
  const raw=source('3: New Method\nMethod details.\n4 — Ablations\nMeasurements.');
  const result=pdfSections(raw);
  assert.deepEqual(numbers(result),[1,2,3,4,5,6]);
  assert.equal(result.map(c=>chapterPages(raw,c.sourceSpan)[0].text).join(''),raw[0].text);
  const uncertain=pdfSections(source('3: One\n3: Two\n4: Experiment\nBody.'));
  assert.deepEqual(unresolvedPaperGaps({kind:'pdf',chapters:uncertain}),[3,4]);
  assert.deepEqual(numbers(pdfSections(source('3.1 Earlier\n3:1 ratio\n4:2 ratio\n4.1 Later'))),[1,2,5,6]);
  const last=pdfSections([{number:1,text:'1. Introduction\nContext.\n2. Method\nDetails.\n6. Conclusions\nFindings.'}]);
  assert.deepEqual(unresolvedPaperGaps({kind:'pdf',chapters:last}),[3,4,5]);
});
