import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { planTaskFit, runTaskFit } from '../evals/capabilities/task-fit-experiment.mjs';
import { digest, validateCapabilityInput } from '../server/ideal-tree/capability.mjs';
const config = { apiKey: 'fixture-not-a-secret', model: 'transport-fixture', baseUrl: 'https://provider.invalid/v1' };
async function cleanup(path) {
  const target = resolve(path); assert.equal(dirname(target).toLowerCase(), resolve(tmpdir()).toLowerCase()); assert.match(basename(target), /^capability-task-fit-/);
  await rm(target, { recursive: true, force: true });
}
function transport(plan) {
  const requests = [];
  const fetcher = async (_url, options) => {
    const request = JSON.parse(options.body), ctx = JSON.parse(request.messages[1].content); requests.push(request);
    let value;
    if (ctx.proposedClaims) value = { binding: ctx.binding, decisions: ctx.issues.map(f => ({ target: f.target, status: 'resolved', reason: 'Fixture only.', evidence: [] })), collateral: [] };
    else if (ctx.findings) value = { binding: ctx.binding,
      edits: ctx.findings.map(f => ({ target: f.target, before: ctx.claims.find(c => c.target === f.target).text, after: 'Changed fixture explanation; not semantic evidence.' })),
      responses: ctx.findings.map(f => ({ target: f.target, disposition: 'changed', reason: 'Fixture response.' })) };
    else {
      const original = plan.specimens.find(s => digest({ input: validateCapabilityInput(s.input), ...s.candidate }) === ctx.binding);
      value = { binding: ctx.binding, checks: ctx.claims.map(c => {
        const bad = original?.expected.targets.includes(c.target);
        return { target: c.target, status: bad ? original.expected.category : 'sufficient', decisionImpact: 'Scripted transport fixture, no semantic conclusion.', reason: 'Fixture only.',
          premise: bad ? [{ location: 'problem', quote: ctx.input.problem }] : [], repair: bad ? 'MODEL_DIAGNOSIS_FOR_THIS_RETURN' : '' };
      }) };
    }
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }], usage: { prompt_tokens: 100, completion_tokens: 80 } }),
      { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { requests, fetcher };
}
test('task-fit evaluation tests controls before repairs, hides labels and reuses the new diagnosis without repeating detection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-task-fit-'));
  try {
    const plan = await planTaskFit(), t = transport(plan), output = join(directory, 'run');
    const summary = await runTaskFit(plan, { config, output, mode: 'transport-fixture', fetcher: t.fetcher });
    assert.equal(t.requests.length, 12); assert.equal(summary.realModelCalls, 0); assert.equal(summary.qualityConclusion, null);
    assert.deepEqual(summary.results.slice(-2).map(r => [r.status, r.commits]), [['task-fit-rechecked', 1], ['task-fit-rechecked', 1]]);
    const contexts = t.requests.map(r => JSON.parse(r.messages[1].content));
    assert.ok(contexts.slice(0, 6).every(c => !c.findings && !c.proposedClaims));
    assert.equal(contexts.filter(c => c.findings).length, 2);
    for (const c of contexts) { assert.equal(c.expected, undefined); assert.equal(c.origin, undefined); }
    assert.ok(JSON.stringify(contexts[6].findings).includes('MODEL_DIAGNOSIS_FOR_THIS_RETURN'));
    const trace = await readFile(join(output, 'trace.json'), 'utf8'); assert.ok(!trace.includes(config.apiKey)); assert.ok(!trace.includes('Authorization'));
    await assert.rejects(runTaskFit(plan, { config, output, fetcher: t.fetcher }), { code: 'EEXIST' });
    assert.equal(t.requests.length, 12);
  } finally { await cleanup(directory); }
});
test('evaluation counts physical requests across diagnosis and correction, preserving unverified work when exhausted', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-task-fit-'));
  try {
    const plan = await planTaskFit(); plan.budget.maxCalls = 8;
    const t = transport(plan), output = join(directory, 'run');
    const summary = await runTaskFit(plan, { config, output, mode: 'transport-fixture', fetcher: t.fetcher });
    assert.equal(t.requests.length, 8); assert.equal(summary.actualUsage.calls, 8);
    const record = JSON.parse(await readFile(join(output, 'cache-nonanswer.json'), 'utf8'));
    assert.equal(record.status, 'interrupted'); assert.equal(record.diagnosisOrigin, 'preceding-model-review');
    assert.equal(record.checkpoint.history.filter(h => h.committed).length, 1, 'verified candidate is saved even when fresh recheck has no allowance');
    assert.ok(record.checkpoint.candidate.unit.blocks[0].text.includes('Changed fixture'));
  } finally { await cleanup(directory); }
});
test('frozen task-fit specimens and runtime are checked before provider access', async () => {
  const plan = await planTaskFit(), t = transport(plan), changed = structuredClone(plan);
  changed.specimens[0].expected.action = 'preserve';
  await assert.rejects(runTaskFit(changed, { config, output: 'unused', fetcher: t.fetcher }), /specimens changed/);
  const stale = structuredClone(plan); stale.runtime.fingerprint = 'old';
  await assert.rejects(runTaskFit(stale, { config, output: 'unused', fetcher: t.fetcher }), /runtime changed/);
  assert.equal(t.requests.length, 0);
});
