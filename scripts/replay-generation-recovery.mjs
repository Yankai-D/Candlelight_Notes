// npm run eval:recovery:replay -- <generation-run.json> [...]
// Offline, per-stage regression gate for complete DeepSeek generation logs.
// Never send requests, use a saved diagnostic answer or write a checkpoint.
import { readFile } from 'node:fs/promises';
import { buildMessages, runModel, validateResult } from '../server/harness.mjs';
import { executionScope, executionBinding } from '../server/execution.mjs';
import { reviewNoteSegment } from '../server/note-review.mjs';
import { candidateDigest } from '../server/note-revision.mjs';

// An updated PDF locator can change the digest and trigger of a historical
// review. Exercise that old review anyway, using its verified draft,
// never count a skipped review as a pass. Only tolerate an empty historical
// quote where the current locator recovered an exact span.
function archivedReview(record, stage) {
  if (stage !== 'note-review') return;
  const steps = Object.values(record.execution.stages);
  if (steps[0]?.stage !== 'generate' || steps[1]?.stage !== 'note-review' || steps.filter(s=>s.stage==='generate').length !== 1) return;
  const request = record.request;
  const input = JSON.parse(record.calls.find(c=>c.stage==='note-review').messages[1].content);
  if (input.reviewTriggers?.length !== 1 || input.reviewTriggers[0] !== 'SOURCE_QUOTE_MISMATCH') return;
  const generated = JSON.parse(steps[0].raw), candidate = validateResult(request, generated);
  if (input.blocks.length !== candidate.blocks.length) return;
  const original = JSON.parse(steps[1].raw).candidateDigest;
  if (candidateDigest(candidate) === original) return;
  for (const block of input.blocks) if (block.sourceQuote === '') candidate.blocks[block.index].sourceQuote = '';
  if (candidateDigest(candidate) !== original) throw new Error('unverified archived draft');
  return {request,candidate,triggers:input.reviewTriggers};
}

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
  const archived = archivedReview(record,stage);
  try {
    const config = {model:record.model,baseUrl:'https://api.deepseek.com',apiKey:'offline'};
    const messages = buildMessages(structuredClone(record.request));
    const options = {
        checkpoint,
        onRequest(info){requested=info.stage;},
        onCompletion(event){if (event.phase==='execution' && event.status==='reused') reused++;},
        saveCheckpoint(state) {
          if (state.stages[key]?.status==='accepted' && used && reused===offset) {
            accepted=true;
            controller.abort(); // Stop before an unrelated step can request anything.
          }
        },
    };
    if (!archived) await runModel(config,messages,controller.signal,fetcher,options);
    else {
      const {request} = archived;
      const binding = { model:config.model, endpoint:config.baseUrl, messages:executionBinding(messages),
        documentId:request.documentId, notebookId:request.notebookId, revision:request.revision,
        workflowId:request.workflow?.id, planningId:request.planningId, reviewPolicy:request.workflow?.reviewPolicy };
      reused = 1; // Verified the sole generation above, now enter its first review.
      await executionScope({binding,state:checkpoint,save:options.saveCheckpoint,event:options.onCompletion},
        ()=>reviewNoteSegment({...archived,signal:controller.signal,event:()=>{},consumeRepair:()=>{},
          validate:value=>{
            const checked=validateResult(request,value);
            // Earlier patches kept only already-matching quotes. Apply that
            // historical rule so revision stage keys still have to match.
            for (const [i,block] of checked.blocks.entries()) {
              if (block.sourceQuote !== value.blocks[i].sourceQuote) block.sourceQuote='';
            }
            return checked;
          },complete:async(_,action)=>{
            requested=action;
            return (await (await fetcher()).json()).choices[0].message.content;
          }}));
    }
  } catch (error) {
    if (!controller.signal.aborted || error.name!=='AbortError') accepted=false;
  }
  return {accepted,diagnostics,retries:Math.max(0,used-1),archived:Boolean(archived)};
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
          if (result.archived) report.archivedReviewStages=(report.archivedReviewStages || 0)+1;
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
