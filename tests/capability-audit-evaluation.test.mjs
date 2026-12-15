import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { resolve, dirname, basename, join } from 'node:path';
import { planCapabilityAudit, runCapabilityAudit } from '../evals/capabilities/audit-experiment.mjs';
import { capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { digest } from '../server/ideal-tree/capability.mjs';
const config = { apiKey: 'fixture-not-a-secret', model: 'transport-fixture', baseUrl: 'https://provider.invalid/v1' };
async function cleanup(directory) {
  const target = resolve(directory);
  assert.equal(dirname(target).toLowerCase(), resolve(tmpdir()).toLowerCase()); assert.match(basename(target), /^capability-audit-/);
  await rm(target, { recursive: true, force: true });
}
function transport(plan) {
  const requests = [], original = plan.specimens.cases[0].candidate;
  const fetcher = async (_url, options) => {
    const request = JSON.parse(options.body); requests.push(request);
    const ctx = JSON.parse(request.messages[1].content), system = request.messages[0].content;
    let result;
    if (!ctx.frame) {
      result = { inputDigest: digest(plan.specimens.input), givens: [{ id: 'G1', location: 'problem', quote: ctx.problem, meaning: 'Fixture only.' }],
        questions: [{ id: 'Q1', anchor: 'goal', quote: ctx.goal, question: 'Fixture question.', relationship: 'Fixture relation.' }], limits: [] };
    } else if (system.includes('阶段 capability/reframe')) {
      result = { frame: structuredClone(ctx.frame), unit: ctx.unit, responses: [{ findingId: 'MODEL1', disposition: 'changed', reason: 'Fixture change.' }] };
      result.frame.judgment += ' Protocol fixture correction.';
    } else {
      assert.ok(system.includes('阶段 capability/review'), 'no frame, compose or tree generation');
      result = { ...capabilityReviewFixture(ctx),
        questionChecks: [{ questionId: 'Q1', status: 'answered', answer: ctx.unit.blocks[0].text,
          evidence: [{ blockId: ctx.unit.blocks[0].id, quote: ctx.unit.blocks[0].text }], reason: 'Fixture only.', findingIds: [] }],
        givenChecks: [{ givenId: 'G1', status: 'consistent', reason: 'Fixture only.', findingIds: [] }] };
      if (ctx.frame.judgment === original.frame.judgment) {
        Object.assign(result, { verdict: 'revise', findings: [{ id: 'MODEL1', category: 'reasoning', target: 'frame.judgment', quote: ctx.frame.judgment,
          problem: 'Unique transport diagnosis from this model response.', repair: 'Change this judgment.', sourceIds: [] }] });
        result.checks.reasoning = { status: 'fail', reason: 'Protocol fixture problem.' };
        result.givenChecks[0] = { givenId: 'G1', status: 'conflict', reason: 'Protocol fixture problem.', findingIds: ['MODEL1'] };
      }
    }
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }], usage: { prompt_tokens: 100, completion_tokens: 80 } }),
      { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetcher, requests };
}
test('audit calibration hides labels, derives one input-only contract, and repairs using its own new model diagnosis', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-audit-'));
  try {
    const plan = await planCapabilityAudit(), t = transport(plan), output = join(directory, 'run');
    const summary = await runCapabilityAudit(plan, { config, output, mode: 'transport-fixture', fetcher: t.fetcher });
    assert.equal(t.requests.length, 6); assert.equal(summary.realModelCalls, 0); assert.equal(summary.qualityConclusion, null);
    assert.equal(summary.correctionStatus, 'model-reviewed');
    const contexts = t.requests.map(r => JSON.parse(r.messages[1].content));
    assert.ok(!contexts[0].frame && !contexts[0].unit);
    assert.equal(contexts.filter(c => !c.frame).length, 1);
    for (const c of contexts) { assert.equal(c.expected, undefined); assert.equal(c.provenance, undefined); assert.equal(c.origin, undefined); }
    for (const c of contexts.slice(1, 4)) assert.equal(c.previous, null);
    assert.equal(contexts[4].review.findings[0].id, 'MODEL1');
    assert.equal(contexts[5].previous.findings[0].id, 'MODEL1');
    assert.deepEqual(contexts[1].auditContract, contexts[5].auditContract);
    const record = JSON.parse(await readFile(join(output, 'correction.json'), 'utf8'));
    assert.equal(record.diagnosisOrigin, 'preceding-model-review');
    assert.ok(!await readFile(join(output, 'trace.json'), 'utf8').then(s => s.includes(config.apiKey) || s.includes('Authorization')));
    await assert.rejects(runCapabilityAudit(plan, { config, output, fetcher: t.fetcher }), { code: 'EEXIST' });
    assert.equal(t.requests.length, 6);
  } finally { await cleanup(directory); }
});
test('audit evaluation shares one physical request budget and preserves completed reviews when exhausted', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-audit-'));
  try {
    const plan = await planCapabilityAudit(); plan.budget.maxCalls = 2;
    const t = transport(plan), output = join(directory, 'run');
    const summary = await runCapabilityAudit(plan, { config, output, fetcher: t.fetcher, mode: 'transport-fixture' });
    assert.equal(t.requests.length, 2); assert.equal(summary.actualUsage.calls, 2);
    assert.equal(summary.results[0].verdict, 'revise'); assert.equal(summary.results[1].status, 'interrupted');
    assert.equal(summary.correctionStatus, 'not-run');
    assert.equal(JSON.parse(await readFile(join(output, 'contract.json'), 'utf8')).status, 'completed');
  } finally { await cleanup(directory); }
});
test('changed data or tooling invalidates a frozen audit before the provider receives anything', async () => {
  const plan = await planCapabilityAudit(), t = transport(plan);
  const changed = structuredClone(plan); changed.specimens.cases[0].expected.verdict = 'accept';
  await assert.rejects(runCapabilityAudit(changed, { config, output: 'unused', fetcher: t.fetcher }), /specimens changed/);
  const stale = structuredClone(plan); stale.runtime.fingerprint = 'old';
  await assert.rejects(runCapabilityAudit(stale, { config, output: 'unused', fetcher: t.fetcher }), /runtime changed/);
  assert.equal(t.requests.length, 0);
});
test('creating a new output directory cannot reopen a claimed continuation budget', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-audit-'));
  try {
    const plan = await planCapabilityAudit();
    await writeFile(join(directory, 'plan.json'), JSON.stringify(plan));
    await writeFile(join(directory, 'trace.json'), JSON.stringify([{ startedAt: new Date().toISOString(), chargedCompletionTokens: 80 }]));
    await writeFile(join(directory, 'consistency-continuation.json'), '{}');
    const cli = fileURLToPath(new URL('../scripts/evaluate-capability-consistency.mjs', import.meta.url));
    // Run outside the project, without an .env, so a broken early guard still
    // cannot load real credentials or make a provider call in this test.
    await assert.rejects(promisify(execFile)(process.execPath, [cli, '--prior', directory, '--out', join(directory, 'another-run'), '--ack-public-evaluation'],
      { cwd: directory, timeout: 30000 }), error => /EEXIST/.test(error.stderr));
    await assert.rejects(readFile(join(directory, 'another-run', 'plan.json')), { code: 'ENOENT' });
  } finally { await cleanup(directory); }
});
