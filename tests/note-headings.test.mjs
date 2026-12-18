import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterHeading, markdown, normalizeBlocks, sameNoteTitle } from '../shared/document.mjs';
import { printHTML } from '../server/print-document.mjs';
import { buildMessages } from '../server/harness.mjs';
import { createDemo } from '../src/demo.ts';

function section(title, heading) {
  const blocks = normalizeBlocks([{type:'heading',text:heading},{type:'paragraph',text:'An independent explanation.'}]);
  return {id:crypto.randomUUID(), title, sourcePages:[1],content:{type:'doc',content:blocks}};
}
test('compare only complete titles, keeping real subsections, chapter numbers, and different claims', ()=>{
  for (const [a,b] of [['1 INTRODUCTION','引言'],['2. Related Work','相关工作'],['摘要','Abstract'],
    ['3.2 方法','3.2 Methods'],['第 3 章 优化','优化'],['Conclusions','结论'],['REFERENCES','References']])
    assert.ok(sameNoteTitle(a,b),a);
  for (const [a,b] of [['2 Method','2.1 Method'],['Conclusion','Conclusion and future work'],
    ['3 结果','4 结果'],['引言','引言中的问题'],['Chapter 1','Chapter 2']])
    assert.ok(!sameNoteTitle(a,b),a);
});
test('one editable chapter title in the reader, PDF and Markdown with no change to saved blocks',async()=>{
  const chapters=[section('1 Introduction','引言'),section('Analysis','Analysis of evidence'),section('References','References')];
  const doc={title:'Article',subtitle:'Article',intent:'Read',chapters};
  const saved=structuredClone(doc);
  assert.equal(chapterHeading(doc,chapters[0],0).fromBody,true);
  assert.equal(chapterHeading(doc,chapters[1],1).title,'Analysis');
  const html=(await printHTML(doc)).split('<body>')[1];
  const md=markdown(doc);
  for(const text of [html,md]){
    assert.doesNotMatch(text,/1 Introduction/);
    for(const name of ['Article','引言','References','Analysis of evidence']) assert.equal(text.split(name).length,2);
    assert.equal(text.split('An independent explanation.').length,4);
  }
  assert.match(html,/<h2>Analysis<\/h2>/);
  assert.match(md,/^## 引言$/m);
  assert.deepEqual(doc,saved);
  chapters[0].content.content[0].content[0].text='新增观点';
  assert.equal(chapterHeading(doc,chapters[0],0).title,'1 Introduction');
});
test('a chapter named after the article does not need a second cover, and subheadings are preserved',()=>{
  const chapter=section('Example study','Introduction');
  const doc={title:'Example study',chapters:[chapter]};
  assert.equal(markdown(doc).split('Example study').length,2);
  assert.match(markdown(doc),/Introduction/);
  chapter.title='Introduction';
  chapter.content.content[0].type='paragraph';
  assert.equal(chapterHeading(doc,chapter,0).title,'Introduction');
});
test('a bold opening title matching both the cover and the chapter appears once',async()=>{
  const chapter=section('Article','Article');
  chapter.content.content[0].type='paragraph';
  chapter.content.content[0].content[0].marks=[{type:'bold'}];
  const doc={title:'Article',subtitle:'Article',intent:'Read',chapters:[chapter]};
  assert.equal(markdown(doc).split('Article').length,2);
  assert.equal((await printHTML(doc)).split('<body>')[1].split('Article').length,2);
  assert.equal(chapter.content.content.length,2);
});
test('generation instructions retain genuine subheadings and reserve the main heading for the reader',()=>{
  const document=createDemo();
  const messages=buildMessages({document,action:'generate',chapterId:document.chapters[0].id,revision:document.revision,
    instruction:'讲解',scope:'chapter',learning:{mode:'adaptive',template:'guided-v3'}});
  assert.match(messages[0].content,/不在首段或 heading 重复/);
});
