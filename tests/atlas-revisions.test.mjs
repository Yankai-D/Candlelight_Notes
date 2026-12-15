import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applications,applicationRequest } from '../evals/atlas/benchmark/application-cases.mjs';
import { ruleCases,ruleRequest,applyParameters } from '../evals/atlas/benchmark/rule-probes.mjs';
import { conditions,evaluateRevisions,revisionArchive,scoreApplications } from '../evals/atlas/benchmark/revisions.mjs';
import { revisionHTML } from '../evals/atlas/benchmark/revision-report.mjs';
import { digest,tasks,writingRequest } from '../evals/atlas/benchmark/protocol.mjs';
import { edits } from '../evals/atlas/benchmark/editorial.mjs';
import { lessons } from '../evals/atlas/benchmark/cases.mjs';

const wire=r=>JSON.parse(r.messages[1].content);
const prior=await revisionArchive();
const {report,trace}=await evaluateRevisions({prior});
const perfect=()=>conditions.flatMap(condition=>applications.flatMap(t=>
  [0,1].map(form=>({condition,id:t.id,form,values:[...t.key],pass:true}))));

test('the exact six revisions precede the new application questions and every pair changes the expected response',()=>{
  assert.equal(digest(edits),'1b5727e9dca379013da1055c365b3007f3b6d62894714428d3f3946094e8cfb8');
  assert.equal(digest(applications),'b498f4c7a29eb0ba1175758d74275213870f68059c4894d393983f328af8b790');
  assert.deepEqual(applications.map(t=>t.key),[[1,0],[3,2],[-3,null],[-3,2],[1,2],[2,3],
    [2,2],[0,3],[0,-2],[7,5],[4,-15],[1,15]]);
  assert.equal(new Set(applications.flatMap(t=>t.questions)).size,24);
  for(const i of lessons.keys()){
    const [a,b]=applications.filter(t=>t.lesson===i);
    assert.notDeepEqual(a.key,b.key);
    const author=JSON.stringify(writingRequest(i).messages);
    for(const text of edits.flat())assert.ok(!author.includes(text));
    for(const text of applications.flatMap(t=>t.questions)){
      assert.ok(!author.includes(text));
      assert.ok(!edits.flat().join('').includes(text));
    }
  }
});

test('every question is isolated from its partner, answer options, hidden key, condition label and other passages',()=>{
  for(const t of applications)for(const form of [0,1])for(const name of conditions){
    const paragraphs=report.texts[name][t.lesson];
    const question=t.questions[form],plain=applicationRequest(t,form,paragraphs);
    const evidence=applicationRequest(t,form,paragraphs,true);
    const input=wire(plain);
    assert.deepEqual(input,wire(evidence));
    assert.deepEqual(Object.keys(input),['profile','paragraphs','question']);
    assert.deepEqual(input.paragraphs,paragraphs);
    assert.equal(input.question,question);
    assert.deepEqual(applicationRequest({...t,key:[42,42]},form,paragraphs).messages,plain.messages);
    assert.notDeepEqual(plain.messages,evidence.messages);
    assert.throws(()=>plain.validate({first:'0',second:1}));
    assert.throws(()=>plain.validate({first:0,second:1,evidence:'extra'}));
    assert.throws(()=>evidence.validate({first:0,second:1}));
    assert.deepEqual(evidence.validate({first:0,second:null,evidence:'缺少时刻'}).values,[0,null]);
  }
});

test('two answers and both paraphrases must agree with the key, including missing information',()=>{
  const input=perfect();
  const score=()=>scoreApplications(input).edited;
  assert.equal(score().all,12);
  assert.equal(score().pairs,6);
  const row=input.find(t=>t.id==='N3'&&t.form===1&&t.condition==='edited');
  row.values[1]=0;
  assert.equal(score().all,11);
  assert.equal(score().first,12);
  assert.equal(score().second,11);
  assert.equal(score().pairs,5);
  assert.equal(score().changed,1);
  assert.equal(score().same,0);
  for(const t of input.filter(t=>t.id==='N3'&&t.condition==='edited'))t.values=[-3,2];
  assert.equal(score().changed,0);
  assert.equal(score().same,1);
  assert.equal(score().pairs,5);
});

