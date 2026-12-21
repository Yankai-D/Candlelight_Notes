import { runModel } from '../../../server/harness.mjs';
import { escapeJSONSequences,jsonStringEscapes } from '../../../server/json-escape-patch.mjs';
import { digest } from './protocol.mjs';

export const protocol='atlas-deepseek-pilot-1';
const official=/^https:\/\/api\.deepseek\.com(\/v1)?\/?$/;
const namePattern=/^deepseek-[a-z0-9._-]{1,60}$/;
const count=n=>Number.isSafeInteger(n)&&n>=0?n:0;
const stages={write:'atlas-synthesize',apply:'atlas-transfer-apply',audit:'atlas-review'};
const budgets={write:2400,apply:96,audit:384};

// Evaluation-only recovery. Repair literal TeX inside a complete pair of
// under-escaped delimiters in a prose value. Never unescape an entire reply.
export function decodeDraft(raw){
  try{return {value:JSON.parse(raw),repaired:0}}catch(error){
    let repaired=0;
    const fixed=raw.replace(/"text"\s*:\s*"(?:[^"\\]|\\.)*"/gu,field=>field.replace(
      /(?<!\\)\\\((?:[^"\\]|\\[^()[\]"])*\\\)|(?<!\\)\\\[(?:[^"\\]|\\[^()[\]"])*\\\]/gu,span=>{
        const token='"'+span+'"',inventory=jsonStringEscapes(token);
        // The shared repair inventory intentionally ignores standalone JSON
        // controls. Reject spans containing them instead of treating a tab
        // or newline as part of a recovered TeX expression.
        if(/(?<!\\)\\[bfnrt](?![a-zA-Z])/.test(span))return span;
        if(inventory.some(t=>t.validJSONPrefix&&!/^\\(?:times|text|frac|beta|theta|right|begin|neq|nabla|rho|sqrt|rightarrow)$/.test(t.sequence)))return span;
        repaired++;
        return escapeJSONSequences(token,inventory.map(t=>t.sequence)).slice(1,-1);
      }));
    if(!repaired)throw error;
    return {value:JSON.parse(fixed),repaired};
  }
}

// Only fixed, synthetic requests can reach this adapter via the CLI. Neither
// the headers nor the settings object are part of a checkpoint or report.
export function deepseekSession({config,prior,signal,fetcher=fetch,onEvent,live=false}={}){
  if(live&&(!official.test(config?.baseUrl)||!config.apiKey?.trim()))throw new Error('评测仅支持项目中配置的 DeepSeek 官方连接。');
  const model=live?config.model:prior?.model;
  if(!namePattern.test(model)||prior&&(prior.protocol!==protocol||prior.model!==model))throw new Error('模型或评测协议不匹配。');
  const trace={protocol,model,records:{},usage:[...(prior?.usage??[])]};
  const pending=new Map(),start=trace.usage.length,math=new Map();
  const emit=event=>onEvent?.(event);
  let attempts=start;
  async function complete(stage,messages,hash,max,repair){
    if(!live)throw new Error('离线记录缺失或请求有变化，未调用模型。'+stage+' '+hash.slice(0,12));
    const transport=async(url,opts)=>{
      if(url!==config.baseUrl.replace(/\/$/,'')+'/chat/completions'||!official.test(config.baseUrl))throw new Error('非官方评测连接。');
      if(attempts>=40)throw new Error('本次小样本评测已发出 40 次请求。');
      const n=++attempts;
      const body=JSON.parse(opts.body);
      body.temperature=0;
      body.max_tokens=Math.min(body.max_tokens,max);
      const item={n,stage,hash,repair,status:0,prompt:0,completion:0,cached:0};
      try{
        const result=await fetcher(url,{...opts,redirect:'error',body:JSON.stringify(body)});
        item.status=result.status;
        if(result.ok){
          const data=await result.clone().json();
          const u=data.usage;
          item.prompt=count(u?.prompt_tokens);
          item.completion=count(u?.completion_tokens);
          item.cached=count(u?.prompt_cache_hit_tokens);
          if(namePattern.test(data.model))item.served=data.model;
        }
        return result;
      }finally{
        trace.usage.push(item);
        await emit({usage:item});
      }
    };
    const raw=await runModel(config,messages,signal,transport,{action:stages[stage],retryDelays:[1200]});
    // Keep the ungraded output. Offline evaluation must validate and rescore it.
    const record={stage,raw};
    trace.records[hash]=record;
    await emit({hash,record});
    return record;
  }
  async function request(stage,{messages,validate},repair=false){
    if(!Object.hasOwn(stages,stage))throw new Error('未知评测阶段');
    signal?.throwIfAborted();
    const max=budgets[stage];
    const hash=digest({protocol,model,messages,max,temperature:0,thinking:'disabled',format:'json_object',stage});
    let entry=trace.records[hash]??prior?.records?.[hash];
    if(!entry){
      if(!pending.has(hash))pending.set(hash,complete(stage,messages,hash,max,repair).finally(()=>pending.delete(hash)));
      entry=await pending.get(hash);
    }
    if(entry.stage!==stage||typeof entry.raw!=='string')throw new Error('无效的评测记录');
    trace.records[hash]=entry;
    try{
      const {value:parsed,repaired}=stage==='write'?decodeDraft(entry.raw):{value:JSON.parse(entry.raw)};
      if(repaired)math.set(hash,repaired);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('不是 JSON 对象');
      return validate(parsed);
    }catch(error){
      // A wrong answer is valid data and is never retried. The writer has
      // its own shared shape correction in writeDraft.
      if(repair||stage==='write')throw new Error('评测格式错误 '+stage+' '+hash.slice(0,12),{cause:error});
      const [system,...rest]=messages;
      const content='上次回复未通过 JSON 格式校验。请严格按照要求的字段名称、数据类型、枚举和取值范围，输出完整 JSON 对象。\n'+system.content;
      return request(stage,{messages:[{...system,content},...rest],validate},true);
    }
  }
  const usage=()=>{
    const sum=key=>trace.usage.reduce((s,row)=>s+count(row[key]),0);
    return {calls:trace.usage.length-start,requests:trace.usage.length,records:Object.keys(trace.records).length,
      prompt:sum('prompt'),completion:sum('completion'),cached:sum('cached'),tokens:sum('prompt')+sum('completion'),
      repairs:trace.usage.filter(r=>r.repair).length,formulaEscapes:[...math.values()].reduce((a,b)=>a+b,0),
      missingUsage:trace.usage.filter(r=>r.status===200&&!r.prompt).length,
      served:[...new Set(trace.usage.map(r=>r.served).filter(Boolean))]};
  };
  return {request,trace,usage};
}
