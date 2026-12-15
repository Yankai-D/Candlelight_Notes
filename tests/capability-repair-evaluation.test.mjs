import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import { planCapabilityRepair, runCapabilityRepair } from '../evals/capabilities/repair-experiment.mjs';
import { capabilityReviewFixture, capabilityCases, capabilityFixture } from '../evals/capabilities/cases.mjs';
import { runCapabilityUnit } from '../server/ideal-tree/capability.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';
const observed = JSON.parse(await readFile(new URL('./fixtures/capability-repair-observed-v2.json', import.meta.url), 'utf8'));
const config = { apiKey: 'fixture-not-a-secret', model: 'transport-fixture', baseUrl: 'https://provider.invalid/v1' };
async function cleanup(directory) {
  const target = resolve(directory);
  assert.equal(dirname(target).toLowerCase(), resolve(tmpdir()).toLowerCase());
  assert.match(basename(target), /^capability-repair-/);
  await rm(target, { recursive: true, force: true });
}
function transport() {
  const requests = [];
  const fetcher = async (_url, options) => {
    const request = JSON.parse(options.body); requests.push(request);
    const context = JSON.parse(request.messages[1].content), system = request.messages[0].content;
    let result;
    if (system.includes('阶段 capability/reframe')) {
      result = { frame: structuredClone(context.frame), unit: structuredClone(context.unit),
        responses: context.review.findings.map(f => ({ findingId: f.id, disposition: 'changed', reason: '预设 fixture 修改，仅验证执行，不代表语义改善。' })) };
      for (const finding of context.review.findings) {
        if (finding.target.startsWith('block.')) result.unit.blocks.find(b => b.id === finding.target.slice(6)).text += ' 这是预设的测试替换。';
        else {
          const path = finding.target.slice(6).split('.'); let node = result.frame;
          for (const key of path.slice(0, -1)) node = node[key];
          node[path.at(-1)] += ' 这是预设的测试替换。';
        }
      }
    } else {
      assert.ok(system.includes('阶段 capability/review'), 'no tree, frame or compose request');
      result = capabilityReviewFixture(context);
    }
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }], usage: { prompt_tokens: 100, completion_tokens: 80 } }),
      { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetcher, requests };
}
test('repair evaluation separates blind diagnosis from supplied feedback and never pays to redraft or recreate a tree', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-repair-'));
  try {
    const plan = await planCapabilityRepair(observed), t = transport(), output = join(directory, 'run');
    const summary = await runCapabilityRepair(plan, { config, output, fetcher: t.fetcher, mode: 'transport-fixture' });
    assert.equal(t.requests.length, 3); assert.equal(summary.realModelCalls, 0); assert.equal(summary.qualityConclusion, null);
    assert.equal(summary.results[0].initialVerdict, 'accept'); assert.equal(summary.results[0].changedParagraphs, 0);
    assert.equal(summary.results[1].status, 'model-reviewed'); assert.ok(summary.results[1].changedParagraphs > 0);
    assert.ok(!JSON.stringify(t.requests[0]).includes(observed.diagnosis.findings[0].problem), 'no answer leakage into autonomous detection');
    assert.ok(JSON.stringify(t.requests[1]).includes(observed.diagnosis.findings[0].problem));
    assert.equal(JSON.parse(t.requests[2].messages[1].content).previous.findings.length, 3);
    const trace = await readFile(join(output, 'trace.json'), 'utf8'); assert.ok(!trace.includes(config.apiKey)); assert.ok(!trace.includes('Authorization'));
    assert.match(await readFile(join(output, 'review.html'), 'utf8'), /预设传输测试/);
    await assert.rejects(runCapabilityRepair(plan, { config, output, fetcher: t.fetcher }), { code: 'EEXIST' });
    assert.equal(t.requests.length, 3);
  } finally { await cleanup(directory); }
});
test('the shared evaluation ceiling retains repaired text when no call remains for semantic recheck', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-repair-'));
  try {
    const plan = await planCapabilityRepair(observed); plan.budget.maxCalls = 2; plan.budget.autonomousCalls = 1;
    const t = transport(), output = join(directory, 'run');
    const result = await runCapabilityRepair(plan, { config, output, fetcher: t.fetcher, mode: 'transport-fixture' });
    assert.equal(t.requests.length, 2); assert.equal(result.results[1].status, 'interrupted');
    const record = JSON.parse(await readFile(join(output, 'provided-diagnosis.json'), 'utf8'));
    assert.ok(record.checkpoint.history.length); assert.ok(record.changedParagraphs > 0);
    assert.equal(record.checkpoint.pendingReview, undefined, 'diagnosis clears only after correction commits');
  } finally { await cleanup(directory); }
});
test('frozen repair inputs and tooling identity are checked before requests', async () => {
  const plan = await planCapabilityRepair(observed), t = transport();
  const changed = structuredClone(plan); changed.specimen.input.goal += ' changed';
  await assert.rejects(runCapabilityRepair(changed, { config, output: 'unused', fetcher: t.fetcher }), /specimen changed/);
  const stale = structuredClone(plan); stale.runtime.fingerprint = 'old';
  await assert.rejects(runCapabilityRepair(stale, { config, output: 'unused', fetcher: t.fetcher }), /runtime changed/);
  assert.equal(t.requests.length, 0);
});

