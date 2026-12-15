import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capabilityCases, capabilityFixture } from '../evals/capabilities/cases.mjs';
import { consistencyClaims } from '../server/ideal-tree/capability-consistency.mjs';
import { repairProposalMessages, validateRepairProposal, repairVerificationMessages, validateRepairVerification, runConsistencyRepair } from '../server/ideal-tree/capability-repair-loop.mjs';
import { digest } from '../server/ideal-tree/capability.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';
const input = capabilityCases[0].input, candidate = capabilityFixture(input);
function diagnosis(value = candidate, bad = true) {
  return { binding: digest({ input, ...value }), checks: consistencyClaims(value.frame, value.unit).map(c => ({ target: c.target,
    status: bad && c.target === 'block.P2' ? 'contradiction' : 'consistent', reason: 'Protocol fixture, not semantic evidence.',
    premise: bad && c.target === 'block.P2' ? [{ location: 'problem', quote: input.problem }] : [], repair: bad && c.target === 'block.P2' ? 'UNTRUSTED_ADVICE_MARKER' : '' })) };
}
function proposal(value = candidate, d = diagnosis(value), after = 'A concrete replacement for fixture testing.') {
  return { binding: JSON.parse(repairProposalMessages(input, value, d)[1].content).binding,
    edits: [{ target: 'block.P2', before: value.unit.blocks[1].text, after }],
    responses: [{ target: 'block.P2', disposition: 'changed', reason: 'WRITER_JUSTIFICATION_MARKER' }] };
}
function verdict(original, d, p, status = 'resolved') {
  return { binding: JSON.parse(repairVerificationMessages(input, original, d, p)[1].content).binding,
    decisions: [{ target: 'block.P2', status, reason: 'Protocol fixture check.', evidence: [] }], collateral: [] };
}
test('verification sees actual replacement but not writer rationale or suggested repair, and validates binding, evidence and coverage', () => {
  const d = diagnosis(), p = validateRepairProposal(input, candidate, d, proposal());
  const messages = repairVerificationMessages(input, candidate, d, p);
  assert.ok(!JSON.stringify(messages).includes('WRITER_JUSTIFICATION_MARKER'));
  assert.ok(!JSON.stringify(messages).includes('UNTRUSTED_ADVICE_MARKER'));
  const accepted = verdict(candidate, d, p);
  validateRepairVerification(input, candidate, d, p, accepted);
  for (const mutate of [v => v.binding = 'x'.repeat(64), v => v.decisions = [],
    v => v.decisions[0].evidence.push({ location: 'problem', quote: 'invented premise' }),
    v => v.collateral.push({ target: 'block.absent', quote: 'invented', reason: 'fixture', evidence: [] }),
    v => v.decisions[0].status = 'dismissed']) {
    const invalid = structuredClone(accepted); mutate(invalid); assert.throws(() => validateRepairVerification(input, candidate, d, p, invalid));
  }
  const invalid = proposal(); invalid.edits[0].before = 'stale text'; assert.throws(() => validateRepairProposal(input, candidate, d, invalid));
});
test('a rejected proposal never changes the saved candidate; interruption resumes verification without re-diagnosing or redrafting', async () => {
  let checkpoint, interrupted = false; const stages = [];
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); stages.push(stage); const ctx = JSON.parse(messages[1].content);
    if (stage === 'capability-consistency') return JSON.stringify(diagnosis(checkpoint.candidate, !checkpoint.history.some(h => h.committed)));
    if (stage === 'capability-repair-proposal') {
      return JSON.stringify(proposal(checkpoint.candidate, checkpoint.diagnosis, ctx.rejected ? 'Second replacement, protocol fixture.' : 'First replacement, protocol fixture.'));
    }
    assert.equal(stage, 'capability-repair-verification');
    if (!interrupted) { interrupted = true; throw Object.assign(new Error('fixture disconnect'), { code: 'MODEL_NETWORK' }); }
    return JSON.stringify(verdict(checkpoint.candidate, checkpoint.diagnosis, checkpoint.pending,
      checkpoint.pending.candidate.unit.blocks[1].text.startsWith('First') ? 'unresolved' : 'resolved'));
  };
  complete.identity = { model: 'fixture', endpoint: 'offline' };
  await assert.rejects(runConsistencyRepair({ input, candidate, complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'MODEL_NETWORK' });
  assert.deepEqual(checkpoint.candidate, candidate); assert.ok(checkpoint.pending);
  const result = await runConsistencyRepair({ input, candidate, complete, checkpoint, saveCheckpoint: s => { checkpoint = s; } });
  assert.equal(result.status, 'consistency-rechecked');
  assert.equal(result.history.length, 2); assert.equal(result.history[0].committed, false); assert.equal(result.history[1].committed, true);
  assert.deepEqual(result.history[1].candidate, candidate, 'rejected draft never becomes source text');
  assert.equal(stages.filter(s => s === 'capability-consistency').length, 2);
  assert.equal(stages.filter(s => s === 'capability-repair-proposal').length, 2);
  await assert.rejects(runConsistencyRepair({ input: { ...input, goal: input.goal + ' changed' }, candidate, complete, checkpoint }), { code: 'CAPABILITY_BINDING_CHANGED' });
});
test('a verifier can dismiss a false finding and retain the original instead of forcing an unnecessary edit', async () => {
  let checkpoint;
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); const ctx = JSON.parse(messages[1].content);
    if (stage === 'capability-consistency') return JSON.stringify(diagnosis());
    if (stage === 'capability-repair-proposal') return JSON.stringify({ binding: ctx.binding, edits: [], responses: [{ target: 'block.P2', disposition: 'disputed', reason: 'Original premise supports the original claim.' }] });
    return JSON.stringify(verdict(candidate, checkpoint.diagnosis, checkpoint.pending, 'dismissed'));
  };
  const result = await runConsistencyRepair({ input, candidate, complete, saveCheckpoint: s => { checkpoint = s; } });
  assert.equal(result.status, 'diagnosis-disputed'); assert.deepEqual(result.candidate, candidate);
});
test('a repeated rejection gets one independent adjudication; confirmed errors stay uncommitted across resumes', async () => {
  let checkpoint, verifications = 0, adjudications = 0;
  const complete = async (messages, stage) => {
    await reserveExecutionCall();
    if (stage === 'capability-consistency') return JSON.stringify(diagnosis());
    if (stage === 'capability-repair-proposal') return JSON.stringify(proposal());
    if (stage === 'capability-repair-adjudication') { adjudications++; return JSON.stringify(verdict(candidate, checkpoint.diagnosis, checkpoint.history.at(-1).proposal, 'unresolved')); }
    verifications++; return JSON.stringify(verdict(candidate, checkpoint.diagnosis, checkpoint.pending, 'unresolved'));
  };
  await assert.rejects(runConsistencyRepair({ input, candidate, complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'CAPABILITY_NO_PROGRESS' });
  assert.equal(verifications, 1); assert.deepEqual(checkpoint.candidate, candidate);
  assert.equal(checkpoint.pending, undefined, 'a repeated rejected proposal must not become pending on resume');
  await assert.rejects(runConsistencyRepair({ input, candidate, complete, checkpoint, saveCheckpoint: s => { checkpoint = s; } }), { code: 'CAPABILITY_NO_PROGRESS' });
  assert.equal(verifications, 1, 'resuming cannot bypass cycle detection and pay to verify the same failed proposal');
  assert.equal(adjudications, 1, 'a previously settled identical dispute must not spend another adjudication call');
});

test('an interrupted independent adjudication can reject a false criticism and finish without another rewrite', async () => {
  let checkpoint, interrupted = false, proposals = 0, verifications = 0;
  const complete = async (messages, stage) => {
    await reserveExecutionCall();const ctx=JSON.parse(messages[1].content);
    if(stage==='capability-consistency')return JSON.stringify(diagnosis(checkpoint.candidate,checkpoint.candidate.unit.blocks[1].text===candidate.unit.blocks[1].text));
    if(stage==='capability-repair-proposal'){proposals++;return JSON.stringify(proposal());}
    if(stage==='capability-repair-verification'){verifications++;return JSON.stringify(verdict(candidate,checkpoint.diagnosis,checkpoint.pending,'unresolved'));}
    assert.equal(stage,'capability-repair-adjudication');assert.equal(ctx.verificationDispute.decisions.length,1);
    assert.ok(!JSON.stringify(ctx).includes('WRITER_JUSTIFICATION_MARKER'));
    if(!interrupted){interrupted=true;throw Object.assign(new Error('fixture disconnect'),{code:'MODEL_NETWORK'});}
    return JSON.stringify(verdict(candidate,checkpoint.diagnosis,checkpoint.history.at(-1).proposal,'resolved'));
  };
  await assert.rejects(runConsistencyRepair({input,candidate,complete,saveCheckpoint:s=>{checkpoint=s}}),{code:'MODEL_NETWORK'});
  assert.deepEqual(checkpoint.candidate,candidate);const written=proposals;
  const result=await runConsistencyRepair({input,candidate,complete,checkpoint,saveCheckpoint:s=>{checkpoint=s}});
  assert.equal(result.status,'consistency-rechecked');assert.equal(proposals,written);assert.equal(verifications,1);
  assert.equal(result.history.at(-1).committed,true);assert.equal(Object.keys(result.adjudications).length,1);
});
