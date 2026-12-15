import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AtlasRunner } from '../server/knowledge-atlas/runner.mjs';
import { ATLAS_WRITING_POLICY, validateAtlasPlan, validateAtlasArea, validateAtlasMap, validateAtlasReview, publicAtlas, atlasAreaSchema, atlasTopicSchema, atlasMapSchema, atlasPlanSchema, atlasReviewSchema } from '../shared/knowledge-atlas.mjs';
import { atlasMessages,atlasOutputExample } from '../server/knowledge-atlas/prompts.mjs';
import { input,plan,sources,areaContent,map,block,checkedPlan } from './fixtures/knowledge-atlas.mjs';
import { validateReadings,separateChallenges,atlasDraftTopic,atlasDraftAreaSchema } from '../shared/knowledge-atlas.mjs';

const create=()=>({action:'knowledge-atlas',command:'create',requestId:randomUUID(),input});
const cmd=(command,id,extra={})=>({action:'knowledge-atlas',command,id,...extra});
const tools=log=>({search:async q=>{log?.push({tool:'search',q});return {sources:structuredClone(sources),problems:[]}},read:async()=>sources[0],asset:async()=>({filename:'source.txt',data:Buffer.from('Synthetic source').toString('base64'),url:sources[0].url})});
function provider(log=[],hook){return async(messages,task)=>{
  const c=JSON.parse(messages[1].content),stage=task.stage;log.push({stage,c});
  if(stage==='atlas-revise'&&c.target==='topic')c.current=atlasDraftTopic(c.current);
  const custom=await hook?.(stage,c);
  const coverage=()=>c.reviewTargets.filter(t=>t.target==='topic').flatMap(t=>(t.criteria||t.teaching.mustExplain).map((_,criterion)=>({id:t.id,criterion,status:'explained',paragraphs:['summary/0'],reason:'预设模拟审查仅验证协议，不代表这段文字已通过真实教学质量评估。'})));
  if(custom!==undefined)return JSON.stringify(stage==='atlas-review'&&c.writingPolicy?{coverage:coverage(),...custom}:custom);
  task.onCompletion?.({completionTokens:32});
  if(stage==='atlas-plan')return JSON.stringify(plan);
  if(stage==='atlas-structure')return JSON.stringify(c.writingPolicy===ATLAS_WRITING_POLICY?checkedPlan():plan);
  if(stage==='atlas-reading')return JSON.stringify({readings:c.cases.map(t=>({id:t.id,status:'supported',passage:1,answer:'仅为测试预设的回答。',reason:'仅用于验证数据隔离和执行。'}))});
  if(stage==='atlas-reading-check')return JSON.stringify(Object.fromEntries(c.cases.map(t=>[t.id,{answer:'correct',conclusion:t.answer,reference:t.expected,difference:'模拟等价回答'}])));
  if(stage==='atlas-reading-basis')return JSON.stringify(Object.fromEntries(c.cases.map(t=>[t.id,{...(t.compare?{pairs:[]}:{}),passage:1,kind:'operation',basis:t.paragraphs[0].text,step:t.paragraphs[0].text}])));
  if(stage==='atlas-transfer-diagnose')return JSON.stringify(Object.fromEntries(c.cases.map(t=>[t.id,{quote:t.answer,reason:'不能区分错因',method:'other',kind:'uncertain'}])));
  if(stage==='atlas-synthesize')return JSON.stringify(areaContent(c.area.id,c.sources.flatMap(s=>s.excerpts.slice(0,1).map(e=>({sourceId:s.id,excerptId:e.id})))));
  if(stage==='atlas-map')return JSON.stringify(map);
  if(stage==='atlas-review')return JSON.stringify({summary:'模拟审查仅验证执行路径。',issues:[],...(c.writingPolicy?{coverage:coverage()}: {})});
  throw new Error(`Unexpected stage ${stage}`);
}}
async function setup(opts={}){const directory=await mkdtemp(join(tmpdir(),'atlas-test-'));return {directory,runner:new AtlasRunner({directory,tools:tools(),retryDelay:1,...opts})}}
async function finish(runner,id){await runner.active.get(id)?.promise;return runner.store.read(id)}

