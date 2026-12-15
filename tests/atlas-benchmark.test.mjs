import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessons,probes } from '../evals/atlas/benchmark/cases.mjs';
import { arms,modes,tasks,groups,readerRequest,writingRequest,suite,benchmark } from '../evals/atlas/benchmark/protocol.mjs';
import { score,compare } from '../evals/atlas/benchmark/score.mjs';
import { reportHTML,overviewHTML } from '../evals/atlas/benchmark/report.mjs';
import { evaluate,archive } from '../evals/atlas/benchmark/replay.mjs';
import { variants } from '../evals/atlas/benchmark/variants.mjs';
import { atlasMessages } from '../server/knowledge-atlas/prompts.mjs';

const material=lessons.map(t=>t.paragraphs);
const empty=lessons.map(()=>[]);
const wire=req=>JSON.parse(req.messages[1].content);
function oracle(cases){
  return Object.fromEntries(cases.map(({id,decisions,reasons})=>{
    const {lesson,index}=tasks.find(t=>t.id===id),probe=probes[lesson];
    const [a,b]=probe.keys[index];
    const find=(set,text)=>Object.keys(set).find(key=>set[key]===text);
    return [id,{decision:find(decisions,probe.decisions[a]),reason:find(reasons,probe.reasons[b])}];
  }));
}

test('fixed problems reverse the correct action and keep both cases out of every author request',()=>{
  assert.equal(lessons.length,6);
  assert.equal(probes.length,lessons.length);
  for(const [i,p] of probes.entries()){
    assert.equal(new Set(p.reasons).size,3);
    assert.equal(new Set(p.decisions).size,3);
    assert.notEqual(p.keys[0][0],p.keys[1][0]);
    assert.notEqual(p.keys[0][1],p.keys[1][1]);
    const author=writingRequest(i);
    for(const text of lessons[i].paragraphs)assert.ok(wire(author).globalPlan.scope.includes(text));
    for(const {question} of tasks)assert.ok(!JSON.stringify(author.messages).includes(question));
    assert.ok(!JSON.stringify(wire(author)).includes('"keys"'));
  }
  for(const mode of modes){
    assert.deepEqual(groups(mode).flat().map(t=>t.id).sort(),tasks.map(t=>t.id).sort());
    for(const group of groups(mode))assert.equal(new Set(group.map(t=>t.lesson)).size,group.length);
  }
});

test('labels are permuted independently and batch mode holds each solo item fixed',()=>{
  for(const task of tasks){
    const positions={decision:new Set(),reason:new Set()};
    const solo=wire(readerRequest([task],material,'solo')).cases[0];
    for(const mode of modes.slice(1)){
      const group=groups(mode).find(g=>g.includes(task));
      const request=readerRequest(group,material,mode);
      const {cases}=wire(request);
      const row=cases.find(c=>c.id===task.id);
      if(mode==='batch')assert.deepEqual(row,solo);
      const raw=oracle(cases);
      assert.ok(request.validate(raw).every(r=>r.pass));
      for(const key of Object.keys(positions))positions[key].add(raw[task.id][key]);
      assert.deepEqual(Object.keys(row).sort(),['decisions','id','paragraphs','question','reasons']);
      assert.throws(()=>request.validate({...raw,foreign:raw[task.id]}));
      assert.throws(()=>request.validate({...raw,[task.id]:undefined}));
    }
    for(const set of Object.values(positions))assert.deepEqual([...set].sort(),['A','B','C']);
  }
});

async function perfect(){
  const seen=new Set();
  const run=await benchmark(async(key,req)=>{
    assert.ok(!seen.has(key));seen.add(key);
    if(key.startsWith('write-')){
      const block={text:'这是假设条件下的自拟算例。',basis:'illustration',evidence:[]};
      return req.validate({areaId:'A1',lead:[block],topics:[{id:'T1',summary:[block],details:[]}]});
    }
    const {cases}=wire(req);
    for(const c of cases)assert.equal(c.paragraphs.length===0,key.startsWith('none-'));
    return req.validate(oracle(cases));
  });
  assert.equal(seen.size,78);
  return {...run,model:'fixture'};
}