const input = capabilityCases[0].input, fixture = capabilityFixture(input);
function diagnosis() {
  const accepted = capabilityReviewFixture({ ...input, ...fixture });
  return { ...accepted, verdict: 'revise', checks: { ...accepted.checks, reasoning: { status: 'fail', reason: '预设未解决意见。' } },
    findings: [{ id: 'F1', category: 'reasoning', target: 'block.P2', quote: fixture.unit.blocks[1].text, problem: '预设意见，不是语义测试。', repair: '替换定位句。', sourceIds: [] }] };
}
test('a provided unresolved diagnosis survives interruption and resumes correction without replacing it with a new review', async () => {
  let checkpoint, interrupted = false; const stages = [];
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); stages.push(stage); const ctx = JSON.parse(messages[1].content);
    if (stage === 'capability-patch') {
      if (!interrupted) { interrupted = true; throw Object.assign(new Error('fixture disconnect'), { code: 'MODEL_NETWORK' }); }
      return JSON.stringify({ blocks: [{ ...ctx.unit.blocks[1], text: '已替换的测试句，测试不评估语义质量。' }], responses: [{ findingId: 'F1', disposition: 'changed', reason: '预设替换。' }] });
    }
    assert.equal(stage, 'capability-review'); return JSON.stringify(capabilityReviewFixture(ctx));
  };
  complete.identity = { model: 'fixture', endpoint: 'offline' };
  const seed = { ...fixture, review: diagnosis() };
  await assert.rejects(runCapabilityUnit({ input, seed, complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'MODEL_NETWORK' });
  assert.deepEqual(checkpoint.pendingReview, seed.review);
  const result = await runCapabilityUnit({ input, checkpoint, complete });
  assert.equal(result.status, 'model-reviewed'); assert.equal(result.history[0].reviewOrigin, 'provided-diagnosis');
  assert.deepEqual(stages, ['capability-patch', 'capability-patch', 'capability-review']);
});
test('a seeded candidate starts with real review and cannot pre-approve itself or mix a seed with a checkpoint', async () => {
  const calls = [];
  const complete = async (messages, stage) => { await reserveExecutionCall(); calls.push(stage); return JSON.stringify(capabilityReviewFixture(JSON.parse(messages[1].content))); };
  complete.identity = { model: 'fixture', endpoint: 'offline' };
  let checkpoint;
  await runCapabilityUnit({ input, seed: fixture, complete, saveCheckpoint: s => { checkpoint = s; } });
  assert.deepEqual(calls, ['capability-review']);
  await assert.rejects(runCapabilityUnit({ input, seed: fixture, checkpoint, complete }), /not both/);
  await assert.rejects(runCapabilityUnit({ input, seed: { ...fixture, review: capabilityReviewFixture({ ...input, ...fixture }) }, complete }), /pre-approve/);
  await assert.rejects(runCapabilityUnit({ input: { ...input, problem: input.problem + ' changed' }, checkpoint, complete }), { code: 'CAPABILITY_BINDING_CHANGED' });
  assert.equal(calls.length, 1);
});
