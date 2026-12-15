import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arms,control,counts,readingRequest,reviewRequest,replay} from '../evals/atlas/teaching.mjs';
import {applyAtlasRevision} from '../server/knowledge-atlas/revision.mjs';
import {checkRequest} from '../evals/atlas/teaching.mjs';
import {readingBatches,validateChecks} from '../server/knowledge-atlas/reading-check.mjs';
import {transferCases} from '../evals/atlas/transfer-cases.mjs';
import {computeContrasts,contrastConflicts} from '../server/knowledge-atlas/contrast.mjs';
import {policyWritingRequest} from '../evals/atlas/policy-comparison.mjs';

test('diagnosis recomputes observed like-scale changes and keeps the alternative scenario private',()=>{
  const data=['甲从 90% 到 85%，乙从 50% 变为 45%。计时从 0.2 降到 0.1。其余参考值 1800 和 3/19。'];
  const pairs=[['90%','85%'],['50%','45%'],['0.2','0.1'],['99%','85%'],['0.1','45%'],['800','19'],['50','45']];
  const changes=computeContrasts(data,pairs.map(([before,after])=>({label:'观测',before,after})));
  assert.deepEqual(changes.map(c=>c.change),['-5 个百分点','-5 个百分点','-1/10']);
  assert.deepEqual(computeContrasts(data,[{label:'倒序',before:'85%',after:'90%'},{label:'跨组',before:'90%',after:'45%'}]),[]);
  assert.doesNotMatch(policyWritingRequest()[1].content,/30%|62%|57%/);
});

test('a literal comparison is checked by arithmetic even if the reviewer accepts it',()=>{
  const paragraphs=['甲从 10% 到 15%，乙从 40% 到 45%。','甲的增幅大于乙的增幅'];
  const changes=computeContrasts(paragraphs,[{label:'甲',before:'10%',after:'15%'},{label:'乙',before:'40%',after:'45%'}]);
  const [conflict]=contrastConflicts(paragraphs,changes);
  assert.equal(conflict.anchor,'summary/1');assert.match(conflict.problem,/等于/);
  for(const text of ['丙的增幅大于乙的增幅','甲的增幅等于乙的增幅','如果甲的增幅大于乙的增幅','甲的相对增幅大于乙的相对增幅'])
    assert.deepEqual(contrastConflicts([text],changes),[]);
  assert.deepEqual(contrastConflicts(paragraphs,[...changes,changes[0]]),[]);
  const req=reviewRequest(control(false),{status:'unverified',changes,conflicts:[conflict]});
  const r=req.validate({summary:'模拟错误放行',issues:[],comparisons:{T1:{recalculation:'模拟',contradictions:[]}},
    coverage:[0,1,2].map(criterion=>({id:'T1',criterion,status:'explained',paragraphs:['summary/1'],reason:'已展示'}))});
  assert.equal(r.issues.length,1);assert.match(r.issues[0].problem,/等于/);
});

test('grounded contradictions trigger paragraph edits even when the explanation is marked complete',()=>{
  const draft=control(false);
  const reading={status:'unverified',explanation:'shown',passage:2,changes:[{label:'示例',before:'90%',after:'85%',change:'-5 个百分点'}]};
  const request=reviewRequest(draft,reading);
  const example={summary:'示例审查',coverage:[0,1,2].map(criterion=>({id:'T1',criterion,status:'explained',paragraphs:['summary/1'],reason:'步骤存在'})),issues:[]};
  const claim={anchor:'summary/1',problem:'不同组的变化幅度与判断冲突',repair:'按相同条件重算'};
  const comparison={recalculation:'两项减幅相同',contradictions:[claim]};
  assert.throws(()=>request.validate(example));
  const review=request.validate({...example,comparisons:{T1:comparison}});
  assert.equal(review.issues[0].severity,'important');
  assert.equal(review.issues[0].quote,draft.topics[0].summary[1].text);
  assert.throws(()=>request.validate({...example,comparisons:{T1:{...comparison,contradictions:[{...claim,anchor:'summary/8'}]}}}));
});

test('a correct guess cannot supply missing reasoning, and a bad answer alone cannot order a rewrite',()=>{
  const draft=control(false),reader={answer:'实测 15.4%',status:'supported',reason:'私有判断'};
  const {grade,basis,combine}=checkRequest(draft,reader);
  const [{expected}]=JSON.parse(grade.messages[1].content).cases;
  assert.deepEqual(Object.keys(JSON.parse(grade.messages[1].content).cases[0]).sort(),['answer','expected','id','question']);
  assert.deepEqual(Object.keys(JSON.parse(basis.messages[1].content).cases[0]).sort(),['criterion','id','paragraphs']);
  for(const request of [grade,basis])assert.ok(!request.messages[1].content.includes(reader.reason));
  const verified=grade.validate({T1:{conclusion:'15.4%',reference:expected,difference:'舍入等价',answer:'correct'}});
  const found={passage:1,basis:'先把每类请求的数量乘以这一类发出告警的比例',step:'数量乘以这一类发出告警的比例',kind:'operation'};
  const checked=basis.validate({T1:found});
  assert.equal(checked.passage,2);
  assert.equal(combine(verified,checked).status,'supported');
  assert.equal(combine(verified,{...checked,explanation:'missing'}).status,'gap');
  assert.equal(combine({...verified,answer:'wrong'},checked).status,'unverified');
  assert.equal(combine({...verified,answer:'invalid'},{...checked,explanation:'missing'}).status,'unsuitable');
  assert.equal(combine(undefined,checked),undefined);
  for(const [conclusion,reference] of [['75%',expected],['15.4%','错误参考']]){
    const alien=grade.validate({T1:{conclusion,reference,difference:'口头声称等价',answer:'correct'}});
    assert.equal(combine(alien,checked).status,'unverified');
  }
  const fake=basis.validate({T1:{...found,basis:'原文不存在这句话',kind:'claim'}});
  assert.equal(combine(verified,fake).status,'unverified');
  assert.equal(combine(verified,basis.validate({T1:{...found,step:'自行补充的步骤'}})).status,'unverified');
  assert.throws(()=>basis.validate({T1:{...found,passage:9}}));
});

