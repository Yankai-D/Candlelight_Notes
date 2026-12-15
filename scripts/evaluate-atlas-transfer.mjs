import { parseArgs,isDeepStrictEqual } from 'node:util';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import { resolve,dirname,join } from 'node:path';
import { policyComparison,compareUnseenMix } from '../evals/atlas/policy-comparison.mjs';
import { transferReport } from '../evals/atlas/transfer-report.mjs';
import { atlasMessages } from '../server/knowledge-atlas/prompts.mjs';
import { tryTransferRepairs } from '../server/knowledge-atlas/transfer.mjs';
import { checkCase,basisCase,readingSignal,validateChecks } from '../server/knowledge-atlas/reading-check.mjs';
import { validateReadings } from '../shared/knowledge-atlas.mjs';
import { transferCases } from '../evals/atlas/transfer-cases.mjs';
import { scenarios,evaluateReasoning,reviewReasoning } from '../evals/atlas/reasoning.mjs';
import { localConfig,localCompletion } from '../evals/atlas/local-model.mjs';
import { control,checkRequest } from '../evals/atlas/teaching.mjs';

const {values}=parseArgs({options:{local:{type:'boolean'},example:{type:'boolean'},reasoning:{type:'boolean'},reuse:{type:'string'},out:{type:'string'}}});
const out=resolve(values.out||'artifacts/atlas-transfer/'+Date.now());
await mkdir(dirname(out),{recursive:true});await mkdir(out);
const save=(name,value)=>writeFile(join(out,name+'.json'),JSON.stringify(value,null,2)+'\n');
const profile={background:'计算机本科生，第一次接触这些问题。',foundations:['基础数学']};
const report={model:localConfig.model,usage:[],reused:[],cases:[],accounting:[]};
const deadline=AbortSignal.timeout(600000);
const occurrences=new Map();
async function invoke(key,messages,validate){
  // Original and candidate readings use the same protocol but different drafts.
  const occurrence=(occurrences.get(key)||0)+1;
  occurrences.set(key,occurrence);
  if(occurrence>1)key+='-'+occurrence;
  if(values.reuse){
    let saved;
    try{saved=JSON.parse(await readFile(join(values.reuse,key+'.json'),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
    if(saved&&saved.model===report.model&&isDeepStrictEqual(saved.messages,messages)){
      const result=validate(saved.raw);
      report.accounting.push({key,tokens:saved.usage.total_tokens,reused:true});
      await save(key,saved);report.reused.push(key);return result;
    }
  }
  if(!values.local)throw new Error('未找到可回放的相同请求 '+key);
  const started=Date.now();
  const response=await localCompletion({model:report.model,messages,max_tokens:3072,stream:false},deadline);
  if(!response.ok)throw new Error('Local HTTP '+response.status);
  const {usage,choices}=await response.json(),raw=choices[0].message.content;
  const row={key,ms:Date.now()-started,tokens:usage};
  report.accounting.push({key,tokens:usage.total_tokens,reused:false});
  report.usage.push(row);await save('usage',report.usage);console.log(key,usage.total_tokens);
  await save(key,{model:report.model,messages,raw,usage});
  return validate(raw);
}

if(!values.local&&!values.reuse){
  await save('pairs',[transferCases(0),transferCases(1)]);
  if(values.reasoning)await save('reasoning',scenarios);
  console.log(JSON.stringify({out,calls:0}));process.exit(0);
}
if(values.reasoning){
  report.reasoning=await evaluateReasoning(invoke,profile);
  report.reasoningReview=await reviewReasoning(invoke,profile,report.reasoning);
  await save('report',report);
}
for(const round of [0,1]){
  const items=transferCases(round);
  const cases=items.map(({id,question,paragraphs})=>({id,question,paragraphs}));
  const read=await invoke(round+'-reader',atlasMessages('reading',{profile,cases}),raw=>validateReadings(cases,raw));
  const readings=items.map(t=>read.find(r=>r.id===t.id));
  const verify=(stage,cases)=>invoke(round+'-'+stage,atlasMessages(stage,{cases}),raw=>validateChecks(stage,cases,raw));
  const checks=await verify('reading-check',items.map((t,i)=>checkCase(t,t,readings[i])));
  const bases=await verify('reading-basis',items.map(t=>basisCase(t,t.criterion)));
  for(const [i,t] of items.entries()){
    const result=readingSignal(t,checks[i],bases[i]);
    report.cases.push({...t,reading:readings[i],check:checks[i],basis:bases[i],result});
    console.log(t.id,t.missing,readings[i].status,checks[i].answer,bases[i].explanation,result.status);
  }
  await save('report',report);
}

// Frozen local Qwen3 8B response to the intact synthetic example (r4).
const wrongReader={status:'supported',
  answer:'当故障占比从 2% 降到 1% 时，收到告警后真有故障的比例会从约 26.9% 降到约 22.7%。分子是真告警数量（故障数 × 告警率），分母是总告警数量（真告警数 + 误报数）。',
  reason:'根据段落 2，真告警数是故障数 × 告警率，总告警数是真告警数 + 误报数。当故障占比从 2% 降到 1% 时，故障数从 200 降到 100，真告警数从 180 降到 90。误报数从 490 降到 9800 × 5% = 490。总告警数从 670 降到 580。因此，真有故障的比例从 180 ÷ 670 ≈ 26.9% 降到 90 ÷ 580 ≈ 22.7%。'};
const req=checkRequest(control(false),wrongReader);
const check=await invoke('wrong-reader',req.grade.messages,req.grade.validate);
const basis=await invoke('intact-basis',req.basis.messages,req.basis.validate);
report.wrongReader={reading:wrongReader,check,basis,result:req.combine(check,basis)};
await save('report',report);
if(values.example){
  [report.wrongReader.trial]=await tryTransferRepairs([{item:req.item,challenge:req.challenge,criterion:req.criterion,reader:wrongReader,check,basis}],
    (stage,cases,validate)=>invoke('wrong-reader-'+stage,atlasMessages(stage,{profile:req.profile,cases}),validate));
  await save('report',report);
  report.example=await policyComparison(invoke);
  await save('report',report);
  report.unseen=await compareUnseenMix(invoke,report.example);
  await save('report',report);
  const controls=report.cases.filter(t=>!t.missing).map(t=>({
    item:{id:t.id,question:t.question,paragraphs:t.paragraphs},criterion:t.criterion,challenge:t,
    reader:t.reading,check:t.check,basis:t.basis
  }));
  report.controlTrials=await tryTransferRepairs(controls,
    (stage,cases,validate)=>invoke('controls-'+stage,atlasMessages(stage,{profile,cases}),validate));
  await save('report',report);
  await writeFile(join(out,'index.html'),transferReport(report));
}
console.log(JSON.stringify({out,calls:report.usage.length,check:check.answer,signal:report.wrongReader.result.status}));