test('machine-generated output examples satisfy their contracts and parser failures retain actionable positions',()=>{
  for(const [stage,schema] of [['plan',atlasPlanSchema],['structure',atlasPlanSchema],['synthesize',atlasAreaSchema],['map',atlasMapSchema],['review',atlasReviewSchema],['revise',atlasTopicSchema]]){
    const example=atlasOutputExample(stage),wire=JSON.stringify(example);
    schema.parse(JSON.parse(wire));assert.ok(atlasMessages(stage,{})[0].content.includes(wire));assert.ok(atlasMessages(stage,{})[0].content.includes('JSON Schema'));
  }
  const wire=JSON.stringify(areaContent('A1'));
  assert.throws(()=>validateAtlasArea(plan,'A1',[],wire.slice(0,-2)),e=>e instanceof SyntaxError&&/position|end|line/.test(e.message)&&JSON.parse(e.details).unclosedContainers.length>0);
  const wrong=areaContent('A1');wrong.topics[0].summary='text';
  assert.throws(()=>validateAtlasArea(plan,'A1',[],wrong),e=>e.issues.some(i=>i.path.join('.')==='topics.0.summary'));
});

test('independent content pipeline reads evidence before synthesis, delivers every leaf, and makes browsing call-free',async()=>{
  const log=[],{runner}=await setup({tools:tools(log)}),complete=provider(log),request=create();
  const {atlas}=await runner.command(request,complete,'fixture'),job=await finish(runner,atlas.id);
  assert.equal(job.status,'complete',job.error);assert.equal(Object.values(job.areas).flatMap(a=>a.topics).length,3);
  assert.ok(log.findIndex(c=>c.tool==='search')<log.findIndex(c=>c.stage==='atlas-synthesize'));
  assert.deepEqual(log.filter(c=>c.stage).map(c=>c.stage),['atlas-plan','atlas-structure','atlas-synthesize','atlas-synthesize','atlas-map','atlas-reading','atlas-reading-check','atlas-reading-basis','atlas-review']);
  assert.ok(log.find(c=>c.stage==='atlas-synthesize').c.sources.length===2);
  const calls=job.metrics.modelCalls;
  assert.equal((await runner.command(request,complete,'fixture')).atlas.id,job.id);
  await runner.command(cmd('get',job.id),complete,'fixture');await runner.command(cmd('resume',job.id),complete,'fixture');
  assert.equal((await runner.store.read(job.id)).metrics.modelCalls,calls);
  const published=publicAtlas(job);assert.equal(published.execution,undefined);assert.equal(published.input,undefined);assert.ok(published.sources.every(s=>!s.text&&!s.asset));
  assert.ok(published.evidence.flatMap(s=>s.excerpts).some(e=>e.quote===sources[0].text));
  assert.ok(published.areas.A1.topics[0].summary[0].evidence.length===2);
  assert.equal(published.areas.A1.topics[0].parentId,undefined,'knowledge leaves are not task folders');
  await assert.rejects(runner.command({...request,input:{...input,goal:'another goal'}},complete,'fixture'),/请求编号/);
});

test('a malformed reply is repaired in the same operation with exact syntax diagnostics, without repeating accepted areas',async()=>{
  const {runner}=await setup(),log=[],base=provider(log);let malformed=false,sawLocation=false;
  const complete=async(messages,task)=>{
    const context=JSON.parse(messages[1].content);
    if(task.stage==='atlas-synthesize'&&context.area.id==='A2'){
      if(!malformed){malformed=true;return JSON.stringify(areaContent('A2')).slice(0,-2);}
      sawLocation=messages.some(m=>m.content.includes('unclosedContainers')&&m.content.includes('structuralOutline'));
    }
    return base(messages,task);
  };
  const {atlas}=await runner.command(create(),complete,'fixture'),job=await finish(runner,atlas.id);
  assert.equal(job.status,'complete',job.error);assert.equal(sawLocation,true);
  assert.equal(log.filter(c=>c.stage==='atlas-synthesize'&&c.c.area.id==='A1').length,1);
  assert.equal(Object.keys(job.areas).length,2);assert.equal(job.metrics.repairs,1);
});

