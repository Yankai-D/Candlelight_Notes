import { parseArgs } from 'node:util';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { dirname,resolve,join } from 'node:path';
import { auditArchive,evaluateQuality } from '../evals/atlas/benchmark/quality.mjs';
import { qualityHTML } from '../evals/atlas/benchmark/quality-report.mjs';

const {values}=parseArgs({options:{out:{type:'string'},trace:{type:'string'},variant:{type:'string'},
  local:{type:'boolean'},reuse:{type:'string'},fresh:{type:'boolean'}}});
if(values.variant&&!values.trace)throw new Error('--variant 需要同时提供 --trace 对应的写作与阅读记录。');
if(values.fresh&&(!values.local||values.reuse))throw new Error('--fresh 仅用于本地重新评测，不能与 --reuse 同用。');
const load=async path=>JSON.parse(await readFile(path,'utf8'));
const input=values.trace?await load(values.trace):undefined;
const prior=values.fresh?undefined:values.reuse?await load(values.reuse):await auditArchive();
const out=resolve(values.out||'artifacts/atlas-audit/'+Date.now());
await mkdir(dirname(out),{recursive:true});await mkdir(out);
const save=(file,data)=>writeFile(join(out,file),JSON.stringify(data,null,2)+'\n');
const {report,trace}=await evaluateQuality({input,variant:values.variant,prior,live:values.local,
  signal:AbortSignal.timeout(20*60*1000),checkpoint:trace=>save('audit-trace.json',trace)});
await save('audit-trace.json',trace);
await save('audit.json',report);
await writeFile(join(out,'index.html'),qualityHTML(report));
console.log(JSON.stringify({usage:report.usage,summary:report.evaluated.summary,controls:report.matched.summary,
  paired:report.comparisons.summary.actual}));
console.log(join(out,'index.html'));
