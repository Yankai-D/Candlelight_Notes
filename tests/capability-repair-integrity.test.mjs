import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { capabilityCases, capabilityFixture, capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { applyCapabilityReframe, applyCapabilityPatch, runCapabilityUnit } from '../server/ideal-tree/capability.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';

const observed = JSON.parse(await readFile(new URL('./fixtures/capability-repair-observed-v2.json', import.meta.url), 'utf8'));
const responses = review => review.findings.map(f => ({ findingId: f.id, disposition: 'changed', reason: '脚本声明已修订，用于验证程序是否发现正文实际未改。' }));

test('recorded repair that only changed source selection and citation IDs cannot pass as a content repair', () => {
  const { input, before, diagnosis } = observed;
  // Preserve the actual model output; add only the new response envelope for replay.
  const adapted = { ...observed.acceptedStructuralCandidate, responses: responses(diagnosis) };
  assert.throws(() => applyCapabilityReframe(input, before.frame, before.unit, diagnosis, adapted), error => {
    assert.equal(error.code, 'STAGE_CONTRACT');
    assert.deepEqual(error.issues.map(issue => issue.expected.findingId), ['G1', 'R1']);
    assert.deepEqual(error.issues.map(issue => issue.expected.target), ['block.mechanism', 'frame.judgment']);
    return true;
  });
});

test('reframe recovery errors identify the real nested output path, not a nonexistent top-level blocks array', () => {
  const { input, before, diagnosis } = observed;
  assert.throws(() => applyCapabilityReframe(input, before.frame, before.unit, diagnosis,
    { ...observed.attempts[0], responses: responses(diagnosis) }), error => {
    assert.equal(error.code, 'STAGE_CONTRACT');
    assert.deepEqual(error.issues[0].path, ['unit', 'blocks', 3, 'sourceIds']);
    return true;
  });
});

test('a local patch cannot satisfy a prose finding by replacing citations alone', () => {
  const { input, before } = observed;
  const review = { findings: [{ id: 'F1', target: 'block.uncertainty' }] };
  const block = before.unit.blocks.find(b => b.id === 'uncertainty');
  assert.throws(() => applyCapabilityPatch(input, before.frame, before.unit, review,
    { blocks: [{ ...block, sourceIds: ['Sspec', 'Scase'] }], responses: responses(review) }), /尚未落实/);
});

test('reordering sources or renaming an untouched paragraph is not a change to the flagged content', () => {
  const { input, before } = observed;
  const frame = structuredClone(before.frame); frame.evidence.reverse();
  const unit = structuredClone(before.unit); unit.blocks[1].id = 'renamed';
  const review = { findings: [
    { id: 'E1', target: 'frame.evidence.1.reason' },
    { id: 'E2', target: 'frame.evidence.0.reason' },
    { id: 'G1', target: 'block.mechanism' },
  ] };
  assert.throws(() => applyCapabilityReframe(input, before.frame, before.unit, review, { frame, unit, responses: responses(review) }), error => {
    assert.deepEqual(error.issues.map(i => i.expected.findingId), ['E1', 'E2', 'G1']); return true;
  });
});

const input = capabilityCases[0].input, fixture = capabilityFixture(input);
function objection(ctx) {
  const accepted = capabilityReviewFixture(ctx);
  return { ...accepted, verdict: 'revise', checks: { ...accepted.checks, reasoning: { status: 'fail', reason: '预设争议，只用于测试作者异议的处理。' } },
    findings: [{ id: 'F1', category: 'reasoning', target: 'block.P2', quote: ctx.unit.blocks[1].text,
      problem: '预设审查意见。', repair: '预设修改要求。', sourceIds: [] }],
    resolutions: ctx.previous ? [{ findingId: 'F1', status: 'unresolved', reason: '测试中继续保留同一争议。' }] : [] };
}
function provider(alwaysDisagree = false) {
  const calls = [];
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); const ctx = JSON.parse(messages[1].content); calls.push({ stage, ctx });
    if (stage === 'capability-frame') return JSON.stringify(fixture.frame);
    if (stage === 'capability-compose') return JSON.stringify(fixture.unit);
    if (stage === 'capability-patch') return JSON.stringify({ blocks: [], responses: [{ findingId: 'F1', disposition: 'disputed', reason: '根据原任务，该句已经明确限定推断范围；不接受把有限结论删除的建议。' }] });
    return JSON.stringify(ctx.previous && !alwaysDisagree ? capabilityReviewFixture(ctx) : objection(ctx));
  };
  complete.identity = { model: 'dispute-protocol-fixture', endpoint: 'offline' };
  return { complete, calls };
}

test('a reasoned disagreement goes to review instead of forcing a false edit or marking itself resolved', async () => {
  const p = provider(); const job = await runCapabilityUnit({ input, complete: p.complete });
  assert.equal(job.status, 'model-reviewed'); assert.deepEqual(job.unit, fixture.unit);
  assert.equal(job.history[0].responses[0].disposition, 'disputed');
  assert.deepEqual(p.calls.at(-1).ctx.repairResponses, job.history[0].responses);
  assert.equal(p.calls.at(-1).stage, 'capability-review');
  assert.equal(job.review.resolutions[0].status, 'resolved'); assert.equal(p.calls.length, 5);
});

test('the same unchanged candidate and disputed targets cannot trigger endless reviews', async () => {
  const p = provider(true); let checkpoint;
  await assert.rejects(runCapabilityUnit({ input, complete: p.complete, saveCheckpoint: state => { checkpoint = state; } }), { code: 'CAPABILITY_NO_PROGRESS' });
  assert.deepEqual(checkpoint.unit, fixture.unit); assert.equal(checkpoint.history.length, 1);
  assert.ok(p.calls.length <= 6);
});