test('planning rejects duplicate questions; evidence and prose validators reject fabricated references without accepting a citation as proof',()=>{
  const bad=structuredClone(plan);bad.areas[0].topics[1].question=bad.areas[0].topics[0].question;
  assert.throws(()=>validateAtlasPlan(bad),/重复/);
  const area=areaContent('A1');area.topics[0].summary[0].evidence=[{sourceId:'invented',excerptId:'E1'}];
  assert.throws(()=>validateAtlasArea(plan,'A1',[],area),/未读取/);
  area.topics[0].summary[0].evidence=[];area.topics[0].summary[0].basis='source';assert.throws(()=>validateAtlasArea(plan,'A1',[],area),/真实摘录/);
  area.topics[0].summary[0].basis='synthesis';area.topics[0].details[0].blocks=area.topics[0].summary;assert.throws(()=>validateAtlasArea(plan,'A1',[],area),/重复/);
  const invalidMap=structuredClone(map);invalidMap.relations[0].to='missing';assert.throws(()=>validateAtlasMap({plan},[],invalidMap),/现有对象/);
  assert.ok(atlasMessages('synthesize',{})[0].content.includes('不是文章翻译'));
});

test('restarting after a failed area preserves accepted sources and prose without paying for them again',async()=>{
  const {runner,directory}=await setup(),log=[];
  const {atlas}=await runner.command(create(),provider(log,(stage,c)=>{if(stage==='atlas-synthesize'&&c.area.id==='A2')throw new Error('fixture connection unavailable')}),'fixture');
  const failed=await finish(runner,atlas.id);assert.equal(failed.status,'failed');assert.ok(failed.areas.A1);assert.ok(failed.research.A2);
  const resumedLog=[],next=new AtlasRunner({directory,tools:tools(resumedLog)});
  await next.command(cmd('resume',atlas.id),provider(resumedLog),'fixture');const ready=await finish(next,atlas.id);
  assert.equal(ready.status,'complete',ready.error);assert.deepEqual(ready.areas.A1,failed.areas.A1);
  assert.deepEqual(resumedLog.filter(c=>c.stage).map(c=>c.stage),['atlas-synthesize','atlas-map','atlas-reading','atlas-reading-check','atlas-reading-basis','atlas-review']);assert.ok(!resumedLog.some(c=>c.tool));
});

test('content review repairs only the actual flawed topic and rechecks its connection with the overall explanation',async()=>{
  const {runner}=await setup(),log=[];let reviewCount=0;
  const issue={target:'topic',id:'T1',quote:'相似度衡量表示空间中的接近程度',severity:'important',problem:'应该说明比较条件的影响。',repair:'在原解释里补充同一表示条件的前提。'};
  const complete=provider(log,(stage,c)=>{
    if(stage==='atlas-review'&&reviewCount++===0)return {summary:'当前概括有一个可定位的解释缺口。',issues:[issue]};
    if(stage==='atlas-revise'){const revised=structuredClone(c.current);revised.summary[0].text+='比较时还应保持表示方法一致。';return {edits:[{anchor:c.targets[0].anchor,replacement:revised.summary}]};}
  });
  const {atlas}=await runner.command(create(),complete,'fixture'),job=await finish(runner,atlas.id);
  assert.equal(job.status,'complete',job.error);assert.equal(job.review.issues.length,0);
  assert.equal(log.filter(c=>c.stage==='atlas-synthesize').length,2);assert.equal(log.filter(c=>c.stage==='atlas-revise').length,1);
  assert.deepEqual(log.filter(c=>c.stage==='atlas-review').at(-1).c.scope,['topic/T1','map/overview']);
  const recheck=log.filter(c=>c.stage==='atlas-review').at(-1).c;
  assert.deepEqual(recheck.reviewTargets.map(t=>`${t.target}/${t.id}`),['map/overview','topic/T1']);
  assert.ok(recheck.referenceContext.areas.some(a=>a.areaId==='A2'),'unchanged prose is reference context, not another review target');
  assert.equal(recheck.previousIssues,undefined,'a fresh review cannot simply echo a stale verdict');
  assert.match(job.areas.A1.topics[0].summary[0].text,/保持表示/);
  assert.equal(job.areas.A1.topics[1].summary[0].text,areaContent('A1').topics[1].summary[0].text);
  assert.throws(()=>validateAtlasReview(job,{summary:'bad',issues:[{...issue,quote:'正文中没有这句话'}]}),/实际原话/);
  assert.throws(()=>validateAtlasReview(job,{summary:'bad',issues:[issue]},['map/overview']),/只能检查/);
});

