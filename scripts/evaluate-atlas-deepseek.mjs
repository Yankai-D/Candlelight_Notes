import { parseArgs } from 'node:util';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { deepseekArchive,studyDeepSeek } from '../evals/atlas/benchmark/deepseek.mjs';
import { protocol } from '../evals/atlas/benchmark/deepseek-session.mjs';
import { deepseekHTML } from '../evals/atlas/benchmark/deepseek-report.mjs';
import { openSettingsStore } from '../server/settings-store.mjs';

const {values}=parseArgs({options:{live:{type:'boolean'},resume:{type:'boolean'},out:{type:'string'}}});
if(values.resume&&(!values.out||!values.live))throw new Error('续跑需要 --live 以及原输出目录 --out。');
const out=resolve(values.out||'artifacts/atlas-deepseek/'+Date.now());
if(!values.resume){await mkdir(dirname(out),{recursive:true});await mkdir(out)}
const journal=join(out,'progress.jsonl');
const append=event=>appendFileSync(journal,JSON.stringify(event)+'\n','utf8');
let config,prior;
if(values.live){
  config=(await openSettingsStore({path:'.env'})).current;
  if(values.resume){
    const [header,...events]=(await readFile(journal,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
    prior={...header,records:{},usage:[]};
    for(const event of events){
      if(event.usage)prior.usage.push(event.usage);
      else prior.records[event.hash]=event.record;
    }
  }else{
    if(!/^deepseek-[a-z0-9._-]{1,60}$/.test(config.model))throw new Error('需要已配置的 DeepSeek 模型');
    append({protocol,model:config.model});
  }
}else prior=await deepseekArchive();
const {report,trace}=await studyDeepSeek({prior,live:values.live,config,signal:AbortSignal.timeout(6*60*1000),
  progress:(stage,usage)=>console.log(stage,JSON.stringify(usage)),
  onEvent:event=>{
    append(event);
    if(event.usage?.n%30===0)console.log(event.usage.stage,event.usage.n);
  }});
await writeFile(join(out,'trace.json'),JSON.stringify(trace)+'\n');
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
await writeFile(join(out,'index.html'),deepseekHTML(report));
console.log(join(out,'index.html'));