test('each pair differs only in its bridge and checks cannot drop or borrow case IDs',()=>{
  const a=transferCases(0),b=transferCases(1);
  for(const [i,t] of a.entries()){
    assert.notEqual(t.missing,b[i].missing);
    assert.notEqual(t.paragraphs[1],b[i].paragraphs[1]);
    assert.deepEqual({...t,missing:b[i].missing,paragraphs:[t.paragraphs[0],b[i].paragraphs[1],t.paragraphs[2]]},b[i]);
  }
  assert.throws(()=>validateChecks('reading-check',a,{}));
  assert.deepEqual([...readingBatches([...a,...b,...a])].map(c=>c.length),[6,3]);
  assert.deepEqual([...readingBatches([{text:'x'.repeat(24000)},...a])].map(c=>c.length),[1,3]);
});

test('local revisions cannot rewrite another paragraph or shift the next edit after a split',()=>{
  const topic=control(true).topics[0],issues=[0,2].map(i=>({quote:topic.summary[i].text}));
  const edits=[{anchor:'summary/0',replacement:[topic.summary[0],topic.summary[0]]},{anchor:'summary/2',replacement:[topic.summary[1]]}];
  const revised=applyAtlasRevision(topic,issues,{edits});
  assert.deepEqual(revised.summary,[topic.summary[0],topic.summary[0],topic.summary[1],topic.summary[1]]);
  assert.throws(()=>applyAtlasRevision(topic,issues,{edits:[{...edits[0],anchor:'summary/1'}]}));
  assert.throws(()=>applyAtlasRevision(topic,issues,topic));
});

test('fixed writing arms have no access to the transfer question or the answer key',()=>{
  const {A,B,C}=arms(),{challenge}=replay();
  assert.deepEqual(A[1],B[1]);
  assert.ok(!A[0].content.includes('每局固定加')&&B[0].content.includes('每局固定加')&&C[0].content.includes('每局固定加'));
  for(const messages of [A,B,C]){
    assert.ok(!JSON.stringify(messages).includes(challenge.question));
    assert.ok(!JSON.stringify(messages).includes(challenge.expected));
  }
  const draft=control(true),reader=readingRequest(draft),review=reviewRequest(draft,replay().reading);
  assert.ok(reader.messages[1].content.includes(challenge.question));
  assert.ok(!reader.messages[1].content.includes(challenge.expected));
  assert.ok(!review.messages[1].content.includes(challenge.expected));
  assert.ok(!review.messages[1].content.includes(challenge.question));
  assert.equal(JSON.parse(review.messages[1].content).reviewTargets[0].readingSignal.status,'gap');
});

test('the omission replay isolates one missing step while preserving the numerical conclusion',()=>{
  const {routed,after,strong,weak,repair}=replay();
  assert.equal(routed.issues.length,1);assert.equal(after.issues.length,0);
  assert.equal(repair.length,1);
  assert.equal(routed.coverage.filter(c=>c.status==='gap')[0].criterion,1);
  assert.deepEqual(strong.topics[0].summary.filter((_,i)=>i!==1),weak.topics[0].summary.filter((_,i)=>i!==1));
  for(const d of [strong,weak])assert.match(d.topics[0].summary[1].text,/26\.9%/);
  assert.equal(counts(.02).precision,180/670);
  assert.equal(counts(.01).precision,90/585);
});

test('a revision cannot invent citations even when its paragraph ID is valid',()=>{
  const draft=control(true).topics[0],issues=[{quote:draft.summary[1].text}];
  const edit={anchor:'summary/1',replacement:[{...draft.summary[1],evidence:[{sourceId:'T1',excerptId:'summary'}]}]};
  assert.throws(()=>applyAtlasRevision(draft,issues,{edits:[edit]},[]));
  assert.throws(()=>applyAtlasRevision(draft,issues,{edits:[edit]},[{id:'S1',excerpts:[{id:'E1'}]}]));
});

test('switching metadata or pasting the next paragraph does not count as a repair',()=>{
  const current=control(false).topics[0],issues=[{quote:current.summary[0].text}];
  for(const text of [current.summary[0].text,current.summary[0].text+current.summary[1].text]){
    const edited=applyAtlasRevision(current,issues,{edits:[{anchor:'summary/0',replacement:[{text,basis:'synthesis'}]}]},[]);
    assert.deepEqual(edited,current);
  }
});