test('no-progress revisions preserve prose and disagreements; they do not spin indefinitely or erase the reader result',async()=>{
  const {runner}=await setup(),log=[];
  const {atlas}=await runner.command(create(),provider(log,(stage,c)=>{
    if(stage==='atlas-review')return {summary:'模型意见尚有分歧。',issues:[{target:'topic',id:'T1',quote:'相似度衡量表示空间中的接近程度',severity:'important',problem:'需要更具体地说明这句话。',repair:'请调整本段表述。'}]};
    if(stage==='atlas-revise')return {edits:[]};
  }),'fixture');const job=await finish(runner,atlas.id);
  assert.equal(job.status,'complete');assert.equal(job.repair.noProgress,true);assert.equal(job.review.issues.length,1);
  assert.equal(log.filter(c=>c.stage==='atlas-revise').length,1);assert.equal(job.repair.pending,undefined);
});

test('pause/delete wait for writers; rebuilding is an explicit independent edition',async()=>{
  const {runner}=await setup(),req=create();let called;
  const started=new Promise(r=>called=r);
  const complete=async(_messages,task)=>{called();return new Promise((_,reject)=>task.signal.addEventListener('abort',()=>reject(task.signal.reason),{once:true}))};
  const {atlas}=await runner.command(req,complete,'fixture');await started;
  await runner.command(cmd('pause',atlas.id),complete,'fixture');assert.equal((await runner.store.read(atlas.id)).status,'paused');
  await runner.command(cmd('resume',atlas.id),provider(),'fixture');const ready=await finish(runner,atlas.id);
  const rebuilt=await runner.command(cmd('rebuild',atlas.id,{revision:ready.revision,requestId:randomUUID(),feedback:'解释更精炼'}),provider(),'fixture');
  await finish(runner,rebuilt.atlas.id);assert.notEqual(rebuilt.atlas.id,atlas.id);assert.equal(rebuilt.atlas.edition,2);
  assert.deepEqual((await runner.store.read(atlas.id)).areas,ready.areas);
  await runner.command(cmd('delete',rebuilt.atlas.id,{confirm:true}),provider(),'fixture');await assert.rejects(readFile(runner.store.path(rebuilt.atlas.id)),{code:'ENOENT'});
  assert.equal((await runner.command({action:'knowledge-atlas',command:'list'},provider(),'fixture')).atlases.length,1);
});

test('explanation review reads expanded prose, requires traceable coverage and routes reported gaps into local revision',async()=>{
  const {runner}=await setup(),log=[];let first=true;
  const issue={target:'topic',id:'T1',quote:'相似度衡量表示空间中的接近程度',severity:'important',problem:'正文只报出关系，没有走过实际比较过程。',repair:'补上一个具体查询与两个候选的对照，说明中间判断。'};
  const complete=provider(log,(stage,c)=>{
    if(stage==='atlas-review'&&first){first=false;const coverage=c.reviewTargets.filter(t=>t.target==='topic').flatMap(t=>t.criteria.map((_,criterion)=>({id:t.id,criterion,status:t.id==='T1'&&criterion===0?'gap':'explained',paragraphs:['summary/0'],reason:'预设故障：缺少理解所需的中间过程。'})));return {summary:'模拟识别一个解释缺口。',issues:[issue],coverage};}
    if(stage==='atlas-revise'){assert.equal(c.targets[0].requests[0].repair,issue.repair);assert.equal(c.understandingGaps[0].question,plan.areas[0].topics[0].teaching.mustExplain[0]);return {edits:[{anchor:c.targets[0].anchor,replacement:[...c.current.summary,block('自拟例子：同一个查询可以与两份资料共享词语，却只有一份回答其实际问题；先比较表达，再核对需求，两个判断不能相互代替。')]}]};}
  });
  const {atlas}=await runner.command(create(),complete,'fixture'),job=await finish(runner,atlas.id);assert.equal(job.status,'complete',job.error);
  assert.equal(job.writingPolicy,ATLAS_WRITING_POLICY);assert.equal(job.review.coverage.length,6);
  const reviewed=log.find(x=>x.stage==='atlas-review').c.reviewTargets.find(t=>t.id==='T1');assert.ok(reviewed.content.details[0].blocks[0].text.includes('不能脱离表示方法'));assert.deepEqual(reviewed.criteria.map(c=>c.question),plan.areas[0].topics[0].teaching.mustExplain);
  const base=structuredClone(job.review);delete base.coverage;assert.throws(()=>validateAtlasReview(job,base),/coverage/);
  const hidden=structuredClone(job.review);hidden.coverage[0].paragraphs=['details/0/blocks/0'];assert.throws(()=>validateAtlasReview(job,hidden),/主文|段落/);
  const fake=structuredClone(job.review);fake.coverage[0].paragraphs=['summary/999'];assert.throws(()=>validateAtlasReview(job,fake),/段落/);
  const gap=structuredClone(job.review);gap.coverage[0].status='gap';assert.throws(()=>validateAtlasReview(job,gap),/重要问题/);
  const missing=structuredClone(plan);delete missing.areas[0].topics[0].teaching;assert.throws(()=>validateAtlasPlan(missing,true));assert.doesNotThrow(()=>validateAtlasPlan(missing),'old saved plans remain readable');
});

