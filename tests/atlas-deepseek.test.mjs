import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studyDeepSeek,deepseekArchive,arms,problems,topics } from '../evals/atlas/benchmark/deepseek.mjs';
import { deepseekSession,decodeDraft } from '../evals/atlas/benchmark/deepseek-session.mjs';
import { deepseekHTML } from '../evals/atlas/benchmark/deepseek-report.mjs';
import { applicationRequest } from '../evals/atlas/benchmark/application-cases.mjs';
import { scoreApplications } from '../evals/atlas/benchmark/revisions.mjs';
import { writingRequest } from '../evals/atlas/benchmark/protocol.mjs';
import { auditRequest } from '../evals/atlas/benchmark/audit.mjs';

const prior=await deepseekArchive();
const {report,trace}=await studyDeepSeek({prior});
const config={baseUrl:'https://api.deepseek.com',model:'deepseek-flash',apiKey:'private-test-value'};
const sample=applicationRequest(problems[0],0,['规则示例']);
const answer=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content}}],
  model:config.model,usage:{prompt_tokens:20,completion_tokens:8,prompt_cache_hit_tokens:5}}),{status:200});

test('DeepSeek pilot replays the entire frozen study offline and includes the resumed first request',()=>{
  assert.deepEqual(trace,prior);
  assert.deepEqual(report.usage,{calls:0,requests:38,records:38,prompt:30862,completion:2353,cached:11776,
    tokens:33215,repairs:0,formulaEscapes:15,missingUsage:0,served:['deepseek-flash']});
  assert.deepEqual(trace.usage.map(t=>t.n),Array.from({length:38},(_,i)=>i+1));
  assert.ok(trace.usage.every(t=>t.status===200&&trace.records[t.hash].stage===t.stage));
  assert.deepEqual(['write','apply','audit'].map(k=>trace.usage.filter(t=>t.stage===k).length),[2,32,4]);
  assert.doesNotMatch(JSON.stringify(trace),/Bearer |apiKey|Authorization|DEEPSEEK_API_KEY|[A-Z]:\\\\Users/i);
});

test('each reader sees one question with the same wording, without any answer key or author metadata',()=>{
  assert.deepEqual(problems.map(t=>t.id),['N9','N10','N11','N12']);
  assert.deepEqual(problems.map(t=>t.key),[[0,-2],[7,5],[4,-15],[1,15]]);
  for(const t of problems){
    const author=JSON.stringify(writingRequest(t.lesson).messages);
    for(const question of t.questions)assert.ok(!author.includes(question));
    for(const c of arms)for(const form of [0,1]){
      const text=report.texts[t.lesson][c],messages=applicationRequest(t,form,text).messages;
      const data=JSON.parse(messages[1].content);
      assert.deepEqual(Object.keys(data),['profile','paragraphs','question']);
      assert.equal(data.question,t.questions[form]);assert.deepEqual(data.paragraphs,text);
      assert.deepEqual(messages,applicationRequest({...t,key:[1,1]},form,text).messages);
    }
  }
  assert.throws(()=>scoreApplications([],arms,problems.slice(1)),/成组/);
});

test('separate the reader comparison on identical passages from the same-reader comparison across drafts',()=>{
  assert.equal(report.local.fresh,undefined);
  for(const name of arms){
    const ds=report.applied[name];
    assert.deepEqual(ds.byTask.filter(t=>t.all).map(t=>t.id),['N9','N10']);
    assert.equal(ds.first,4);assert.equal(ds.second,2);
    assert.equal(ds.pairs,1);
    assert.ok(ds.byTask.slice(-2).every(t=>t.forms.every(f=>f.first&&!f.second)));
    if(name!=='fresh')assert.equal(report.local[name].all,0);
  }
});

