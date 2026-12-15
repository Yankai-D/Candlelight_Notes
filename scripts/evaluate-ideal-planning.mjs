import { parseArgs } from 'node:util';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { IdealRunner, publicJob } from '../server/ideal-tree/runner.mjs';
import { runModel } from '../server/harness.mjs';
import { evaluateIdealArtifact } from './evaluate-ideal-tree.mjs';
import { validateIdealRoute } from '../shared/ideal-route.mjs';
import { validateReview } from '../shared/ideal-tree.mjs';

const {values}=parseArgs({options:{live:{type:'boolean'},out:{type:'string'},resume:{type:'string'},'resume-review':{type:'boolean'},'recheck-plan':{type:'boolean'},'review-file':{type:'string'},'max-calls':{type:'string',default:'20'}}});
const maxCalls=Number(values['max-calls']);
if(!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>60)throw new Error('Evaluation max-calls must be 1–60; this does not change application limits.');
const input={goal:'RL 工程的系统性学习。希望理解主要方法之间的关系，能够判断方案、实现小规模实验并评估结果，获得后续深入研究与工程实践的起点。',
  profile:{background:'虚构评测画像：CS 本科毕业基础，会编程、数据结构、基础机器学习；尚未系统学习强化学习。',foundations:['微积分','线性代数','概率与基础统计','Python']},library:[]};
if(!values.live){console.log(JSON.stringify({input,maxCalls,scope:'Public synthetic profile, public research sources; no personal library or existing tree is read. Use --live to run.'},null,2));process.exit(0)}
const output=resolve(values.out||`artifacts/ideal-planning/${Date.now()}`);await mkdir(output,{recursive:true});
try{process.loadEnvFile(resolve('.env'))}catch(error){if(error.code!=='ENOENT')throw error}
const config={apiKey:process.env.DEEPSEEK_API_KEY,model:process.env.DEEPSEEK_MODEL||'deepseek-chat',baseUrl:process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com'};
if(!config.apiKey)throw new Error('Configure the local API key before a live evaluation.');
process.env.READING_TREE_DIAGNOSTIC_DIR=join(output,'diagnostics');
const started=Date.now(),signal=AbortSignal.timeout(12*60*1000),trace=values.resume?JSON.parse(await readFile(join(output,'usage.json'),'utf8')):[];
const tracked=async(url,options)=>{
  if(trace.length>=maxCalls)throw Object.assign(new Error('Public evaluation call allowance reached'),{code:'BUDGET'});
  const request=JSON.parse(options.body),entry={index:trace.length+1,at:new Date().toISOString(),model:request.model};trace.push(entry);
  const response=await fetch(url,options);entry.httpStatus=response.status;
  try{const body=await response.clone().json();entry.usage=body.usage;entry.finishReason=body.choices?.[0]?.finish_reason}catch{/* non-JSON failure is recorded by the runner */}
  await writeFile(join(output,'usage.json'),JSON.stringify(trace,null,2));return response;
};
const complete=(messages,task)=>{
  console.log(JSON.stringify({stage:task.stage,requests:trace.length,elapsedSeconds:Math.round((Date.now()-started)/1000)}));
  return runModel(config,messages,AbortSignal.any([signal,task.signal]),tracked,{action:task.stage==='recovery-plan'?task.stage:`ideal-${task.stage}`,onRequest:task.onRequest,onCompletion:task.onCompletion});
};
complete.identity={model:config.model,endpoint:config.baseUrl};
const runner=new IdealRunner({directory:join(output,'checkpoints'),maxCalls:maxCalls-trace.length});
if(values.resume){
  const prior=await runner.store.read(values.resume);if(JSON.stringify(prior.input)!==JSON.stringify(input))throw new Error('Only this public synthetic evaluation can be resumed by this script.');
  if(values['review-file']){
    const review=validateReview(prior,await readFile(resolve(values['review-file']),'utf8'));
    await writeFile(join(output,`before-human-review-${Date.now()}.json`),JSON.stringify(prior,null,2));
    prior.review=review;prior.issues=review.issues;prior.reviewRound=0;prior.finalReviewDone=false;prior.routeRepairDone=false;prior.repairDone=[];prior.repairDrafts=[];prior.status='paused';
    prior.humanReview={at:new Date().toISOString(),review};await runner.store.save(prior);
  }
  if(values['resume-review']){
    if(!prior.review?.issues.some(i=>i.target==='route'&&i.severity==='important'))throw new Error('No unresolved route review to resume.');
    prior.status='paused';await runner.store.save(prior);
  }
  if(values['recheck-plan']){if(!prior.route)throw new Error('No route to recheck');prior.status='paused';prior.finalReviewDone=false;delete prior.reviewedRouteDigest;await runner.store.save(prior);}
}else if(values['review-file'])throw new Error('Human review requires this evaluation checkpoint.');
const created=await runner.command(values.resume?{command:'resume',id:values.resume}:{command:'create',requestId:randomUUID(),input},complete,config.model);
await runner.active.get(created.job.id)?.promise;
const job=await runner.store.read(created.job.id),report=evaluateIdealArtifact(job);
if(job.route)validateIdealRoute(job,job.route);
await writeFile(join(output,'job.json'),JSON.stringify(publicJob(job),null,2));
await writeFile(join(output,'report.json'),JSON.stringify({...report,actualRequests:trace.length,elapsedSeconds:Math.round((Date.now()-started)/1000),learningEffect:'not evaluated'},null,2));
const escape=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const title=s=>s.title||job.branches[s.branchId]?.nodes.find(n=>n.id===s.nodeId)?.title;
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RL 学习路线实际生成结果</title><style>body{max-width:860px;margin:50px auto;padding:0 24px;background:#fafaf7;color:#26352d;font:16px/1.9 system-ui}h1,h2{font-weight:550}article{border-top:1px solid #d9dfd6;padding:20px 0}small{color:#667267}a{color:#3e6850}li{margin:12px 0}</style><h1>${escape(job.contract?.title)}</h1><small>实际模型输出 · ${escape(config.model)} · ${trace.length} 次请求 · 不是手写样稿或学习效果证明</small><p>${escape(job.route?.strategy||job.error||job.stage)}</p>${(job.route?.steps||[]).map((s,i)=>`<article><h2>${i+1}. ${escape(title(s))}</h2><p><b>先学什么：</b>${escape(s.focus)}</p><p><b>为什么现在学：</b>${escape(s.reason)}</p><p><b>可以继续的标准：</b>${escape(s.readyWhen)}</p>${s.materials.map(m=>{const source=job.sources.find(v=>v.id===m.sourceId);return `<p><a href="${escape(source.url)}">${escape(source.title)}</a> · ${escape(source.level)}<br>${escape(m.focus)}</p>`}).join('')}</article>`).join('')}<h2>暂缓内容</h2><ul>${(job.route?.deferred||[]).map(d=>`<li>${escape(d.topic)}：${escape(d.reason)}</li>`).join('')}</ul><h2>模型审查意见</h2><p>${escape(job.review?.summary)}</p>${job.issues.map(i=>`<p>${escape(i.problem)}<br>${escape(i.repair)}</p>`).join('')}</html>`;
await writeFile(join(output,'review.html'),html,'utf8');
console.log(JSON.stringify({output,status:job.status,error:job.error,actualRequests:trace.length,steps:job.route?.steps.length,branches:job.skeleton?.branches.length}));
if(job.status!=='complete')process.exitCode=1;
