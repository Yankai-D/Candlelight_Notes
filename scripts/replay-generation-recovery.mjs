// npm run eval:recovery:replay -- <generation-run.json> [...]
// Offline, per-stage regression gate for complete DeepSeek generation logs.
// Never send requests, use a saved diagnostic answer or write a checkpoint.
import { readFile } from 'node:fs/promises';
import { buildMessages, runModel } from '../server/harness.mjs';

// One original response per stage plus its direct retries. Partition
// children have their own entries. Fail closed on missing/ambiguous traces.
function trace(record) {
  if (record.resumedFrom || !record.execution?.stages) throw new Error('incomplete');
  const calls = record.calls.filter(c=>c.stage!=='recovery-plan');
  let position=0;
  const cases=[];
  for (const [key,stage] of Object.entries(record.execution.stages)) {
    const retries=stage.history.filter(h=>['repair','reframe','refresh-binding'].includes(h.strategy)).length;
    const replies=calls.slice(position,position+1+retries);
    if (replies.length!==1+retries || replies.some(c=>c.stage!==stage.stage || typeof c.content!=='string' || c.finishReason!=='stop'))
      throw new Error('alignment');
    if (stage.history.length) cases.push({key,stage:stage.stage,replies});
    position+=replies.length;
  }
  if (position!==calls.length) throw new Error('unmapped calls');
  return cases;
}

async function replay(record, {key,stage,replies}) {
  const checkpoint=structuredClone(record.execution);
  const keys=Object.keys(checkpoint.stages), offset=keys.indexOf(key);
  for (const id of keys.slice(offset)) delete checkpoint.stages[id];
  const controller=new AbortController();
  let requested, accepted=false, used=0, diagnostics=0, reused=0;
  const fetcher=async()=>{
    if (requested==='recovery-plan') diagnostics++;
    if (reused!==offset || requested!==stage || used===replies.length) {
      controller.abort();
      controller.signal.throwIfAborted();
    }
    return Response.json({choices:[{finish_reason:'stop',message:{content:replies[used++].content}}]});
  };
  try {
    await runModel({model:record.model,baseUrl:'https://api.deepseek.com',apiKey:'offline'},
      buildMessages(structuredClone(record.request)),controller.signal,fetcher,{
        checkpoint,
        onRequest(info){requested=info.stage;},
        onCompletion(event){if (event.phase==='execution' && event.status==='reused') reused++;},
        saveCheckpoint(state) {
          if (state.stages[key]?.status==='accepted' && used && reused===offset) {
            accepted=true;
            controller.abort(); // Stop before an unrelated step can request anything.
          }
        },
      });
  } catch (error) {
    if (!controller.signal.aborted || error.name!=='AbortError') accepted=false;
  }
  return {accepted,diagnostics,retries:Math.max(0,used-1)};
}

const paths=process.argv.slice(2);
if (!paths.length) throw new Error('Supply at least one complete generation-run JSON file.');
for (const [index,path] of paths.entries()) {
  const report={log:index+1,stages:0,accepted:0,originalDiagnostics:0,diagnostics:0,retries:0,unsupported:0};
  try {
    const run=JSON.parse(await readFile(path,'utf8'));
    if (run.format!=='candlelight-generation-run-v1') throw new Error('format');
    for (const record of run.records) {
      if (record.request.action!=='generate') continue;
      const plans=record.calls.filter(c=>c.stage==='recovery-plan').length;
      report.originalDiagnostics+=plans;
      if (!plans && !record.events.some(e=>e.status==='validation-failed')) continue;
      try {
        const cases=trace(record);
        if (!cases.length) throw new Error('no recovery trace');
        for (const item of cases) {
          const result=await replay(record,item);
          report.stages++;
          if (result.accepted) report.accepted++;
          report.diagnostics+=result.diagnostics;
          report.retries+=result.retries;
        }
      } catch { report.unsupported++; }
    }
  } catch { report.unsupported++; }
  console.log(JSON.stringify(report));
  if (report.unsupported || !report.stages || report.accepted!==report.stages || report.diagnostics) process.exitCode=1;
}
