import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateRepairProposal, validateRepairVerification, repairVerificationMessages, runConsistencyRepair } from '../server/ideal-tree/capability-repair-loop.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';
import { consistencyMessages, validateConsistency } from '../server/ideal-tree/capability-consistency.mjs';
const observed=JSON.parse(await readFile(new URL('./fixtures/capability-local-edit-observed-v1.json',import.meta.url),'utf8'));
test('actual local edits and collateral responses replay without dropping prose or another formatting call',()=>{
  const {input,candidate,diagnosis,raw}=observed,wire=JSON.parse(raw),before=structuredClone(wire);
  const value=validateRepairProposal(input,candidate,diagnosis,wire);
  assert.deepEqual(wire,before);assert.equal(value.edits.length,5);assert.equal(value.responses.length,5);
  const partial=wire.edits.find(e=>e.target==='block.judgment'),original=candidate.unit.blocks.find(b=>b.id==='judgment').text;
  assert.notEqual(partial.before,original);assert.equal(value.candidate.unit.blocks.find(b=>b.id==='judgment').text,original.replace(partial.before,partial.after));
  for(const block of candidate.unit.blocks.filter(b=>!wire.edits.some(e=>e.target===`block.${b.id}`)))assert.deepEqual(value.candidate.unit.blocks.find(b=>b.id===block.id),block);
  const missing=structuredClone(wire);missing.responses.shift();assert.throws(()=>validateRepairProposal(input,candidate,diagnosis,missing));
  const unknown=structuredClone(wire);unknown.responses.push({target:'block.NOT_THERE',disposition:'changed',reason:'invented'});assert.throws(()=>validateRepairProposal(input,candidate,diagnosis,unknown));
  const ambiguous=structuredClone(wire);ambiguous.edits.find(e=>e.target==='block.judgment').before='测试';assert.throws(()=>validateRepairProposal(input,candidate,diagnosis,ambiguous));
});
test('walkthrough of an actual impossible transition must remain a located problem',()=>{
  const {input,candidate,diagnosis}=observed;validateConsistency(input,candidate.frame,candidate.unit,diagnosis);
  assert.ok(diagnosis.walkthroughs.some(w=>!w.matchesClaim));
  const bad=structuredClone(diagnosis);bad.checks.find(c=>c.target==='block.case').status='consistent';assert.throws(()=>validateConsistency(input,candidate.frame,candidate.unit,bad));
  const omitted=structuredClone(diagnosis);delete omitted.walkthroughs;assert.throws(()=>validateConsistency(input,candidate.frame,candidate.unit,omitted));
  const ctx=JSON.parse(consistencyMessages(input,candidate.frame,candidate.unit)[1].content);assert.equal(ctx.walkthroughTargets.length,1);
  assert.equal(ctx.walkthroughTargets[0].target,'block.case');assert.equal(ctx.expected,undefined);
});

test('explicitly resolved collateral does not force a second identical edit or a no-progress stop',async()=>{
  const {input,candidate,diagnosis,raw}=observed;let edits=0;
  const proposed=validateRepairProposal(input,candidate,diagnosis,raw);
  const verdict={binding:JSON.parse(repairVerificationMessages(input,candidate,diagnosis,proposed)[1].content).binding,
    decisions:diagnosis.checks.filter(c=>c.status!=='consistent').map(c=>({target:c.target,status:'resolved',reason:'Protocol fixture; not model evidence.',evidence:[]})),
    collateral:[{target:'block.judgment',quote:proposed.candidate.unit.blocks.find(b=>b.id==='judgment').text,status:'resolved',reason:'Additional related text has already changed.',evidence:[]}]};
  validateRepairVerification(input,candidate,diagnosis,proposed,verdict);
  const invalid=structuredClone(verdict);invalid.collateral[0].target='block.transfer';invalid.collateral[0].quote=candidate.unit.blocks.find(b=>b.id==='transfer').text;
  assert.throws(()=>validateRepairVerification(input,candidate,diagnosis,proposed,invalid));
  const result=await runConsistencyRepair({input,candidate,seedDiagnosis:diagnosis,complete:async(messages,stage)=>{
    await reserveExecutionCall();const ctx=JSON.parse(messages[1].content);
    if(stage==='capability-repair-proposal'){edits++;return raw;}
    if(stage==='capability-repair-verification')return JSON.stringify(verdict);
    assert.equal(stage,'capability-consistency');return JSON.stringify({binding:ctx.binding,
      walkthroughs:ctx.walkthroughTargets.map(c=>({target:c.target,quote:c.text,before:'Fixture',operation:'Fixture',after:'Fixture',matchesClaim:true})),
      checks:ctx.claims.map(c=>({target:c.target,status:'consistent',reason:'Protocol fixture only.',premise:[],repair:''}))});
  }});
  assert.equal(result.status,'consistency-rechecked');assert.equal(edits,1);assert.equal(result.history[0].committed,true);
});
