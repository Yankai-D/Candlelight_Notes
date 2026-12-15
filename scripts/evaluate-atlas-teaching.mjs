import { parseArgs } from 'node:util';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import { resolve,dirname,join } from 'node:path';
import { randomInt } from 'node:crypto';
import { runModel } from '../server/harness.mjs';
import { noteBlocks } from '../shared/note-format.mjs';
import { renderNoteHTML,escapeHTML as esc } from '../shared/note-html.mjs';
import { arms,control,validateDraft,readingRequest,checkRequest,reviewRequest,revisionRequest,replay } from '../evals/atlas/teaching.mjs';
import { localConfig,localCompletion } from '../evals/atlas/local-model.mjs';

const {values}=parseArgs({options:{live:{type:'boolean'},local:{type:'boolean'},repair:{type:'boolean'},reuse:{type:'string'},out:{type:'string'}}});
if(values.repair&&!values.local)throw new Error('删段修订对照只运行在本机。');
if(values.live&&values.local)throw new Error('请选择一个评测连接。');
if(values.reuse&&!values.local)throw new Error('只允许回放本机模型对照。');
const out=resolve(values.out||'artifacts/atlas-teaching/'+Date.now());
await mkdir(dirname(out),{recursive:true});await mkdir(out);
const save=(name,value)=>writeFile(join(out,name),JSON.stringify(value,null,2)+'\n');
const html=(items)=>renderNoteHTML({type:'doc',content:items.flatMap(b=>noteBlocks(b.text))});
const page=(title,content)=>`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>
body{margin:45px auto 90px;width:min(740px,90%);background:#fbfaf6;color:#25382b;font:17px/1.95 "Songti SC",SimSun,serif}
h1,h2,h3,small,summary,aside{font-family:system-ui,sans-serif}h1{font-size:clamp(24px,4vw,32px);line-height:1.5}h2{font-size:20px;margin-top:32px}h3{font-size:16px}
small,summary{font-size:14px;color:#607664}details{border-top:1px solid #d1d9ca;padding:12px 0}summary{cursor:pointer}
aside{font-size:15px;padding:14px 18px;background:#f0f3e9;border-left:3px solid #698064}aside p{margin:0}aside.bad{background:#f7eee3;border-color:#bf8659}
.math-inline{white-space:nowrap;display:inline-block}.math-display{display:block;overflow:auto;text-align:center}.math-render svg{max-width:100%}
</style><small>烛光笔记　/　知识体系　·　讲解审阅</small><h1>${esc(title)}</h1>${content}</html>`;
const planned=arms(),offline=replay();
await save('inputs.json',planned);
await save('replay.json',offline);
const sizes=Object.entries(planned).map(([key,messages])=>({key,characters:messages.reduce((s,m)=>s+m.content.length,0)}));
const offlinePage=page('收到一条告警，真有故障的可能性有多大？',`<small>自拟讲解样稿　·　离线模拟　·　未调用模型</small>
${html(offline.strong.topics[0].summary)}
<h2>把故障比例从 2% 改成 1%</h2>
<p>正常请求触发告警的概率和故障检出率都保持不变。现在有 100 次故障，触发 90 条告警。9900 次正常请求贡献 495 条误报。收到一条告警时，真有故障的比例变为 90 ÷ 585，约为 15.4%。</p>
<aside>告警器对两类请求的表现都没变。正常请求变多，故障请求变少，值班人员看到的告警中，真正有故障的占比就从约 26.9% 降到了 15.4%。仅凭这个下降，无法得出检测器退化的结论。</aside>
<h2>审查能区分这两段吗？</h2>
<p>故意保留相同的结论和段落位置，删掉中间的计算。</p><aside class="bad">${html([offline.weak.topics[0].summary[1]])}</aside>
<p>这里模拟一次独立阅读报告的缺口，以及一次沿用旧结论的误判。两份意见都由作者提供。程序收到互相矛盾的意见后，实际送往局部修订的内容如下。</p>
<aside>${esc(offline.repair[0].question)}<br>${esc(offline.repair[0].reason)}</aside>
<h2>补回缺失的一步</h2>${html([offline.strong.topics[0].summary[1]])}
<p>这次离线回放验证了意见冲突时的处理路径。模型能否自主发现上述缺口，需要另做真实对照。</p>
<details><summary>真实对照怎样区分样稿、规划与审查的贡献？</summary>
<p>A 使用基础要求，B 只追加机制样稿，C 使用同一数据和固定规划，接入正式的知识体系写作提示。D 复用 C，对新条件作独立阅读和审查，只有明确缺口才修订。C 同时改变了规划上下文和写作规则，不能将差异单独归因于规划。真实运行额外分开检查两份自拟控制稿。</p>
<p>离线输入字符数为 ${sizes.map(s=>s.key+' '+s.characters).join('、')}。字符数不等于模型 token，也不代表费用。对照只覆盖本题的写作、检查与必要修订，不含全树规划、检索及学习效果测量。</p></details>`);
await writeFile(join(out,'replay.html'),offlinePage);
if(!values.live&&!values.local){console.log(JSON.stringify({out,mode:'offline',calls:0,sizes,issues:offline.routed.issues.length,after:offline.after.issues.length}));process.exit(0)}

