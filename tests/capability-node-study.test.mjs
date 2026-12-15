import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { IdealRunner, publicJob } from '../server/ideal-tree/runner.mjs';
import { nodeStudyInput, runNodeStudy } from '../server/ideal-tree/node-study.mjs';
import { capabilityFixture, capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';
import { taskFitCases } from '../evals/capabilities/task-fit-cases.mjs';
import { taskFitMessages, validateTaskFit } from '../server/ideal-tree/capability-task-fit.mjs';

function jobFixture() {
  const node={id:'N1',title:'理解反馈与目标',kind:'knowledge',parentId:null,body:'理解评分与任务目标的关系。',outcome:'能够解释反馈与真正目标之间的差异。',dependsOn:[],requirementIds:['R1']};
  return {id:randomUUID(),revision:0,status:'complete',stage:'学习路径构建完成',createdAt:Date.now(),input:{goal:'形成可靠的工程判断能力',profile:{background:'CS 本科基础',foundations:[]},library:[]},
    branches:{B1:{branchId:'B1',nodes:[node]}},research:{},sources:[],orientation:[],events:[],issues:[],metrics:{modelCalls:0,completionTokens:0},pathReport:{status:'checked'}};
}
async function setup(t) {
  const directory=await mkdtemp(join(tmpdir(),'candlelight-node-study-'));
  t.after(async()=>{if(dirname(resolve(directory))!==resolve(tmpdir())||!directory.includes('candlelight-node-study-'))throw new Error('Unsafe cleanup');await rm(directory,{recursive:true,force:true});});
  const runner=new IdealRunner({directory}),job=jobFixture();await runner.store.save(job);return {runner,job,directory};
}
const command=(job,extra={})=>({action:'ideal-tree',command:'study',id:job.id,branchId:'B1',nodeId:'N1',requestId:randomUUID(),...extra});
function provider(hook=()=>{},log=[]) {
  const complete=async(messages,task)=>{
    await reserveExecutionCall(task.signal); const ctx=JSON.parse(messages[1].content); log.push(task.stage);task.onRequest?.({});task.onCompletion?.({completionTokens:50});
    const override=await hook(task,ctx);if(override!==undefined)return JSON.stringify(override);
    if(task.stage==='capability-frame')return JSON.stringify(capabilityFixture(ctx).frame);
    if(task.stage==='capability-compose')return JSON.stringify(capabilityFixture(ctx).unit);
    if(task.stage==='capability-review')return JSON.stringify(capabilityReviewFixture(ctx));
    if(['capability-task-fit','capability-consistency'].includes(task.stage))return JSON.stringify({binding:ctx.binding,...(task.stage==='capability-consistency'?{walkthroughs:(ctx.walkthroughTargets||[]).map(c=>({target:c.target,quote:c.text,before:'Fixture.',operation:'Fixture.',after:'Fixture.',matchesClaim:true}))}:{}),checks:ctx.claims.map(c=>({target:c.target,
      status:task.stage==='capability-task-fit'?'sufficient':'consistent',...(task.stage==='capability-task-fit'?{decisionImpact:'Protocol fixture only.'}:{}),reason:'Protocol fixture only.',premise:[],repair:''}))});
    throw new Error('Unexpected fixture stage '+task.stage);
  };complete.identity={model:'offline-fixture',endpoint:'offline'};return complete;
}
const finish=async(runner,job)=>{await runner.studyActive.get(job.id)?.promise;return runner.store.read(job.id);};

test('node study delivers once, reuses saved content, and exposes no raw evidence or checkpoints',async t=>{
  const {runner,job}=await setup(t),log=[],complete=provider(undefined,log),request=command(job);
  await runner.command(request,complete,'fixture');await runner.command(request,complete,'fixture');
  const done=await finish(runner,job);assert.equal(done.studies.B1.N1.status,'ready');assert.equal(done.status,'complete');
  assert.deepEqual(done.branches,job.branches);assert.equal(log.length,5);assert.equal(done.metrics.modelCalls,5);assert.equal(done.metrics.completionTokens,250);
  await runner.command(command(job),complete,'fixture');assert.equal(log.length,5);
  const shown=publicJob(done).studies.B1.N1;assert.ok(shown.unit);for(const field of ['input','draft','fit','candidate','execution','binding'])assert.equal(shown[field],undefined);
  await assert.rejects(runner.command({...request,question:'A changed request'},complete,'fixture'),/请求编号/);
});

test('source selection uses only related read excerpts, preserves local provenance and handles an empty profile',()=>{
  const job=jobFixture();job.input.profile.background='';
  job.sources=[{id:'Slocal',title:'本地摘录',documentId:'local-id',level:'local',text:'Actual excerpt.',extent:'第一页'},
    {id:'Sunrelated',title:'Unrelated private material',url:'https://example.org',level:'body',text:'UNRELATED_PRIVATE_TEXT'}];
  job.research.B1={selections:[{nodeId:'N1',sourceIds:['Slocal'],evidence:[],explanation:'related'}]};
  const input=nodeStudyInput(job,'B1','N1');assert.equal(input.sources.length,1);assert.equal(input.sources[0].url,'candlelight://material/local-id');
  assert.equal(input.scenarioOrigin,'learning-question');assert.ok(!JSON.stringify(input).includes('UNRELATED_PRIVATE_TEXT'));
});

test('replacing a saved study preserves old prose through failure and resumes without recomposing',async t=>{
  const {runner,job}=await setup(t),log=[];let fail=false;
  const complete=provider((task)=>{if(fail&&task.stage==='capability-task-fit')throw Object.assign(new Error('fixture network disconnect'),{code:'MODEL_NETWORK'});},log);
  await runner.command(command(job),complete,'fixture');const first=await finish(runner,job),original=first.studies.B1.N1.unit;
  fail=true;await runner.command(command(job,{refresh:true,question:'Another question'}),complete,'fixture');const failed=await finish(runner,job);
  assert.equal(failed.studies.B1.N1.status,'failed');assert.deepEqual(failed.studies.B1.N1.unit,original);
  const drafts=log.filter(s=>s==='capability-compose').length;fail=false;
  await runner.command(command(job,{question:'Another question'}),complete,'fixture');const resumed=await finish(runner,job);
  assert.equal(resumed.studies.B1.N1.status,'ready');assert.equal(log.filter(s=>s==='capability-compose').length,drafts);
});

test('pause, restart and delete await the writer and never resurrect a deleted tree',async t=>{
  const {runner,job,directory}=await setup(t);let enter;const entered=new Promise(r=>{enter=r});
  const complete=provider(async task=>{if(task.stage==='capability-compose'){enter();await new Promise((_,reject)=>task.signal.addEventListener('abort',()=>reject(task.signal.reason),{once:true}));}});
  await runner.command(command(job),complete,'fixture');await entered;
  await assert.rejects(runner.command({command:'papers',id:job.id,branchId:'B1',nodeId:'N1'},complete,'fixture'),/暂停/);
  await runner.command({command:'pause',id:job.id},complete,'fixture');assert.equal((await runner.store.read(job.id)).studies.B1.N1.status,'paused');
  const restarted=new IdealRunner({directory});const normal=provider();await restarted.command(command(job),normal,'fixture');await finish(restarted,job);
  await restarted.command({command:'delete',id:job.id,confirm:true},normal,'fixture');await assert.rejects(restarted.store.read(job.id),{code:'ENOENT'});
  assert.equal(restarted.studyActive.size,0);
});

test('new provider cannot silently reuse an interrupted draft',async t=>{
  const {runner,job}=await setup(t);const broken=provider(()=>{throw Object.assign(new Error('offline'),{code:'MODEL_NETWORK'});});
  await runner.command(command(job),broken,'fixture');await finish(runner,job);
  const other=provider();other.identity.model='another';
  await assert.rejects(runner.command(command(job),other,'fixture'),/模型已变化/);
  await runner.command(command(job,{refresh:true}),other,'fixture');assert.equal((await finish(runner,job)).studies.B1.N1.status,'ready');
});

test('scope quotations retain their metadata address and never borrow another source',async()=>{
  const s=(await taskFitCases()).find(s=>s.id==='cache-adequate'),ctx=JSON.parse(taskFitMessages(s.input,s.candidate.frame,s.candidate.unit)[1].content);
  const raw={binding:ctx.binding,checks:ctx.claims.map(c=>({target:c.target,status:'sufficient',decisionImpact:'Fixture',reason:'Fixture',premise:[{location:'source.Scase',quote:s.input.sources[0].extent}],repair:''}))};
  const parsed=validateTaskFit(s.input,s.candidate.frame,s.candidate.unit,raw);
  assert.equal(parsed.checks[0].premise[0].location,'source.Scase.extent');assert.equal(raw.checks[0].premise[0].location,'source.Scase');
  raw.checks[0].premise[0].location='source.NotTheSource';assert.throws(()=>validateTaskFit(s.input,s.candidate.frame,s.candidate.unit,raw));
});

test('a repaired answer is not published until its changed facts are rechecked, including after restart',async()=>{
  const input=nodeStudyInput(jobFixture(),'B1','N1'),candidate=capabilityFixture(input);
  const state={input,status:'running',draft:{...candidate,status:'model-reviewed'}};let fail=true,verifications=0,consistency=0;
  const complete=async(messages,stage)=>{
    await reserveExecutionCall();const ctx=JSON.parse(messages[1].content);
    if(stage==='capability-task-fit')return JSON.stringify({binding:ctx.binding,checks:ctx.claims.map(c=>({target:c.target,
      status:c.target==='block.P2'&&!c.text.startsWith('REPAIRED')?'nonanswer':'sufficient',decisionImpact:'Fixture requirement.',reason:'Fixture diagnosis.',
      premise:c.target==='block.P2'&&!c.text.startsWith('REPAIRED')?[{location:'problem',quote:input.problem}]:[],
      repair:c.target==='block.P2'&&!c.text.startsWith('REPAIRED')?'Provide the missing relation.':''}))});
    if(stage==='capability-repair-proposal')return JSON.stringify({binding:ctx.binding,edits:[{target:'block.P2',before:ctx.claims.find(c=>c.target==='block.P2').text,after:'REPAIRED fixture explanation.'}],responses:[{target:'block.P2',disposition:'changed',reason:'Fixture only.'}]});
    if(stage==='capability-repair-verification'){verifications++;return JSON.stringify({binding:ctx.binding,decisions:[{target:'block.P2',status:'resolved',reason:'Fixture only.',evidence:[]}],collateral:[]});}
    assert.equal(stage,'capability-consistency');consistency++;
    if(fail)throw Object.assign(new Error('temporary disconnect'),{code:'MODEL_NETWORK'});
    return JSON.stringify({binding:ctx.binding,walkthroughs:ctx.walkthroughTargets.map(c=>({target:c.target,quote:c.text,before:'Fixture.',operation:'Fixture.',after:'Fixture.',matchesClaim:true})),checks:ctx.claims.map(c=>({target:c.target,status:'consistent',reason:'Fixture only.',premise:[],repair:''}))});
  };complete.identity={model:'offline',endpoint:'offline'};
  await assert.rejects(runNodeStudy({state,complete,save:async()=>{}}),/disconnect/);
  assert.equal(state.unit,undefined);assert.equal(state.consistencyRequired,true);assert.equal(verifications,1);
  const restored=structuredClone(state);fail=false;await runNodeStudy({state:restored,complete,save:async()=>{}});
  assert.equal(restored.status,'ready');assert.equal(consistency,2);assert.equal(verifications,1);assert.ok(restored.unit.blocks[1].text.startsWith('REPAIRED'));
});

test('delete during generation aborts pending output before removing persisted state',async t=>{
  const {runner,job}=await setup(t);let enter;const entered=new Promise(r=>{enter=r});
  const complete=provider(async task=>{enter();await new Promise((_,reject)=>task.signal.addEventListener('abort',()=>reject(task.signal.reason),{once:true}));});
  await runner.command(command(job),complete,'fixture');await entered;
  await runner.command({command:'delete',id:job.id,confirm:true},complete,'fixture');
  assert.equal(runner.studyActive.size,0);await assert.rejects(runner.store.read(job.id),{code:'ENOENT'});
});

test('model-provided dictionary names cannot write inherited object properties',async t=>{
  const {runner,job}=await setup(t);job.branches.constructor={...job.branches.B1,branchId:'constructor'};await runner.store.save(job);
  await runner.command(command(job,{branchId:'constructor'}),provider(),'fixture');const done=await finish(runner,job);
  assert.equal(done.studies.constructor.N1.status,'ready');assert.equal(Object.N1,undefined);
});
