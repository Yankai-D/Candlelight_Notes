import { parseArgs } from 'node:util';
import { mkdir,writeFile,readFile,cp } from 'node:fs/promises';
import { resolve,join,dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AtlasRunner } from '../server/knowledge-atlas/runner.mjs';
import { publicAtlas } from '../shared/knowledge-atlas.mjs';
import { runModel } from '../server/harness.mjs';
import { noteBlocks } from '../shared/note-format.mjs';
import { renderNoteHTML,escapeHTML as esc } from '../shared/note-html.mjs';

const {values}=parseArgs({options:{live:{type:'boolean'},out:{type:'string'},resume:{type:'string'},'max-calls':{type:'string',default:'12'}}});
const input={goal:'理解信息检索中词项匹配与语义匹配为什么互补，怎样判断方法的优劣。覆盖这一问题的主要机制、适用条件、失败情形和评价依据，不包括部署或大模型应用。',profile:{background:'虚构评测画像：具备计算机本科基础，尚未系统学习信息检索。',foundations:['线性代数','概率论','Python']}};
const maxCalls=Number(values['max-calls']);if(!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>30)throw new Error('Evaluation max-calls must be 1–30; production has no such quota.');
if(!values.live){console.log(JSON.stringify({input,maxCalls,minutes:8,personalFiles:false,scope:'Public synthetic evaluation; --live opts into real model and public research calls.'},null,2));process.exit(0)}
const output=resolve(values.out||`artifacts/knowledge-atlas/${Date.now()}`);await mkdir(output,{recursive:true});
try{process.loadEnvFile(resolve('.env'))}catch(e){if(e.code!=='ENOENT')throw e}
const config={apiKey:process.env.DEEPSEEK_API_KEY,model:process.env.DEEPSEEK_MODEL||'deepseek-chat',baseUrl:process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com'};
if(!config.apiKey)throw new Error('No locally configured model key');
process.env.READING_TREE_DIAGNOSTIC_DIR=join(output,'diagnostics');
const usage=[],started=Date.now(),signal=AbortSignal.timeout(8*60*1000);
const fetcher=async(url,options)=>{
  if(usage.length>=maxCalls)throw Object.assign(new Error('Evaluation call allowance reached; checkpoint saved'),{code:'BUDGET'});
  const record={index:usage.length+1,at:new Date().toISOString()};usage.push(record);
  try{const r=await fetch(url,options);record.httpStatus=r.status;try{const data=await r.clone().json();record.usage=data.usage;record.finishReason=data.choices?.[0]?.finish_reason}catch{}return r}
  finally{await writeFile(join(output,'usage.json'),JSON.stringify(usage,null,2))}
};
const complete=(messages,task)=>{console.log(JSON.stringify({stage:task.stage,requests:usage.length,elapsedSeconds:Math.round((Date.now()-started)/1000)}));return runModel(config,messages,AbortSignal.any([signal,task.signal]),fetcher,{action:task.stage,onRequest:task.onRequest,onCompletion:task.onCompletion})};
complete.identity={model:config.model,endpoint:config.baseUrl};
const runner=new AtlasRunner({directory:join(output,'checkpoints'),maxCalls});
let created;
if(values.resume){
  const checkpoint=resolve(values.resume),saved=JSON.parse(await readFile(checkpoint,'utf8'));
  if(saved.input.goal!==input.goal||JSON.stringify(saved.input.profile)!==JSON.stringify(input.profile))throw new Error('Only this public synthetic evaluation may be resumed');
  if(saved.status==='running')saved.status='paused';
  await runner.store.save(saved);
  try{await cp(join(dirname(checkpoint),'assets'),join(output,'checkpoints/assets'),{recursive:true,errorOnExist:true,force:false})}catch(e){if(e.code!=='ENOENT')throw e}
  created=await runner.command({action:'knowledge-atlas',command:'resume',id:saved.id},complete,config.model);
}else created=await runner.command({action:'knowledge-atlas',command:'create',requestId:randomUUID(),input},complete,config.model);
const stop=()=>runner.active.get(created.atlas.id)?.controller.abort();signal.addEventListener('abort',stop,{once:true});
await runner.active.get(created.atlas.id)?.promise;signal.removeEventListener('abort',stop);
const job=await runner.store.read(created.atlas.id);await writeFile(join(output,'result.json'),JSON.stringify(publicAtlas(job),null,2));
const prose=blocks=>renderNoteHTML({type:'doc',content:(blocks||[]).flatMap(b=>noteBlocks(b.text))});
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>知识体系实际生成审阅</title><style>body{max-width:880px;margin:40px auto;padding:0 26px;background:#fcfbf7;color:#303b30;font:17px/1.95 system-ui}h1,h2,h3{font-weight:550}section,article{border-top:1px solid #dde2d6;padding-top:20px;margin-top:28px}small,summary{font-size:13px;color:#657360}details{padding:14px 0}summary{cursor:pointer}.math-inline{display:inline-block;white-space:nowrap;vertical-align:baseline}.math-display{display:block;overflow:auto;text-align:center}.math-render svg{max-width:100%}</style><h1>${esc(job.plan?.title||job.input.goal)}</h1><small>真实模型输出 · ${esc(config.model)} · 本轮 ${usage.length} 次请求 · 累计 ${job.metrics.modelCalls} 次请求 · 虚构画像与公开来源 · 状态 ${esc(job.status)}</small>${prose(job.map?.overview)}${(job.plan?.areas||[]).map(a=>`<section><h2>${esc(a.title)}</h2>${prose(job.areas[a.id]?.lead)}${a.topics.map(t=>{const c=job.areas[a.id]?.topics.find(n=>n.id===t.id);return `<article><h3>${esc(t.title)}</h3><p><b>${esc(t.question)}</b></p>${prose(c?.summary)}${(c?.details||[]).map(d=>`<details><summary>${esc(d.title)}</summary><p>${esc(d.question)}</p>${prose(d.blocks)}</details>`).join('')}</article>`}).join('')}</section>`).join('')}<section><h2>关系与审查</h2>${(job.map?.relations||[]).map(r=>`<p>${esc(r.from)} → ${esc(r.to)}：${esc(r.explanation)}</p>`).join('')}<p>${esc(job.review?.summary||job.error)}</p>${(job.review?.issues||[]).map(i=>`<p>${esc(i.problem)}<br>${esc(i.repair)}</p>`).join('')}</section><section><h2>读取范围与来源</h2>${job.sources.map(s=>`<p><a href="${esc(s.url)}">${esc(s.title)}</a> · ${esc(s.level)} · ${esc(s.extent)}<br>${esc(s.attribution)}</p>`).join('')}</section></html>`;
await writeFile(join(output,'review.html'),html,'utf8');
const report={status:job.status,actualRequests:usage.length,elapsedSeconds:Math.round((Date.now()-started)/1000),areas:job.plan?.areas.length,topics:Object.values(job.areas).reduce((n,a)=>n+a.topics.length,0),importantIssues:job.review?.issues.filter(i=>i.severity==='important').length,error:job.error,learningEffect:'not evaluated'};
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({output,...report}));if(job.status!=='complete')process.exitCode=1;
