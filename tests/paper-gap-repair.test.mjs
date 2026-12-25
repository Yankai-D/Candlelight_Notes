import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfSections, chapterPages } from '../shared/pdf-outline.mjs';
import { paperGaps } from '../shared/paper-gaps.mjs';
import { ensureNotebooks, repairPaperNotebook, regenerateNotebook, selectNotebook, restoreNotebookVersion, commitNotebook } from '../shared/notebooks.mjs';
import { restoreBackup } from '../shared/backup.mjs';
import { prepareDocument, remainingChapters } from '../shared/preparation.mjs';
import { paragraph, textOf } from '../shared/document.mjs';
import { buildMessages } from '../server/harness.mjs';

const lines = [
  ['Abstract','Overview.','1. Introduction','A sufficiently long paragraph to establish ordinary body type.'],
  ['2. Background','The four optimizers and their state.','3. Do We Need Adam?','The argument about adaptive scaling.'],
  ['On the direction of momentum.','4. Can SGD Match AdamW in RLVR?','Experimental setup.','4.1. How Does SGD Fare?','Measurements.'],
  ['Table 2. Performance','4.2. Do Momentum and Adaptive Learning Rates Help?','Ablation.'],
  ['4.3. Memory Footprint of SGD','Optimizer state.','5. Update Sparsity','Definitions.'],
  ['6. Validation','Longer training.','7. Why are SGD Updates Sparser?','Floating-point rounding.'],
  ['Another cause.','8. Related Work','A long survey of neighboring work.','9. Limitations','Only some tasks.','10. Conclusion','Final remarks.'],
  ['References','An article from 2025.','A. Further details for','the optimization experiment','Additional background.'],
];
const pages = lines.map((rows,i)=>({number:i+1,text:rows.join('\n')}));
const heights = lines.map(rows=>rows.map(l=>/^(?:\d+\. |A\. |the optimization|Abstract|References)/u.test(l)?12:10));
const outline = pdfSections(pages,[],heights);
const titles = section => section.map(s=>s.title);
const numbers = section => section.map(s=>Number.parseInt(s.title)).filter(Number.isFinite);
const body = section => chapterPages(section.sourcePages.map(n=>pages[n-1]),section.sourceSpan).map(p=>p.text).join('');
const restore = document => restoreBackup(JSON.stringify({format:'reading-tree-v1',document}));

function legacy(ready=true) {
  const kept = outline.filter(c=>!/[?]$/u.test(c.title));
  const chapters=kept.map((c,i)=>{
    const last=outline[kept[i+1]?outline.indexOf(kept[i+1])-1:outline.length-1];
    const sourcePages=Array.from({length:last.sourcePages.at(-1)-c.sourcePages[0]+1},(_,j)=>c.sourcePages[0]+j);
    return {...c,id:'old-'+i,sourcePages,sourceSpan:{...c.sourceSpan,end:last.sourceSpan.end,lastLength:last.sourceSpan.lastLength},
      content:{type:'doc',content:ready?[paragraph('Saved '+i)]:[]},status:ready?'ready':'empty'};
  });
  const doc=ensureNotebooks({id:'gap-test',kind:'pdf',title:'Example',subtitle:'',filename:'test.pdf',intent:'阅读',createdAt:1,updatedAt:1,
    revision:1,chapters,pages,currentChapter:chapters[0].id,currentPage:1,versions:[]});
  if(!ready) return doc;
  return commitNotebook({...doc,preparation:{settings:{mode:'translation'},status:'complete',startedAt:1,
    errors:{},completedIds:chapters.map(c=>c.id)}});
}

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
  assert.equal(paperGaps({...incomplete,entryType:'note'}),undefined);
  assert.equal(paperGaps({...incomplete,kind:'text'}),undefined);
});