test('blind review uses exact previously annotated drafts, including the deployment omission',()=>{
  for(const index of topics){
    const prompt=auditRequest(index,report.texts[index].original,'forward');
    const content=JSON.parse(prompt.messages[1].content);
    assert.deepEqual(Object.keys(content),['source','draft','facts','steps']);
    assert.deepEqual(content.draft.map(p=>p.text),report.texts[index].original);
  }
  assert.equal(report.review.flatMap(t=>t.local).filter(j=>j.match).length,3);
  assert.equal(report.review.flatMap(t=>t.judgements).filter(j=>j.match).length,8);
  const gap=report.review[1].judgements.find(j=>j.key==='action');
  assert.equal(gap.forward.status,'missing');assert.equal(gap.reverse.status,'missing');
});

test('under-escaped math recovery is confined to balanced TeX spans in prose and preserves valid escapes elsewhere',()=>{
  const raw=String.raw`{"text":"first\nsecond\tA \(a\times\frac{1}{2}\) and \[b\]","extra":"x\ty"}`;
  const {value,repaired}=decodeDraft(raw);
  assert.equal(repaired,2);assert.equal(value.extra,'x\ty');
  assert.equal(value.text,'first\nsecond\tA '+String.raw`\(a\times\frac{1}{2}\) and \[b\]`);
  assert.deepEqual(decodeDraft(JSON.stringify(value)),{value,repaired:0});
  for(const malformed of [String.raw`{"text":"\(unfinished"}`,String.raw`{"id":"\(x\)"}`,
    String.raw`{"text":"\(x\t\)"}`,String.raw`{"text":"\q \(x\)"}`])assert.throws(()=>decodeDraft(malformed));
  const html=deepseekHTML(report);
  assert.equal((html.match(/class="math-render"/g)||[]).length,15);
  assert.doesNotMatch(html,/math-invalid|<script|<iframe/i);
  assert.match(html,/−15 分/);
});

test('offline mode fails closed when a fingerprint or the model is missing',async()=>{
  const bad=structuredClone(prior);
  delete bad.records[Object.keys(bad.records)[0]];
  let calls=0;
  await assert.rejects(studyDeepSeek({prior:bad,fetcher:async()=>{calls++}}),/离线记录缺失/);
  assert.equal(calls,0);
  assert.throws(()=>deepseekSession({prior:{...prior,model:'qwen3:8b'}}),/不匹配/);
  assert.throws(()=>deepseekSession({live:true,config:{...config,model:'deepseek-other'},prior}),/不匹配/);
});

test('only official live connections are allowed and a valid wrong answer is never retried',async()=>{
  for(const baseUrl of ['https://api.deepseek.com.example.com','http://api.deepseek.com','https://api.deepseek.com/v1?x']){
    assert.throws(()=>deepseekSession({live:true,config:{...config,baseUrl}}),/官方/);
  }
  let sent=0;
  const session=deepseekSession({live:true,config,fetcher:async(url,opts)=>{
    sent++;
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(opts.redirect,'error');
    const body=JSON.parse(opts.body);
    assert.equal(body.thinking.type,'disabled');assert.equal(body.temperature,0);
    assert.equal(body.max_tokens,96);
    return answer('{"first":99,"second":98}');
  }});
  for(let i=0;i<2;i++)assert.deepEqual((await session.request('apply',sample)).values,[99,98]);
  assert.equal(sent,1);assert.equal(session.usage().tokens,28);
  assert.ok(!JSON.stringify(session.trace).includes(config.apiKey));
});

test('malformed responses receive one format retry and resume counts against the same hard limit',async()=>{
  let sent=0;
  const session=deepseekSession({live:true,config,fetcher:async()=>answer(++sent===1?'{}':'{"first":0,"second":-2}')});
  assert.deepEqual((await session.request('apply',sample)).values,[0,-2]);
  assert.equal(session.usage().repairs,1);
  assert.equal(session.usage().requests,2);
  assert.equal(session.usage().tokens,56);
  const resumed=deepseekSession({live:true,config,prior:{...session.trace,usage:[...prior.usage,...session.trace.usage]},
    fetcher:async()=>{throw Error('must not send')}});
  assert.deepEqual((await resumed.request('apply',sample)).values,[0,-2]);
  await assert.rejects(resumed.request('apply',applicationRequest(problems[1],0,[])));
  assert.equal(resumed.usage().requests,40);assert.equal(resumed.usage().calls,0);
});
