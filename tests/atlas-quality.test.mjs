import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditArchive,evaluateQuality } from '../evals/atlas/benchmark/quality.mjs';
import { qualityHTML } from '../evals/atlas/benchmark/quality-report.mjs';
import { auditRequest,blindAudit } from '../evals/atlas/benchmark/audit.mjs';
import { scoreDrafts } from '../evals/atlas/benchmark/audit-score.mjs';
import { pairRequest,pairsFor,scorePairs } from '../evals/atlas/benchmark/pair-audit.mjs';
import { checkIntervals } from '../evals/atlas/benchmark/intervals.mjs';
import { controls } from '../evals/atlas/benchmark/controls.mjs';
import { fields,isFact } from '../evals/atlas/benchmark/rubric.mjs';
import { archive } from '../evals/atlas/benchmark/replay.mjs';
import { lessons } from '../evals/atlas/benchmark/cases.mjs';
import { tasks } from '../evals/atlas/benchmark/protocol.mjs';
import { referenceFor } from '../evals/atlas/benchmark/annotations.mjs';
import { edits } from '../evals/atlas/benchmark/editorial.mjs';

const prior=await auditArchive();
const {report}=await evaluateQuality({prior});
const {evaluated,matched,comparisons}=report;
const wire=r=>JSON.parse(r.messages[1].content);
const marks=f=>Object.fromEntries(fields.map(k=>[k,f(k)]));

test('offline audit separates factual, explanatory and transfer evidence',()=>{
  assert.deepEqual(report.usage,{calls:0,tokens:0,records:126,recordedTokens:123201});
  assert.equal(Object.keys(prior.single.records).length,72);
  assert.equal(Object.keys(prior.paired.records).length,54);
  assert.equal(evaluated.rows.length,18);
  assert.equal(evaluated.summary.annotated,72);
  assert.equal(evaluated.summary.comparable,71);
  assert.deepEqual(evaluated.summary.facts,{supported:26,conflict:7,absent:2,uncertain:1});
  assert.equal(evaluated.summary.explanations.missing,13);
  assert.equal(evaluated.summary.flaggedConflicts,1);
  assert.equal(evaluated.summary.flaggedGaps,0);
  assert.deepEqual(Object.values(evaluated.byVariant).map(s=>s.stable.length),[3,3,2]);
  assert.ok(evaluated.rows.every(r=>r.stable.length<2));
  const print=evaluated.rows.find(t=>t.variant==='current'&&t.index===1);
  assert.deepEqual(print.stable,['Q4']);
  assert.equal(print.summary.explanations.shown,2);
  assert.equal(print.summary.facts.conflict,1);
  assert.deepEqual(print.intervals.map(t=>[t.paragraph,t.computed,t.claimed]),[[3,-5,0]]);
});

test('annotations belong to exact paragraphs in one lesson, with independent copies and valid anchors',()=>{
  for(const {index,paragraphs} of evaluated.rows){
    const ref=referenceFor(index,paragraphs);
    assert.deepEqual(Object.keys(ref),fields);
    for(const {reason,paragraphs:ids} of Object.values(ref)){
      assert.ok(reason.length&&ids.length&&ids.every(i=>paragraphs[i-1]));
    }
    ref.assignment.reason='changed';
    assert.notEqual(referenceFor(index,paragraphs).assignment.reason,'changed');
    assert.equal(referenceFor(index,[...paragraphs,'改了一段']),null);
    assert.equal(referenceFor((index+1)%lessons.length,paragraphs),null);
  }
});

test('blind requests reverse criteria without leaking probes, template labels or later edits',()=>{
  for(const {index,paragraphs} of evaluated.rows){
    const a=auditRequest(index,paragraphs,'forward'),b=auditRequest(index,paragraphs,'reverse');
    assert.deepEqual(Object.keys(wire(a)),['source','draft','facts','steps']);
    assert.deepEqual(Object.keys(wire(b)),['source','draft','steps','facts']);
    for(const key of ['facts','steps'])assert.deepEqual(Object.keys(wire(a)[key]),Object.keys(wire(b)[key]).reverse());
    assert.deepEqual(wire(a).draft.map(t=>t.text),paragraphs);
    const pair=pairRequest({index,left:paragraphs,right:lessons[index].paragraphs},false);
    assert.deepEqual(Object.keys(wire(pair)),['source','criteria','A','B']);
    for(const r of [a,b,pair]){
      const input=JSON.stringify(r.messages);
      for(const q of tasks)assert.ok(!input.includes(q.question));
      for(const p of edits.flat())assert.ok(!input.includes(p));
      assert.doesNotMatch(input,/原有模板|增加条件核对|用样稿示范输出格式|annotation|stable|transfer/);
    }
  }
});

test('out-of-range citations and status types cannot silently become passes',()=>{
  const req=auditRequest(1,['one','two'],'forward');
  const good=marks(k=>({passages:[1],status:isFact(k)?'supported':'shown'}));
  assert.deepEqual(req.validate(good).action.paragraphs,[1]);
  for(const passages of [[],[0],[3],[1,1,1],[1.5],['1']]){
    assert.throws(()=>req.validate({...good,action:{passages,status:'shown'}}));
  }
  assert.throws(()=>req.validate({...good,assignment:good.action}));
  assert.throws(()=>req.validate({...good,other:good.action}));
});