test('incomplete, duplicate and ill-typed observations are rejected',()=>{
  const [one,...rest]=perfect();
  assert.throws(()=>scoreApplications(rest));
  assert.throws(()=>scoreApplications([rest[0],...rest]));
  for(const patch of [{id:'N42'},{form:2},{condition:'other'},{values:[0.5,null]},
    {values:[null,null,2]},{values:[null,undefined]},{values:[1,Infinity]}]){
    assert.throws(()=>scoreApplications([{...one,...patch},...rest]));
  }
});

test('the four conditions share the old prompts with new data only in the edited condition',()=>{
  assert.deepEqual(prior,trace);
  assert.deepEqual(report.usage,{calls:0,tokens:0,records:232,recordedTokens:133954});
  assert.deepEqual(report.texts.edited,edits);
  assert.deepEqual(report.texts.source,lessons.map(t=>t.paragraphs));
  assert.ok(report.texts.none.every(lines=>lines.length===0));
  assert.equal(report.choiceAnswers.length,192);
  for(const t of tasks)for(const condition of conditions){
    const observed=report.choiceAnswers.filter(a=>a.id===t.id&&a.condition===condition);
    assert.equal(new Set(observed.map(r=>r.mode)).size,4);
  }
  const stable=name=>conditions.map(c=>report[name][c].all);
  assert.deepEqual(stable('choices'),[2,3,3,2]);
  assert.deepEqual(stable('applied'),[1,2,2,2]);
  assert.deepEqual(stable('evidenced'),[1,4,1,3]);
  for(const name of ['choices','applied','evidenced'])assert.equal(report[name].edited.pairs,0);
  assert.deepEqual(report.changes.choices.original,{gained:[],lost:['Q8']});
  assert.deepEqual(report.changes.applied.original,{gained:[],lost:[]});
  assert.deepEqual(report.changes.format.edited,{gained:['N7'],lost:[]});
  assert.equal(report.applied.edited.same,3);
  assert.equal(report.evidenced.edited.same,1);
});

test('the rule extractor gets only the passages and extraction question, including swapped and missing controls',()=>{
  const cases=ruleCases(report.texts);
  assert.equal(cases.length,16);
  for(const t of cases){
    const request=ruleRequest(t);
    assert.deepEqual(wire(request),{paragraphs:t.paragraphs,question:t.ask});
    const response=Object.fromEntries(t.names.map((name,i)=>[name,t.expected[i]]));
    assert.deepEqual(request.validate(response),t.expected);
    if(t.mode==='normal'){
      const twin=cases.find(r=>r.lesson===t.lesson&&r.condition===t.condition&&r.mode==='swapped');
      assert.deepEqual(twin.expected,[...t.expected].reverse());
      assert.notDeepEqual(twin.paragraphs,t.paragraphs);
      assert.equal(twin.ask,t.ask);
      assert.deepEqual(t.expected.map(v=>applyParameters(t.lesson,v)),applications.filter(a=>a.lesson===t.lesson).map(a=>a.key));
    }
  }
  assert.equal(applyParameters(4,null),null);
  assert.equal(report.rules.filter(t=>t.pass).length,12);
  assert.equal(report.rules.filter(t=>t.lesson===5&&t.pass).length,8);
  assert.equal(report.rules.filter(t=>t.lesson===4&&t.pass).length,4);
});

test('missing, mismatched or malformed requests cannot be reused offline',async()=>{
  const bad=structuredClone(prior);
  delete bad.records[Object.keys(bad.records).at(-1)];
  await assert.rejects(evaluateRevisions({prior:bad}),/未进行网络调用/);
  await assert.rejects(evaluateRevisions({prior:{...prior,revisionId:'stale'}}),/不兼容/);
  const invalid=structuredClone(prior);
  Object.values(invalid.records).find(r=>r.raw.evidence).raw.first='0';
  await assert.rejects(evaluateRevisions({prior:invalid}));
});

test('report escapes model evidence and notes, preserves both output protocols and links to the case',()=>{
  const sample=structuredClone(report);
  sample.evidenced.edited.byTask[0].forms[0].evidence='<script>alert(1)</script>';
  sample.texts.edited[0][0]='<img src="no">';
  const html=revisionHTML(sample);
  assert.doesNotMatch(html,/<script>alert|<img |<iframe|<script src=/);
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/&lt;img/);
  assert.equal((html.match(/<section id="/g)||[]).length,24);
  assert.equal((html.match(/<output id="/g)||[]).length,2);
  assert.match(html,/href="#Q8"/);
  assert.match(html,/href="#N9"/);
});