// Opt-in, fixed synthetic payload only. Never read a notebook, profile or source file.
if(values.live)try{process.loadEnvFile()}catch(e){if(e.code!=='ENOENT')throw e}
const config=values.local?localConfig:
  {apiKey:process.env.DEEPSEEK_API_KEY,model:process.env.DEEPSEEK_MODEL||'deepseek-chat',baseUrl:process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com'};
if(values.live&&(!config.apiKey||!/^https:\/\/api\.deepseek\.com(\/v1)?\/?$/.test(config.baseUrl)))throw new Error('本次对照仅使用已配置的 DeepSeek 官方连接。');
const report={model:config.model,scope:'fixed synthetic writing comparison',usage:[],checks:{},drafts:{},failures:[]};
if(values.reuse){
  const prior=JSON.parse(await readFile(join(values.reuse,'report.json'),'utf8'));
  if(prior.model!==config.model)throw new Error('本次评测模型与之前不同。');
  report.reused=[];report.reusedFrom=values.reuse;
}
const signal=AbortSignal.timeout(values.local?1800000:600000);
const maxRequests=values.local?(values.repair?24:18):12;
const invoke=async(label,stage,{messages,validate})=>{
  if(values.reuse){
    let previous;
    try{previous=JSON.parse(await readFile(join(values.reuse,label+'.json'),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
    if(previous&&JSON.stringify(previous.messages)===JSON.stringify(messages)){
      const result=validate(previous.raw);
      await save(label+'.json',previous);report.reused.push(label);return result;
    }
  }
  const fetcher=async(url,opts)=>{
    signal.throwIfAborted();
    if(report.usage.length>=maxRequests)throw new Error('本轮评测请求已用完');
    const started=Date.now(),row={label,stage};report.usage.push(row);
    const body=JSON.parse(opts.body);body.max_tokens=Math.min(4096,body.max_tokens);
    try{
      const res=values.local?await localCompletion(body,signal):await fetch(url,{...opts,redirect:'error',body:JSON.stringify(body)});
      row.http=res.status;
      if(res.ok){const json=await res.clone().json();row.tokens=json.usage;row.finish=json.choices?.[0]?.finish_reason;}
      return res;
    }finally{row.ms=Date.now()-started;await save('usage.json',report.usage);console.log(JSON.stringify(row));}
  };
  const raw=await runModel(config,messages,signal,fetcher,{action:'atlas-'+stage,retryDelays:[]});
  await save(label+'.json',{messages,raw});
  return validate(raw);
};
const attempt=async(label,fn)=>{
  try{return await fn()}catch(e){
    report.failures.push({label,message:e.message});console.warn(label,e.message.slice(0,180));
    const status=report.usage.at(-1)?.http;
    if(signal.aborted||!status||[401,402,403,429].includes(status)||report.usage.length>=maxRequests)throw e;
  }finally{await save('report.json',report)}
};
const readAndCheck=async(label,draft)=>{
  const reading=await invoke(['intact','omission'].includes(label)?label:label+'-reading','reading',readingRequest(draft));
  report.checks[label]={reading};
  const request=checkRequest(draft,reading);
  const check=await invoke(label+'-check','reading-check',request.grade);
  const basis=await invoke(label+'-basis','reading-basis',request.basis);
  const signal=request.combine(check,basis);
  Object.assign(report.checks[label],{check,basis,signal});
  return signal;
};
const verify=async(label,draft,prior)=>{
  const signal=await readAndCheck(label,draft);
  const review=await invoke(label+'-review','review',reviewRequest(draft,signal,prior));
  report.checks[label].review=review;return review;
};
try{
  for(const [key,messages] of Object.entries(planned)){
    const draft=await attempt(key,()=>invoke(key,'synthesize',{messages,validate:validateDraft}));
    if(draft)report.drafts[key]=draft;
  }
  const initial=report.drafts.C;
  if(initial)await attempt('D',async()=>{
    const review=await verify('C',initial);
    if(!review.issues.some(i=>i.severity==='important')){report.drafts.D=initial;report.decision='unchanged';return}
    const revision=await invoke('D','revise',revisionRequest(initial,review));
    report.drafts.D=revision;
    if(JSON.stringify(revision)===JSON.stringify(initial)){report.decision='unresolved';return}
    const after=await verify('D',revision,review.issues);
    report.decision=after.issues.some(i=>i.severity==='important')?'unresolved':'revised';
  });
  if(values.local)for(const [key,missing] of [['omission',true],['intact',false]])
    await attempt(key,()=>readAndCheck(key,control(missing)));
  if(values.repair)await attempt('targeted-repair',async()=>{
    const weak=control(true),entry=report.checks.omission;
    if(entry.signal.status!=='gap'){report.repair={decision:'missed'};return}
    const review=await invoke('omission-review','review',reviewRequest(weak,entry.signal));
    entry.review=review;
    if(!review.issues.some(i=>i.severity==='important')){report.repair={decision:'dismissed'};return}
    const draft=await invoke('restored','revise',revisionRequest(weak,review));
    const unchanged=weak.topics[0].summary.filter((_,i)=>i!==1).every(b=>draft.topics[0].summary.some(t=>t.text===b.text));
    report.repair={draft,unchanged,decision:'unchecked'};
    const after=await verify('restored',draft,review.issues);
    report.repair.decision=after.issues.some(i=>i.severity==='important')?'unresolved':
      report.checks.restored.signal.status==='supported'?'supported':'unconfirmed';
  });
}finally{
  const order=Object.keys(report.drafts);
  for(let i=order.length-1;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]]}
  report.order=order;await save('report.json',report);
  const content=order.map((k,i)=>{
    const {lead,topics:[t]}=report.drafts[k];
    return '<h2>稿件 '+(i+1)+'</h2>'+html(lead)+html(t.summary)+t.details.map(d=>'<details><summary>'+esc(d.title)+'</summary>'+html(d.blocks)+'</details>').join('');
  }).join('');
  await writeFile(join(out,'blind.html'),page('故障告警的判断 · 匿名对照','<small>真实模型输出　·　按随机顺序展示已生成的稿件。没有触发修订时两份稿件相同。</small>'+content));
  console.log(JSON.stringify({out,calls:report.usage.length,decision:report.decision,arms:Object.keys(report.drafts),failed:report.failures.map(f=>f.label)}));
}
if(report.failures.length||report.decision==='unresolved')process.exitCode=1;
