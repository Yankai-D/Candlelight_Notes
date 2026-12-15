import { parseArgs } from 'node:util';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { dirname,resolve,join } from 'node:path';
import { evaluateRevisions,revisionArchive,conditions } from '../evals/atlas/benchmark/revisions.mjs';
import { revisionHTML } from '../evals/atlas/benchmark/revision-report.mjs';

const {values}=parseArgs({options:{out:{type:'string'},local:{type:'boolean'},reuse:{type:'string'}}});
const prior=values.reuse?JSON.parse(await readFile(values.reuse,'utf8')):values.local?undefined:await revisionArchive();
const out=resolve(values.out||'artifacts/atlas-revisions/'+Date.now());
await mkdir(dirname(out),{recursive:true});
await mkdir(out);
const save=(file,data)=>writeFile(join(out,file),JSON.stringify(data,null,2)+'\n');
const {report,trace}=await evaluateRevisions({prior,live:values.local,signal:AbortSignal.timeout(15*60*1000),
  checkpoint:trace=>save('trace.json',trace)});
await save('trace.json',trace);
await save('report.json',report);
await writeFile(join(out,'index.html'),revisionHTML(report));
const stable=key=>Object.fromEntries(conditions.map(name=>[name,report[key][name].all]));
console.log(JSON.stringify({usage:report.usage,choices:stable('choices'),applied:stable('applied'),
  evidenced:stable('evidenced'),changes:report.changes}));
console.log(join(out,'index.html'));
