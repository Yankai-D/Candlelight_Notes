import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capabilityCases, capabilityFixture } from '../evals/capabilities/cases.mjs';
import { consistencyClaims } from '../server/ideal-tree/capability-consistency.mjs';
import { taskFitMessages, validateTaskFit } from '../server/ideal-tree/capability-task-fit.mjs';
import { digest } from '../server/ideal-tree/capability.mjs';
import { runConsistencyRepair, repairProposalMessages, repairVerificationMessages } from '../server/ideal-tree/capability-repair-loop.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';
const input = capabilityCases[0].input, candidate = capabilityFixture(input);
function diagnosed(value = candidate, bad = false) {
  return { binding: digest({ input, ...value }), checks: consistencyClaims(value.frame, value.unit).map(c => ({ target: c.target,
    status: bad && c.target === 'block.P2' ? 'nonanswer' : 'sufficient', decisionImpact: 'Protocol fixture only; does not measure task fit.', reason: 'Fixture only.',
    premise: bad && c.target === 'block.P2' ? [{ location: 'problem', quote: input.problem }] : [], repair: bad && c.target === 'block.P2' ? 'Explain the requested relation.' : '' })) };
}
test('task-fit protocol binds defects to original requirements and does not impose length, keywords or exercise quotas', () => {
  const good = diagnosed(); validateTaskFit(input, candidate.frame, candidate.unit, good);
  const bad = diagnosed(candidate, true); validateTaskFit(input, candidate.frame, candidate.unit, bad);
  for (const mutate of [v => v.binding = 'x'.repeat(64), v => v.checks.pop(),
    v => v.checks.at(-1).premise = [], v => v.checks.at(-1).premise[0].quote = 'invented requirement',
    v => v.checks[0].repair = 'Expand correct text']) {
    const invalid = structuredClone(bad); mutate(invalid); assert.throws(() => validateTaskFit(input, candidate.frame, candidate.unit, invalid));
  }
  const echoed = structuredClone(good); echoed.checks[0].text = candidate.frame.judgment;
  assert.deepEqual(validateTaskFit(input, candidate.frame, candidate.unit, echoed), good);
  const ctx = JSON.parse(taskFitMessages(input, candidate.frame, candidate.unit)[1].content);
  assert.equal(ctx.expected, undefined); assert.deepEqual(ctx.input, input);
  const reordered = { problem: input.problem, sources: input.sources, profile: input.profile, scenarioOrigin: input.scenarioOrigin, goal: input.goal };
  assert.equal(JSON.parse(taskFitMessages(reordered, candidate.frame, candidate.unit)[1].content).binding, ctx.binding,
    'JSON property insertion order must not break diagnosis handoff to the normalized repair task');
  validateTaskFit(reordered, candidate.frame, candidate.unit, bad);
});
test('a model diagnosis can seed task-fit repair; an interrupted proposal resumes under the same policy without re-diagnosing', async () => {
  let checkpoint, failOnce = true; const stages = [], seed = diagnosed(candidate, true);
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); stages.push(stage); const ctx = JSON.parse(messages[1].content);
    if (stage === 'capability-repair-proposal') {
      if (failOnce) { failOnce = false; throw Object.assign(new Error('fixture network failure'), { code: 'MODEL_NETWORK' }); }
      return JSON.stringify({ binding: ctx.binding, edits: [{ target: 'block.P2', before: checkpoint.candidate.unit.blocks[1].text, after: 'Explicit fixture explanation.' }],
        responses: [{ target: 'block.P2', disposition: 'changed', reason: 'WRITER_RATIONALE_NOT_EVIDENCE' }] });
    }
    if (stage === 'capability-repair-verification') {
      assert.ok(messages[0].content.includes('任务适配'));
      assert.ok(!JSON.stringify(ctx).includes('WRITER_RATIONALE_NOT_EVIDENCE'));
      return JSON.stringify({ binding: ctx.binding, decisions: [{ target: 'block.P2', status: 'resolved', reason: 'Fixture check only.', evidence: [] }], collateral: [] });
    }
    assert.equal(stage, 'capability-task-fit'); return JSON.stringify(diagnosed(checkpoint.candidate));
  };
  complete.identity = { model: 'fixture', endpoint: 'offline' };
  await assert.rejects(runConsistencyRepair({ input, candidate, seedDiagnosis: seed, reviewPolicy: 'task-fit', complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'MODEL_NETWORK' });
  assert.deepEqual(checkpoint.diagnosis, seed);
  await assert.rejects(runConsistencyRepair({ input, candidate, checkpoint, reviewPolicy: 'consistency', complete }), { code: 'CAPABILITY_BINDING_CHANGED' });
  const result = await runConsistencyRepair({ input, candidate, checkpoint, complete, saveCheckpoint: s => { checkpoint = s; } });
  assert.equal(result.status, 'task-fit-rechecked'); assert.equal(stages.filter(s => s === 'capability-task-fit').length, 1);
  await assert.rejects(runConsistencyRepair({ input, candidate, seedDiagnosis: diagnosed(), reviewPolicy: 'task-fit', complete }), /pre-approve/);
});
test('task-fit verification stays separate from the default consistency-only review policy', () => {
  const d = diagnosed(candidate, true), proposed = { candidate };
  const ordinary = repairVerificationMessages(input, candidate, d, proposed)[0].content;
  const scoped = repairVerificationMessages(input, candidate, d, proposed, { reviewPolicy: 'task-fit' })[0].content;
  assert.ok(scoped.includes('事实不矛盾不是自动通过')); assert.ok(!ordinary.includes('事实不矛盾不是自动通过'));
  assert.ok(repairProposalMessages(input, candidate, d, null, { reviewPolicy: 'task-fit' })[0].content.includes('面向读者的实际正文只有'));
});