test('a lucky conclusion fails when the rationale changes, even with a stale pass flag',async()=>{
  const base=await perfect(),next=structuredClone(base);
  const first=score(base);
  for(const arm of arms){
    assert.equal(first[arm].all,12);
    assert.equal(first[arm].pairs,6);
  }
  const row=next.answers.find(a=>a.arm==='generated'&&a.id==='Q2'&&a.mode==='rotate2');
  row.reason=(row.reason+1)%3;
  assert.ok(row.pass);
  const {generated:s}=score(next);
  assert.equal(s.all,11);
  assert.equal(s.solo,12);assert.equal(s.batch,12);
  assert.equal(s.batchChange,0);assert.equal(s.orderChange,1);
  assert.equal(s.pairs,5);assert.equal(s.weakReason,1);
  assert.deepEqual(compare(base,next).generated.lost,['Q2']);
  assert.deepEqual(compare(next,base).generated.gained,['Q2']);
  const flipped=next.answers.find(a=>a.arm==='generated'&&a.id==='Q1'&&a.mode==='solo');
  flipped.decision=(flipped.decision+1)%3;
  assert.equal(score(next).generated.batchChange,1);
  assert.equal(score(next).generated.pairs,5);
});

test('missing, repeated, malformed or incompatible observations cannot score as a run',async()=>{
  const base=await perfect();
  assert.equal(base.suite,suite);
  const [first,...rest]=base.answers;
  for(const answers of [rest,[...rest,rest[0]],[{...first,id:'Q999'},...rest],[{...first,decision:3},...rest]]){
    assert.throws(()=>score({...base,answers}));
  }
  assert.throws(()=>compare(base,{...base,model:'different'}));
  assert.throws(()=>compare(base,{...base,suite:'other'}));
  const raw=wire(readerRequest([tasks[0]],empty,'solo'));
  assert.deepEqual(raw.cases[0].paragraphs,[]);
  base.texts.generated[0]=['<script>bad()</script>'];
  const html=reportHTML({...base,summary:score(base),calls:0,tokens:0,requests:78,recordedTokens:0});
  assert.ok(!html.includes('<script>bad()'));
  assert.equal(html.match(/<section id="Q/g).length,12);
});

test('only the writing instructions change between variants and production stays on the original prompt',()=>{
  for(const i of lessons.keys()){
    const req=writingRequest(i);
    assert.deepEqual(req.messages,atlasMessages('synthesize',wire(req)));
    for(const variant of ['checks','sample']){
      const other=writingRequest(i,variant);
      assert.notEqual(other.messages[0].content,req.messages[0].content);
      assert.deepEqual(other.messages[1],req.messages[1]);
      for(const {question} of tasks)assert.ok(!JSON.stringify(other.messages).includes(question));
    }
  }
});

test('offline records replay through the current validators and expose a single-item regression',async()=>{
  const reports={};
  for(const variant of Object.keys(variants)){
    const prior=await archive(variant);
    const {report,trace}=await evaluate({variant,prior,previous:reports.current});
    assert.equal(report.calls,0);
    assert.equal(report.tokens,0);
    assert.equal(report.answers.length,144);
    assert.equal(report.controls,48);
    assert.deepEqual(trace.records,prior.records);
    reports[variant]=report;
    if(variant!=='current')for(const arm of ['source','none'])
      assert.deepEqual(report.summary[arm],reports.current.summary[arm]);
  }
  assert.deepEqual(reports.current.corrections,['write-6-correction']);
  assert.deepEqual(reports.sample.comparison.generated.lost,['Q8']);
  assert.equal(reports.current.summary.generated.pairs,0);
  const html=overviewHTML(reports);
  assert.match(html,/139 条请求/);
  assert.match(html,/sample\/index.html#Q8/);
  assert.match(html,/缩短了 5 分钟/);
});

test('offline comparison cannot silently fetch or reuse mismatched requests',async()=>{
  const prior=await archive('current');
  prior.records['write-1'].hash='different';
  await assert.rejects(evaluate({prior}),/write-1/);
  await assert.rejects(evaluate({prior:{...prior,suite:'different'}}),/不能复用/);
  await assert.rejects(evaluate({prior:{...prior,model:'other'}}),/不能复用/);
  await assert.rejects(evaluate({prior:await archive('checks'),variant:'current'}),/write-1/);
});
