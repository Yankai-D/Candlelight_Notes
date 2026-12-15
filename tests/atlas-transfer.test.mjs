import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tryTransferRepairs,transferSummary,transferGrade,transferSignal,needsTransferCheck} from '../server/knowledge-atlas/transfer.mjs';
import {atlasMessages} from '../server/knowledge-atlas/prompts.mjs';

const question='换一批商品后如何求总价？',expected='把每项单价乘件数再合计。';
const input={item:{id:'T1',question,paragraphs:['结账时要核对清单。','只买一件时单价就是总价。']},
  criterion:'怎样由单价和件数得到总价？',challenge:{criterion:0,question,expected},
  reader:{answer:'只看单价。',status:'supported'},check:{grounded:true,answer:'wrong'},
  basis:{passage:2,explanation:'shown'}};
const addition='每种商品的小计等于单价乘以件数，再把不同商品的小计加起来。';
const defaults={
  'transfer-diagnose':{method:'accumulation',kind:'inputs',quote:'只看单价',reason:'私有诊断'},
  'transfer-explain':{existingRule:'只买一件时单价就是总价。',decision:'explain',addition},
  reading:{passage:3,reason:'用到了合计规则',status:'supported',answer:'逐项算小计。然后相加。'},
  'transfer-verify':{evidence:[1,2],difference:'结论一致。',answer:'correct'}
};
async function simulate(override={},rows=[input]){
  const calls=[];
  const results=await tryTransferRepairs(rows,async(stage,cases,validate)=>{
    const raw=atlasMessages(stage,{cases,profile:{background:'读者',foundations:[]},goal:'多余目标',feedback:'旧版本意见'});
    const wire=JSON.parse(raw[1].content);
    calls.push({stage,ids:cases.map(t=>t.id)});
    assert.doesNotMatch(raw[1].content,/多余目标|旧版本意见/);
    if(stage==='transfer-explain')assert.doesNotMatch(raw[1].content,/换一批商品|把每项单价乘件数再合计|只看单价|私有诊断/);
    if(stage==='transfer-verify')assert.deepEqual(wire.cases[0].sentences.map(t=>t.text),['逐项算小计。','然后相加。']);
    if(override[stage]===null)return;
    const answer=id=>({...defaults[stage],...(typeof override[stage]==='function'?override[stage](id):override[stage])});
    return validate(stage==='reading'?{readings:cases.map(({id})=>({id,...answer(id)}))}:
      Object.fromEntries(cases.map(({id})=>[id,answer(id)])));
  });
  return {results,calls};
}

test('transfer skips unrelated, ungrounded and fully populated topics without requests',async()=>{
  const rows=[{reader:{status:'unsuitable'}},{check:{grounded:false,answer:'wrong'}},
    {check:{grounded:true,answer:'correct'}},{check:{grounded:true,answer:'incomplete'}},
    {basis:{explanation:'missing'}},{basis:{explanation:'shown',conflicts:[{}]}},
    {item:{...input.item,paragraphs:Array(16).fill('段落')}}].map(o=>({...input,...o}));
  assert.deepEqual(await simulate({},rows),{results:[],calls:[]});
});

test('only diagnosed cases advance in mixed batches and original evidence stays in order',async()=>{
  const rows=['T1','T2','T3'].map(id=>({...input,item:{...input.item,id}}));
  const {results,calls}=await simulate({
    'transfer-diagnose':id=>id==='T1'?{kind:'arithmetic'}:{},
    'transfer-explain':id=>id==='T2'?{decision:'keep'}:{},
  },rows);
  assert.deepEqual(calls.map(t=>t.ids),[['T1','T2','T3'],['T2','T3'],['T3'],['T3']]);
  assert.deepEqual(results.map(t=>t.outcome),['arithmetic','already-explained','improved']);
  const summary=input.item.paragraphs.map(text=>({text,basis:'source',evidence:[{sourceId:'S1',excerptId:'E1'}]}));
  const edited=transferSummary(summary,results[2]);
  assert.deepEqual(edited.slice(0,2),summary);
  assert.deepEqual(edited[2],{text:addition,basis:'synthesis',evidence:[]});
  assert.equal(summary.length,2);
});