test('large areas checkpoint small writing batches and resume only missing topics',async()=>{
  const expanded=structuredClone(plan);expanded.areas[0].topics.push({...structuredClone(expanded.areas[0].topics[0]),id:'T4',title:'第四个问题',question:'还有什么比较条件？'});
  const {runner}=await setup(),log=[];let fail=true;
  const complete=provider(log,(stage,c)=>{
    if(stage==='atlas-plan')return expanded;
    if(stage==='atlas-structure')return checkedPlan(expanded);
    if(stage==='atlas-synthesize'){
      assert.ok(c.area.topics.length<=2);if(c.area.topics.some(t=>t.id==='T4')&&fail)throw new Error('synthetic interrupted batch');
      const template=areaContent(c.area.id);return {...template,topics:c.area.topics.map(t=>({...structuredClone(template.topics.find(n=>n.id===t.id)||template.topics[0]),id:t.id}))};
    }
  });
  const {atlas}=await runner.command(create(),complete,'fixture'),partial=await finish(runner,atlas.id);assert.equal(partial.status,'failed');assert.equal(partial.areas.A1.topics.length,2);
  const before=structuredClone(partial.areas.A1);fail=false;await runner.command(cmd('resume',atlas.id),complete,'fixture');const ready=await finish(runner,atlas.id);assert.equal(ready.status,'complete',ready.error);
  assert.deepEqual(ready.areas.A1.topics.slice(0,2),before.topics);assert.deepEqual(ready.areas.A1.lead,before.lead);assert.equal(log.filter(x=>x.stage==='atlas-synthesize'&&x.c.area.topics.some(t=>t.id==='T1')).length,1);
  assert.equal(ready.areas.A1.topics.length,3);
});

test('references follow the teaching purpose and a local rewrite does not inherit adjacent samples',()=>{
  const {plan:p}=separateChallenges(checkedPlan());
  const area=p.areas[0],context={area,writingPolicy:ATLAS_WRITING_POLICY};
  const batch=atlasMessages('synthesize',context)[0].content;
  assert.match(batch,/概念与直觉/);assert.match(batch,/方法比较/);assert.doesNotMatch(batch,/每局固定加|服务监控数据/);
  const single=atlasMessages('revise',{...context,current:{id:'T2'},target:'topic'})[0].content;
  assert.match(single,/方法比较/);assert.doesNotMatch(single,/概念与直觉/);
  area.topics[0].teaching.approach='mechanism';area.topics[1].teaching.approach='diagnosis';
  const other=atlasMessages('synthesize',context)[0].content;
  assert.match(other,/每局固定加/);assert.match(other,/服务监控数据/);
  const bad=checkedPlan();bad.areas[0].topics[0].challenge.criterion=7;
  assert.throws(()=>separateChallenges(bad),/对应已有/);
});

