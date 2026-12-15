import { readFile } from 'node:fs/promises';
import { benchmark,digest,suite } from './protocol.mjs';
import { score,compare } from './score.mjs';
import { localConfig,localCompletion } from '../local-model.mjs';

const model=localConfig.model;
export async function archive(variant){
  const {controls,suite,model,temperature,seed,...groups}=JSON.parse(await readFile(new URL('replay.json',import.meta.url),'utf8'));
  return {suite,model,temperature,seed,records:{...controls,...groups[variant]}};
}

export async function evaluate({variant='current',prior,previous,signal,live=false,checkpoint}){
  if(prior&&(prior.model!==model||prior.suite!==suite))throw new Error('模型或题库不同，不能复用。');
  if(previous){
    if(previous.model!==model)throw new Error('对照需要使用相同的模型。');
    score(previous);
  }
  const trace={suite,model,temperature:0,seed:17,records:{}};
  let calls=0,tokens=0;
  async function invoke(key,{messages,validate}){
    const max_tokens=key.startsWith('write-')?3072:512;
    const hash=digest({model,messages,max_tokens,temperature:trace.temperature,seed:trace.seed});
    let entry=prior?.records[key];
    if(entry?.hash!==hash){
      if(!live)throw new Error('离线记录缺失或请求已经变化，无法复用 '+key);
      const response=await localCompletion({model,messages,max_tokens,stream:false},signal);
      if(!response.ok)throw new Error('本地模型返回 HTTP '+response.status);
      const {usage,choices}=await response.json();
      const choice=choices[0];
      if(choice.finish_reason!=='stop')throw new Error('生成未完成 '+key);
      entry={hash,raw:JSON.parse(choice.message.content),tokens:usage.total_tokens};
      calls++;tokens+=entry.tokens;
    }
    if(!Number.isSafeInteger(entry.tokens)||entry.tokens<0)throw new Error('用量记录无效 '+key);
    const parsed=validate(entry.raw);
    trace.records[key]=entry;
    if(live)await checkpoint?.(key,trace);
    return parsed;
  }
  const run={...await benchmark(invoke,variant),model};
  const summary=score(run),comparison=previous?compare(previous,run):undefined;
  const records=Object.entries(trace.records);
  const usage=prefix=>records.filter(([k])=>k.startsWith(prefix)).reduce((sum,[,r])=>sum+r.tokens,0);
  const report={...run,variant,summary,comparison,
    previous:previous?{summary:score(previous),answers:previous.answers,texts:previous.texts}:undefined,
    calls,tokens,requests:records.length,recordedTokens:usage(''),writingTokens:usage('write-'),
    controls:records.filter(([key])=>/^(none|source)-/.test(key)).length,
    corrections:records.filter(([key])=>key.endsWith('-correction')).map(([key])=>key)};
  return {report,trace};
}
