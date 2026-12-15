import { parseArgs } from 'node:util';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join,resolve,dirname } from 'node:path';
import { archive,evaluate } from '../evals/atlas/benchmark/replay.mjs';
import { variants } from '../evals/atlas/benchmark/variants.mjs';
import { reportHTML,overviewHTML } from '../evals/atlas/benchmark/report.mjs';

const {values}=parseArgs({options:{local:{type:'boolean'},out:{type:'string'},reuse:{type:'string'},compare:{type:'string'},variant:{type:'string'}}});
const out=resolve(values.out||'artifacts/atlas-benchmark/'+Date.now());
const load=async path=>JSON.parse(await readFile(path,'utf8'));
const all=!values.local&&!values.reuse&&!values.compare&&!values.variant;
const requested=values.variant??'current';
if(!Object.hasOwn(variants,requested))throw new Error('模板名称须为 current、checks 或 sample。');
await mkdir(dirname(out),{recursive:true});await mkdir(out);
const runs={};
for(const variant of all?Object.keys(variants):[requested]){
  const dir=all?join(out,variant):out;
  if(all)await mkdir(dir);
  const save=(file,data)=>writeFile(join(dir,file),JSON.stringify(data,null,2)+'\n');
  const prior=values.reuse?await load(values.reuse):values.local?null:await archive(variant);
  const previous=values.compare?await load(values.compare):runs.current;
  const {report,trace}=await evaluate({variant,prior,previous,signal:AbortSignal.timeout(20*60*1000),live:values.local,
    checkpoint:async(key,trace)=>{
      console.log(key);
      await save('trace.json',trace);
    }});
  await save('trace.json',trace);
  await save('report.json',report);
  await writeFile(join(dir,'index.html'),reportHTML(report));
  runs[variant]=report;
  const {all:stable,pairs,solo,batch}=report.summary.generated;
  console.log(JSON.stringify({variant,stable,pairs,solo,batch,calls:report.calls,tokens:report.tokens,changes:report.comparison?.generated}));
}
if(all)await writeFile(join(out,'index.html'),overviewHTML(runs));
console.log(join(out,'index.html'));