test('blind reading can overturn a stale pass, repair the one missing step and recheck only the changed main text',async()=>{
  const {runner}=await setup(),log=[];let calls=0;
  const complete=provider(log,(stage,c)=>{
    if(stage==='atlas-reading'){
      calls++;
      assert.deepEqual(Object.keys(c).sort(),['cases','profile']);
      assert.doesNotMatch(JSON.stringify(c),/隐藏答案|不能脱离表示方法|mustExplain|evidence/);
      assert.deepEqual(c.cases.map(t=>t.id),calls===1?['T1','T2','T3']:['T1']);
      return {readings:c.cases.map(t=>({id:t.id,answer:'模拟新条件下的判断',passage:t.paragraphs[0].passage,
        status:'supported',reason:'缺少从比较对象到任务的推断依据'}))};
    }
    if(stage==='atlas-reading-check'){
      assert.doesNotMatch(JSON.stringify(c),/paragraphs|profile|criterion|status/);
      return Object.fromEntries(c.cases.map(t=>[t.id,{answer:calls===1&&t.id!=='T3'?'wrong':'correct',conclusion:t.answer,reference:t.expected,difference:'模拟答案核对'}]));
    }
    if(stage==='atlas-reading-basis'){
      assert.doesNotMatch(JSON.stringify(c),/独立检验|隐藏答案|模拟新条件|模拟答案核对|status/);
      return Object.fromEntries(c.cases.map(t=>[t.id,{...(t.compare?{pairs:[]}:{}),passage:1,kind:calls===1&&t.id==='T1'?'claim':'operation',basis:t.paragraphs[0].text,step:t.paragraphs[0].text}]));
    }
    if(stage==='atlas-review'&&calls===1){
      assert.deepEqual(c.reviewTargets.filter(t=>t.target==='topic').map(t=>t.readingSignal.status),['gap','unverified','supported']);
    }
    if(stage==='atlas-revise'){
      assert.equal(c.current.id,'T1');assert.match(c.understandingGaps[0].reason,/独立阅读/);
      assert.doesNotMatch(JSON.stringify(c),/模拟新条件下的判断|缺少从比较对象到任务的推断依据/);
      return {edits:[{anchor:c.targets[0].anchor,replacement:[...c.current.summary,block('需要匹配具体名称时，资料中出现精确拼写可以帮助核对要找的函数。')]}]};
    }
  });
  const {atlas}=await runner.command(create(),complete,'fixture'),job=await finish(runner,atlas.id);
  assert.equal(job.status,'complete',job.error);assert.equal(calls,2);assert.equal(job.review.issues.length,0);
  assert.equal(log.filter(t=>t.stage==='atlas-revise').length,1);
  for(const t of log.filter(t=>['atlas-synthesize','atlas-map','atlas-review','atlas-revise'].includes(t.stage)))
    assert.doesNotMatch(JSON.stringify(t.c),/隐藏答案|独立检验|模拟定位依据|模拟答案核对|模拟新条件/);
  assert.doesNotMatch(JSON.stringify(publicAtlas(job)),/隐藏答案|独立检验|模拟定位依据|模拟答案核对|模拟新条件/);
  const verdict=structuredClone(job.review);
  job.readings.T1.result.status='gap';
  const item=verdict.coverage.find(c=>c.id==='T1'&&c.criterion===0);
  item.counterEvidence='编造的支持句';
  assert.equal(validateAtlasReview(job,verdict).issues.length,1);
  item.counterEvidence=job.areas.A1.topics[0].summary[0].text;
  assert.equal(validateAtlasReview(job,verdict).issues.length,0);
});