test('unavailable results, invalid edits, unsupported answers and uncited additions keep the exact original',async()=>{
  for(const [stage,override,outcome] of [
    ['transfer-diagnose',{quote:'虚构回答'},'unlocated'],['transfer-diagnose',{kind:'uncertain'},'uncertain'],
    ['transfer-explain',{addition:'新数据为 2019 年的 42%'},'unsupported-edit'],
    ['transfer-explain',{addition:expected},'unsupported-edit'],
    ['transfer-explain',{existingRule:'凭空捏造的原话'},'unlocated'],
    ['transfer-explain',{addition:input.item.paragraphs[0]},'unsupported-edit'],
    ['reading',{passage:1},'unused'],['reading',{status:'gap'},'unused'],
    ['transfer-verify',{evidence:[]},'not-confirmed'],['transfer-verify',{answer:'wrong'},'not-confirmed'],
    ...Object.keys(defaults).map(stage=>[stage,null,'unavailable'])
  ]){
    const {results:[trial],calls}=await simulate({[stage]:override});
    assert.equal(trial.outcome,outcome);
    assert.equal(calls.at(-1).stage,stage);
    assert.equal(transferSummary(input.item.paragraphs,trial),input.item.paragraphs);
    assert.equal(trial.addition,undefined);
  }
  await assert.rejects(simulate({'transfer-verify':{evidence:[3]}}));
});

