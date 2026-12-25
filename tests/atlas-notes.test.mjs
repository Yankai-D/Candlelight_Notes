import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {AtlasRunner} from '../server/knowledge-atlas/runner.mjs';
import {atlasNote,atlasNoteContent} from '../shared/atlas-notes.mjs';
import {textOf} from '../shared/document.mjs';
import {fixtureAtlas} from './fixtures/knowledge-atlas.mjs';

test('atlas notes persist independently with optimistic concurrency, retry identity, history and original evidence intact',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-notes-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const runner=new AtlasRunner({directory}),job=fixtureAtlas();job.events=[];await runner.store.save(job);
  const note=atlasNote(job,'topic/T1'),original=structuredClone(job.areas),content=structuredClone(note.content);
  content.content[0].content.push({type:'text',text:' 用户修改。'});
  const req={action:'knowledge-atlas',command:'note-save',id:job.id,key:'topic/T1',revision:0,mutationId:randomUUID(),content};
  const first=await runner.command(req);assert.equal(first.note.revision,1);assert.equal((await runner.command(req)).note.revision,1);
  await assert.rejects(runner.command({...req,mutationId:randomUUID()}),/另一处已修改/);
  await assert.rejects(runner.command({...req,content:note.content}),/编号/);
  const reloaded=await new AtlasRunner({directory}).store.read(job.id);
  assert.match(textOf(atlasNote(reloaded,'topic/T1').content),/用户修改/);assert.deepEqual(reloaded.areas,original);assert.equal(reloaded.noteHistory['topic/T1'].length,1);
  assert.equal(atlasNote(reloaded,'topic/T1/detail/0').revision,0);
  await assert.rejects(runner.command({...req,key:'topic/Unknown'}),/不存在/);
  assert.equal((await runner.command({action:'knowledge-atlas',command:'export',id:job.id})).artifact.notes['topic/T1'].revision,1);
});
test('atlas collaboration repairs invalid output, compiles formulas, respects section scope and only proposes changes',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'atlas-notes-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const runner=new AtlasRunner({directory,retryDelay:0}),job=fixtureAtlas();job.events=[];await runner.store.save(job);
  const note=atlasNote(job,'topic/T1');let calls=0;
  const req={action:'knowledge-atlas',command:'note-edit',id:job.id,key:'topic/T1',revision:0,mode:'question',anchorId:note.content.content[0].attrs.id,selection:'相似度',instruction:'用一个小公式解释'};
  const complete=async messages=>{calls++;assert.match(messages[0].content,/统一内容格式/);const input=JSON.parse(messages[1].content);assert.equal(input.selection,'相似度');assert.equal(input.instruction,req.instruction);return calls===1?'invalid':JSON.stringify({title:'**相似与任务**',paragraphs:[String.raw`**结论：**本节的\(s=q^Td\) 比较表示，是否有用还取决于具体问题。`]})};
  const result=await runner.command(req,complete);assert.ok(calls>=2);assert.equal(result.proposal.title,'相似与任务');assert.equal(result.proposal.content.content[0].content[0].marks[0].type,'bold');assert.ok(result.proposal.content.content[0].content.some(n=>n.type==='math'));
  assert.equal((await runner.store.read(job.id)).notes,undefined,'preview is not a save');
  await assert.rejects(runner.command({...req,selection:'不在原文的内容'},complete),/选中文字/);
  await assert.rejects(runner.command({...req,revision:2},complete),/新修改/);
});
test('atlas note storage rejects unsupported structure and unsafe links',()=>{
  for(const content of [
    {type:'doc',content:[{type:'image',attrs:{src:'javascript:alert(1)'}}]},
    {type:'doc',content:[{type:'text',text:'outside paragraph'}]},
    {type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'unsafe',marks:[{type:'link',attrs:{href:'javascript:alert(1)'}}]}]}]},
  ])assert.equal(atlasNoteContent.safeParse(content).success,false);
});