test('only verified transfer repairs enter the draft, survive restart and stay isolated from the probe',async()=>{
  const {runner,directory}=await setup(),log=[];
  const addition='先确定用户要找的具体对象，再核对命中内容能否完成这个任务。';
  let attempts=0;
  const hook=(stage,c)=>{
    if(stage==='atlas-reading-check')return Object.fromEntries(c.cases.map(t=>[t.id,{
      answer:t.id==='T3'?'correct':'wrong',conclusion:t.answer,reference:t.expected,difference:'诊断测试回答'
    }]));
    if(stage==='atlas-transfer-diagnose'){
      assert.deepEqual(c.cases.map(t=>t.id),['T1','T2']);
      assert.deepEqual(Object.keys(c.cases[0]).sort(),['answer','expected','id','question']);
      return {T1:{method:'ratio',quote:c.cases[0].answer,reason:'仅供内部的错因描述',kind:'inputs'},
        T2:{method:'comparison',quote:c.cases[1].answer,reason:'仅供内部的错因描述',kind:'condition'}};
    }
    if(stage==='atlas-transfer-apply'){
      assert.deepEqual(c.cases.map(t=>t.id),['T2']);
      assert.doesNotMatch(JSON.stringify(c),/隐藏答案|预设的回答|仅供内部/);
      return {T2:{target:'查询明确函数名',passage:1,decision:'复读独立判断',reason:'复读独立依据',status:'supported'}};
    }
    if(stage==='atlas-transfer-assess'){
      assert.deepEqual(Object.keys(c.cases[0]).sort(),['decision','expected','id','question','reason']);
      return {T2:{decision:'correct',reasoning:'correct',difference:'同义',evidence:'复读独立依据',reference:'精确名称可以提供强线索'}};
    }
    if(stage==='atlas-transfer-explain'){
      assert.deepEqual(c.cases.map(t=>t.id),['T1']);
      assert.doesNotMatch(JSON.stringify(c),/仅供内部|隐藏答案|预设的回答|独立检验/);
      return {T1:{existingRule:'',decision:'explain',addition}};
    }
    if(stage==='atlas-reading'&&c.cases[0].paragraphs.some(p=>p.text===addition)){
      assert.equal(c.cases.length,1);assert.doesNotMatch(JSON.stringify(c),/隐藏答案|预设的回答|仅供内部/);
      return {readings:[{id:'T1',passage:2,answer:'改进后的回答。还有依据。',reason:'复读时用到了补写。',status:'supported'}]};
    }
    if(stage==='atlas-transfer-verify'){
      assert.equal(c.cases[0].sentences[0].text,'改进后的回答。');
      assert.ok(!JSON.stringify(c).includes(addition));
      return {T1:{evidence:[1],answer:'correct',difference:'新结论已核对'}};
    }
    if(stage==='atlas-review'){
      assert.doesNotMatch(JSON.stringify(c),/独立检验|隐藏答案|改进后的回答|仅供内部/);
      assert.equal(c.reviewTargets.find(t=>t.id==='T1').readingSignal.status,'supported');
      assert.equal(c.reviewTargets.find(t=>t.id==='T2').readingSignal.status,'supported');
      assert.doesNotMatch(JSON.stringify(c),/复读独立/);
      if(!attempts++)throw new Error('模拟审查前关闭');
    }
  };
  const {atlas}=await runner.command(create(),provider(log,hook),'fixture');
  const paused=await finish(runner,atlas.id);
  assert.equal(paused.status,'failed');assert.match(paused.error,/模拟审查前关闭/);
  const next=new AtlasRunner({directory,tools:tools()});
  await next.command(cmd('resume',atlas.id),provider(log,hook),'fixture');
  const ready=await finish(next,atlas.id);
  assert.equal(ready.status,'complete',ready.error);
  const topic=ready.areas.A1.topics[0];
  assert.equal(topic.summary[1].text,addition);assert.equal(topic.summary.length,2);
  assert.deepEqual(topic.details,areaContent('A1').topics[0].details);
  assert.equal(ready.readings.T1.check.answer,'wrong');
  assert.deepEqual(ready.readings.T1.transfer.grade.quotes,['改进后的回答。']);
  assert.equal(log.filter(c=>c.stage==='atlas-reading').length,2);
  assert.equal(log.filter(c=>c.stage==='atlas-transfer-verify').length,1);
  assert.equal(log.filter(c=>c.stage==='atlas-transfer-apply').length,1);
  assert.equal(log.filter(c=>c.stage==='atlas-transfer-assess').length,1);
  assert.equal(ready.readings.T2.check.answer,'wrong');
  assert.equal(ready.readings.T2.transfer.outcome,'understood');
  assert.equal(ready.areas.A1.topics[1].summary[0].text,areaContent('A1').topics[1].summary[0].text);
  assert.doesNotMatch(JSON.stringify(publicAtlas(ready)),/复读独立/);
  assert.doesNotMatch(JSON.stringify(publicAtlas(ready)),/独立检验|隐藏答案|改进后的回答|仅供内部/);
});

test('reading cannot borrow a quote from another topic or omit a topic',()=>{
  const cases=[{id:'T1',paragraphs:['甲文的依据']},{id:'T2',paragraphs:['乙文的依据']}];
  const result={id:'T1',answer:'判断',reason:'演示',status:'supported',quote:'乙文的依据'};
  assert.throws(()=>validateReadings(cases,{readings:[result]}),/一条/);
  assert.throws(()=>validateReadings(cases,{readings:[result,{...result,id:'T2'}]}),/连续原话/);
  const {quote,...rest}=result;
  assert.throws(()=>validateReadings([cases[0]],{readings:[{...rest,passage:2}]}),/现有主文/);
  assert.equal(validateReadings([cases[0]],{readings:[{...rest,passage:1}]})[0].quote,'甲文的依据');
});