const problem={
  ...input,criterion:'怎样识别同一次操作？',
  item:{id:'T1',question:'超时后换个编号再发会怎样？',paragraphs:['一次请求包含一个编号。','服务器遇到新编号时会创建记录。']},
  challenge:{question:'超时后换个编号再发会怎样？',expected:'可能重复。新编号会新建记录。'},
  reader:{status:'supported',answer:'不会重复。'}
};
const explanation='同一次重试若换编号，服务器就会当成新请求，原记录若已创建就会出现两条记录。';
async function probe({before={},after={},baseGrade={},editGrade={},skip,request=problem}={}){
  const calls=[];
  let reads=0;
  const [trial]=await tryTransferRepairs([request],async(stage,cases,parse)=>{
    const [system,data]=atlasMessages(stage,{cases,profile:{background:'test',foundations:[]},goal:'隐私目标'});
    const wire=JSON.parse(data.content);
    calls.push({stage,system:system.content,wire});
    if(stage===skip)return;
    const result=value=>parse({T1:value});
    if(stage==='transfer-diagnose')return result({method:'mechanism',kind:'condition',quote:'不会重复',reason:'诊断意见'});
    if(stage==='transfer-explain'){
      assert.doesNotMatch(data.content,/隐私目标|诊断意见|不会重复|超时后换个编号|可能重复/);
      return result({existingRule:'',decision:'explain',addition:explanation});
    }
    if(stage==='transfer-apply'){
      reads++;
      assert.doesNotMatch(data.content,/隐私目标|诊断意见|不会重复|可能重复|expected/);
      return result({target:'换个编号',passage:reads===1?2:3,decision:'有重复风险',reason:'新编号会导致新建。',
        status:'supported',...(reads===1?before:after)});
    }
    assert.equal(stage,'transfer-assess');
    assert.deepEqual(Object.keys(wire.cases[0]).sort(),['decision','expected','id','question','reason']);
    return result({reference:'可能重复',evidence:'新编号会导致新建',difference:'对照两种做法',
      decision:'correct',reasoning:'correct',...(reads===1?baseGrade:editGrade)});
  });
  return {trial,calls};
}
test('a fresh answer can clear a reader error on the unchanged text without contacting the author',async()=>{
  const {trial,calls}=await probe();
  assert.deepEqual(calls.map(c=>c.stage),['transfer-diagnose','transfer-apply','transfer-assess']);
  assert.equal(trial.outcome,'understood');
  assert.equal(trial.baselineGrade.grounded,true);
  assert.equal(transferSummary(problem.item.paragraphs,trial),problem.item.paragraphs);
  assert.equal(transferGrade(problem.check,trial).answer,'correct');
});
test('the same blind protocol checks both drafts and requires the new reasoning to work',async()=>{
  const baseGrade={reasoning:'wrong'};
  const {trial,calls}=await probe({baseGrade});
  assert.equal(trial.baselineGrade.answer,'wrong');
  assert.equal(trial.outcome,'improved');
  assert.equal(trial.addition,explanation);
  const [a,b]=calls.filter(c=>c.stage==='transfer-apply').map(c=>c.wire);
  assert.equal(b.cases[0].paragraphs.pop().text,explanation);
  assert.deepEqual(a,b);
  for(const editGrade of [{reasoning:'wrong'},{decision:'incomplete'},{reference:'无关参考'},{evidence:'虚构引文'}]){
    const {trial}=await probe({baseGrade,editGrade});
    assert.equal(trial.outcome,'not-confirmed');
    assert.equal(trial.addition,undefined);
  }
  assert.equal((await probe({before:{status:'gap'},after:{passage:2}})).trial.outcome,'unused');
  assert.equal((await probe({before:{status:'gap'}})).trial.outcome,'improved');
});
test('no trial edit on an unsupported check, missing response or dubious baseline',async()=>{
  for(const opts of [{before:{target:'错误题设'}},{before:{status:'unsuitable'}},{before:{passage:1}},
    {baseGrade:{decision:'invalid'}},{baseGrade:{reasoning:'uncertain'}},{baseGrade:{evidence:'其他题目'}},
    {baseGrade:{reference:'伪造的参考'}},{skip:'transfer-apply'},{skip:'transfer-assess'}]){
    const {trial,calls}=await probe(opts);
    assert.ok(!calls.some(c=>c.stage==='transfer-explain'));
    assert.ok(!['improved','understood'].includes(trial.outcome));
  }
  await assert.rejects(probe({before:{passage:3}}));
});
test('possible use of stale examples can request a blind check but cannot authorize the writer',async()=>{
  const changed={...problem,check:{grounded:true,answer:'correct'},
    item:{...problem.item,question:'超时后换个编号重新提交订单会怎样？',paragraphs:['打印作业使用票号。','打印任务使用新的票号会生成新记录。']},
    challenge:{question:'超时后换个编号重新提交订单会怎样？',expected:'可能重复。重新提交订单换个编号会重复。'},
    reader:{status:'supported',answer:'可能重复，因为打印任务使用新的票号。'}};
  assert.ok(needsTransferCheck(changed));
  for(const opts of [{baseGrade:{reasoning:'wrong'}},{before:{status:'gap'}},{skip:'transfer-apply'},{}]){
    const {trial,calls}=await probe({...opts,request:changed});
    assert.equal(trial.readOnly,true);
    assert.ok(calls.every(c=>['transfer-apply','transfer-assess'].includes(c.stage)));
    assert.equal(transferGrade(changed.check,trial).answer,Object.keys(opts).length?'uncertain':'correct');
    assert.equal(trial.addition,undefined);
  }
  assert.ok(!needsTransferCheck({...changed,reader:{...changed.reader,answer:'重新提交订单可能重复。'}}));
  assert.ok(!needsTransferCheck({...changed,check:{answer:'invalid',grounded:true}}));
  assert.ok(!needsTransferCheck({...changed,item:{...changed.item,question:'打印任务使用新的票号？'}}));
});
test('disagreeing readers share only verified passage locations with the editor',async()=>{
  const {trial}=await probe({before:{passage:1}});
  const {item,basis,check,challenge}=problem;
  const reading=transferSignal(item,check,basis,trial);
  assert.equal(reading.status,'unverified');
  assert.equal(reading.secondaryPassage,1);
  const {ATLAS_WRITING_POLICY,validateAtlasReview}=await import('../shared/knowledge-atlas.mjs');
  const target={target:'topic',id:item.id,question:problem.criterion,reading,challenge:{...challenge,criterion:0},
    teaching:{mustExplain:[problem.criterion]},content:{summary:item.paragraphs.map(text=>({text})),details:[]}};
  const messages=atlasMessages('review',{writingPolicy:ATLAS_WRITING_POLICY,reviewTargets:[target]});
  const [{readingSignal}]=JSON.parse(messages[1].content).reviewTargets;
  assert.equal(readingSignal.alsoCheck,'summary/0');
  assert.equal(readingSignal.anchor,'summary/1');
  assert.match(messages[0].content,/alsoCheck/);
  assert.match(messages[0].content,/jointEvidence/);
  assert.doesNotMatch(messages[1].content,/超时后换个编号|可能重复|有重复风险|诊断意见/);
  assert.equal(transferSignal({...item,paragraphs:['更新后的正文',item.paragraphs[1]]},check,basis,trial).secondaryPassage,undefined);
  assert.equal(transferSignal(item,check,basis,{...trial,baseline:{...trial.baseline,located:false}}).secondaryPassage,undefined);
  const job={writingPolicy:ATLAS_WRITING_POLICY,readings:{T1:{result:reading}},challenges:{T1:target.challenge},
    areas:{A1:{topics:[{id:'T1',...target.content}]}},plan:{areas:[{topics:[target]}]}};
  const review={summary:'两个段落给出了依据',issues:[],coverage:[
    {id:'T1',criterion:0,status:'explained',paragraphs:['summary/0','summary/1'],reason:'两段已有说明。'}
  ],jointEvidence:{T1:{'summary/0':'请求与编号','summary/1':'新编号的作用',combined:'按编号判断'}}};
  const approved=validateAtlasReview(job,review,['topic/T1']);
  assert.equal(approved.jointEvidence,undefined);
  assert.equal(approved.issues.length,0);
  assert.throws(()=>validateAtlasReview(job,{...review,jointEvidence:{T1:{'summary/0':'请求与编号','summary/2':'不存在',combined:'无效'}}},['topic/T1']));
});
