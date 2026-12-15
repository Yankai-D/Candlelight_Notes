import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, dirname, basename, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { planRepairTransfer, runRepairTransfer } from '../evals/capabilities/repair-transfer-experiment.mjs';
import { consistencyClaims } from '../server/ideal-tree/capability-consistency.mjs';
const config = { apiKey: 'fixture-not-a-secret', model: 'transport-fixture', baseUrl: 'https://provider.invalid/v1' };
async function cleanup(directory) {
  const target = resolve(directory); assert.equal(dirname(target).toLowerCase(), resolve(tmpdir()).toLowerCase());
  assert.match(basename(target), /^capability-transfer-/); await rm(target, { recursive: true, force: true });
}
function transport(plan) {
  const requests = [], defectiveTexts = plan.specimens.cases.filter(c => c.expected.action === 'repair')
    .flatMap(c => consistencyClaims(c.candidate.frame, c.candidate.unit).filter(item => c.expected.targets.includes(item.target)).map(c => c.text));
  const fetcher = async (_url, options) => {
    const request = JSON.parse(options.body), ctx = JSON.parse(request.messages[1].content); requests.push(request);
    let result;
    if (ctx.proposedClaims) {
      result = { binding: ctx.binding, decisions: ctx.issues.map(f => ({ target: f.target,
        status: f.target.startsWith('frame.alternatives.') ? 'unresolved' : 'resolved', reason: 'Scripted verifier; not a quality result.', evidence: [] })), collateral: [] };
    } else if (ctx.findings) {
      result = { binding: ctx.binding, edits: ctx.findings.map(f => ({ target: f.target,
        before: ctx.claims.find(c => c.target === f.target).text, after: 'Scripted fixture replacement; not a semantic improvement.' })),
        responses: ctx.findings.map(f => ({ target: f.target, disposition: 'changed', reason: 'WRITER_PRIVATE_RATIONALE' })) };
    } else {
      result = { binding: ctx.binding, checks: ctx.claims.map(c => ({ target: c.target, status: defectiveTexts.includes(c.text) ? 'contradiction' : 'consistent',
        reason: 'Scripted detector, not a quality result.', premise: defectiveTexts.includes(c.text) ? [{ location: 'problem', quote: ctx.input.problem }] : [],
        repair: defectiveTexts.includes(c.text) ? 'Replace the conflicting claim.' : '' })) };
    }
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }], usage: { prompt_tokens: 100, completion_tokens: 80 } }),
      { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetcher, requests };
}
test('transfer eval measures a rejection control, valid controls and autonomous repair while withholding labels and writer rationales', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-transfer-'));
  try {
    const plan = await planRepairTransfer(), t = transport(plan), output = join(directory, 'run');
    const summary = await runRepairTransfer(plan, { config, output, fetcher: t.fetcher, mode: 'transport-fixture' });
    assert.equal(summary.realModelCalls, 0); assert.equal(summary.qualityConclusion, null); assert.equal(t.requests.length, 11);
    assert.deepEqual(summary.results.map(r => r.status), ['completed', 'no-located-contradiction', 'no-located-contradiction', 'consistency-rechecked', 'consistency-rechecked']);
    for (const request of t.requests) {
      const ctx = JSON.parse(request.messages[1].content);
      assert.equal(ctx.expected, undefined); assert.equal(ctx.origin, undefined); assert.equal(ctx.provenance, undefined);
      if (ctx.proposedClaims) assert.ok(!JSON.stringify(ctx).includes('WRITER_PRIVATE_RATIONALE'));
    }
    const trace = await readFile(join(output, 'trace.json'), 'utf8'); assert.ok(!trace.includes(config.apiKey)); assert.ok(!trace.includes('Authorization'));
    await assert.rejects(runRepairTransfer(plan, { config, output, fetcher: t.fetcher }), { code: 'EEXIST' });
    assert.equal(t.requests.length, 11);
  } finally { await cleanup(directory); }
});
test('shared request exhaustion preserves unverified replacements without committing them', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-transfer-'));
  try {
    const plan = await planRepairTransfer(); plan.budget.maxCalls = 5;
    const t = transport(plan), output = join(directory, 'run');
    const summary = await runRepairTransfer(plan, { config, output, fetcher: t.fetcher, mode: 'transport-fixture' });
    assert.equal(t.requests.length, 5); assert.equal(summary.actualUsage.calls, 5);
    const partial = JSON.parse(await readFile(join(output, 'speed-defect.json'), 'utf8'));
    assert.equal(partial.status, 'interrupted'); assert.ok(partial.checkpoint.pending); assert.equal(partial.commits, 0);
    assert.deepEqual(partial.checkpoint.candidate, plan.specimens.cases.find(c => c.id === 'speed-defect').candidate);
  } finally { await cleanup(directory); }
});
test('frozen transfer data and runtime are validated before any provider request', async () => {
  const plan = await planRepairTransfer(), t = transport(plan), changed = structuredClone(plan);
  changed.specimens.cases[0].candidate.unit.blocks[0].text += ' modified';
  await assert.rejects(runRepairTransfer(changed, { config, output: 'unused', fetcher: t.fetcher }), /specimens changed/);
  const stale = structuredClone(plan); stale.runtime.fingerprint = 'old';
  await assert.rejects(runRepairTransfer(stale, { config, output: 'unused', fetcher: t.fetcher }), /runtime changed/);
  assert.equal(t.requests.length, 0);
});