test('common verdicts must cite common evidence and conflicts must point to the annotated passage',()=>{
  const rows=evaluated.rows.filter(t=>t.variant==='current');
  const outputs=rows.map(t=>({forward:marks(()=>({status:'uncertain',paragraphs:[1]})),
    reverse:marks(()=>({status:'uncertain',paragraphs:[1]}))}));
  const t=outputs[1],mark=n=>({status:'conflict',paragraphs:[n]});
  const check=()=>scoreDrafts(rows,outputs).rows[1].judgements[1];
  t.forward.overlap=mark(3);t.reverse.overlap=mark(2);
  assert.equal(check().status,'uncertain');
  t.forward.overlap=mark(2);
  assert.equal(check().match,true);
  assert.equal(check().located,false);
  t.reverse.overlap=mark(3);t.forward.overlap=mark(3);
  assert.equal(check().located,true);
  t.forward.overlap=mark(99);
  assert.throws(check,/越界/);
});

test('interval check recomputes with signs and abstains on mixed units or ambiguous wording',()=>{
  const cases=['开始时间提前3秒，完成时间提前1秒，执行时间增加2秒。',
    '开始晚1分钟，完成时刻不变，打印耗时延长1分钟。',
    '开始推迟7分钟，完成推迟3分钟，所以运行时长缩短4分钟。'];
  assert.deepEqual(checkIntervals(cases).map(t=>[t.computed,t.conflict]),[[2,false],[-1,true],[-4,false]]);
  assert.deepEqual(checkIntervals(['开始晚1分钟，完成晚1秒，执行时间不变。',
    '开始晚3分钟，完成晚1分钟，不能说执行时间不变。','打印很快，排队很久。',
    '开始晚1分钟，执行时间增加1分钟。','开始提前0.5秒，完成提前1秒，运行时间缩短1秒。']),[]);
});

test('controls change one claim or remove one step and identical pairs need a single judgment',()=>{
  for(const {group} of matched.rows){
    const [good,bad,short]=group.map(t=>t.paragraphs);
    assert.deepEqual(short,good.slice(0,2));
    assert.deepEqual(bad,[good[0],bad[1],good[2]]);
    assert.notEqual(bad[1],good[1]);
  }
  assert.equal(pairsFor(evaluated.rows,controls).length,30);
  assert.equal(matched.summary.detected,2);
  assert.equal(matched.summary.noticed,2);
  assert.equal(comparisons.summary.same.wrongPreference,2);
  assert.equal(comparisons.summary.same.total,24);
  assert.ok(comparisons.entries.filter(t=>t.arm==='same').every(t=>t.reverse===undefined));
  assert.equal(comparisons.summary.actual.total,48);
  assert.equal(comparisons.summary.actual.swaps,27);
});

test('swap directions map back to identities before counting preferences',()=>{
  const pair=pairsFor([],controls)[0],raw=marks(()=>'A');
  const a=pairRequest(pair,false),b=pairRequest(pair,true);
  assert.deepEqual(wire(a).A,wire(b).B);
  assert.deepEqual(wire(a).B,wire(b).A);
  const forward=a.validate(raw),reverse=b.validate(raw);
  assert.equal(forward.overlap,'A');assert.equal(reverse.overlap,'B');
  const result=scorePairs([{...pair,forward,reverse}],[]).entries[0];
  assert.equal(result.verdict,'unknown');
  assert.equal(result.changed,true);
  assert.throws(()=>scorePairs([{...pair,forward}],[]),/交换位置/);
  assert.equal(scorePairs([{...pair,forward,reverse:b.validate(marks(()=>'B'))}],[]).entries[0].match,true);
});

test('different review or writer fingerprints refuse offline reuse, single input omits cross-template results',async()=>{
  const draft=evaluated.rows[0];
  await assert.rejects(blindAudit([draft],{prior:{...prior.single,rubricId:'different'}}),/不兼容/);
  await assert.rejects(blindAudit([{...draft,paragraphs:['different']}],{prior:prior.single}),/未进行网络调用/);
  const input=await archive('current');
  const single=await evaluateQuality({input,prior});
  assert.equal(single.report.comparisons.summary.actual.total,0);
  assert.equal(single.report.evaluated.rows.length,6);
  assert.equal(single.report.usage.calls,0);
  assert.doesNotMatch(qualityHTML(single.report),/两稿匿名比较/);
  await assert.rejects(evaluateQuality({variant:'checks',input,prior}),/无法复用/);
});

test('offline report embeds the drafts, citations and unscored rewrites as escaped text',()=>{
  const data=structuredClone(report);
  data.evaluated.rows[0].paragraphs[0]='<script>alert(1)</script>';
  const html=qualityHTML(data);
  assert.doesNotMatch(html,/<script|<iframe|<img/i);
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/未经过真人独立标注/);
  assert.match(html,/执行实际缩短 5 分钟/);
  assert.equal((html.match(/class="draft"/g)||[]).length,18);
  assert.equal((html.match(/class="mark"/g)||[]).length,72);
  assert.equal((html.match(/class="edit"/g)||[]).length,6);
});
