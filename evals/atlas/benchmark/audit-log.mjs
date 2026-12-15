import { digest } from './protocol.mjs';
import { localConfig,localCompletion } from '../local-model.mjs';

export function auditSession(version,max_tokens,{live=false,signal,prior,checkpoint}={}){
  const model=localConfig.model;
  if(prior&&(prior.model!==model||Object.entries(version).some(([key,value])=>prior[key]!==value)))
    throw new Error('复核记录与当前标准或模型不兼容。');
  const trace={model,...version,records:{}};
  const usage={trace,calls:0,tokens:0};
  async function request({messages,validate}){
    const body={model,messages,max_tokens,stream:false};
    const key=digest({...body,temperature:0,seed:17});
    let entry=trace.records[key]??prior?.records[key];
    if(!entry){
      if(!live)throw new Error('正文或复核请求不匹配，未进行网络调用。'+key.slice(0,12));
      const response=await localCompletion(body,signal);
      if(!response.ok)throw new Error('本地模型返回 HTTP '+response.status);
      const {usage:count,choices}=await response.json();
      if(choices[0].finish_reason!=='stop')throw new Error('复核返回不完整');
      entry={raw:JSON.parse(choices[0].message.content),tokens:count.total_tokens};
      usage.calls++;usage.tokens+=entry.tokens;
    }
    if(!Number.isSafeInteger(entry.tokens)||entry.tokens<0)throw new Error('无效的复核用量');
    const parsed=validate(entry.raw);
    trace.records[key]=entry;
    if(live)await checkpoint?.(trace);
    return parsed;
  }
  return {request,usage};
}