test('model-facing explanations round-trip into the same editor blocks and only complete one-based series are normalized',()=>{
  const current={writingPolicy:ATLAS_WRITING_POLICY};
  const example=atlasDraftAreaSchema.parse(atlasOutputExample('synthesize',current));
  const p=separateChallenges(atlasOutputExample('structure',current)).plan;
  const area=validateAtlasArea(p,'A1',[],JSON.stringify(example));
  assert.deepEqual(area.topics[0].summary,example.topics[0].mainExplanation);
  assert.deepEqual(area.topics[0].details,[]);
  const job={...current,areas:{A1:area},plan:p};
  const data={summary:'test',issues:[],coverage:[1,2].map(criterion=>({id:'T1',criterion,status:'explained',paragraphs:['summary/1'],reason:'仅模拟审查'}))};
  assert.deepEqual(validateAtlasReview(job,data).coverage.map(c=>c.criterion),[0,1]);
  data.issues.push({target:'topic',id:'T1',anchor:'summary/1',severity:'important',problem:'读者的答案写错了。',repair:'核对主文。'});
  assert.equal(validateAtlasReview(job,data).issues[0].quote,area.topics[0].summary[1].text);
  data.issues[0].kind='missing-step';
  assert.equal(validateAtlasReview(job,data).issues[0].severity,'suggestion','a repeated omission with full coverage is not another rewrite');
  data.issues[0].kind='incorrect-claim';
  assert.equal(validateAtlasReview(job,data).issues[0].severity,'important','factual defects survive successful coverage');
  data.issues[0].anchor='summary/44';assert.throws(()=>validateAtlasReview(job,data),/anchor/);data.issues=[];
  data.coverage.splice(0,1);assert.throws(()=>validateAtlasReview(job,data),/漏项/);
});

test('a failed auxiliary check falls back to full review without consuming a pause or budget stop',async()=>{
  for(const failure of ['atlas-reading','atlas-reading-check','atlas-reading-basis'])for(const reason of ['no-progress','budget']){
    const {runner}=await setup(),log=[];
    const {atlas}=await runner.command(create(),provider(log,stage=>{
      if(stage===failure)throw Object.assign(new Error('failed auxiliary check'),{stage,reason,code:'EXECUTION_BLOCKED'});
    }),'fixture');
    const job=await finish(runner,atlas.id);
    if(reason==='budget'){
      assert.notEqual(job.status,'complete');assert.ok(!log.some(x=>x.stage==='atlas-review'));
    }else{
      assert.equal(job.status,'complete',job.error);
      assert.ok(job.events.some(e=>e.type==='reading-unavailable'));
      const target=log.find(x=>x.stage==='atlas-review').c.reviewTargets.find(t=>t.id==='T1');
      assert.equal(target.readingUnavailable,true);assert.equal(target.reading,undefined);assert.ok(target.content.details.length);
    }
  }
});

test('a recheck of expanded details reuses the independent reading, including across restart',async()=>{
  const {runner,directory}=await setup(),log=[];
  const {atlas}=await runner.command(create(),provider(log,(stage)=>{
    if(stage==='atlas-review')throw new Error('interruption after reading');
  }),'fixture');
  const partial=await finish(runner,atlas.id);assert.equal(partial.status,'failed');assert.ok(partial.readings.T1);
  const next=new AtlasRunner({directory,tools:tools()});let first=true;
  await next.command(cmd('resume',atlas.id),provider(log,(stage,c)=>{
    if(stage==='atlas-review'&&first){
      first=false;return {summary:'展开段落需补充。',issues:[{target:'topic',id:'T1',quote:'不能脱离表示方法',severity:'important',problem:'展开材料省略条件。',repair:'补充条件。'}]};
    }
    if(stage==='atlas-revise'){
      return {edits:[{anchor:c.targets[0].anchor,replacement:[...c.current.details[0].blocks,block('应同时交代表示的训练方式。')]}]};
    }
  }),'fixture');
  const ready=await finish(next,atlas.id);assert.equal(ready.status,'complete',ready.error);
  assert.equal(log.filter(t=>t.stage==='atlas-reading').length,1);
  assert.equal(log.filter(t=>t.stage==='atlas-reading-check').length,1);
  assert.equal(log.filter(t=>t.stage==='atlas-reading-basis').length,1);
  assert.equal(log.filter(t=>t.stage==='atlas-revise').length,1);
});
