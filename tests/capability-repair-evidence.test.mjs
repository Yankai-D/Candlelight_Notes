import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateRepairVerification, repairVerificationMessages } from '../server/ideal-tree/capability-repair-loop.mjs';
const recorded = JSON.parse(await readFile(new URL('./fixtures/capability-repair-evidence-observed-v1.json', import.meta.url), 'utf8'));
test('actual verifier prose quotations resolve to the exact proposed text locally without a new model verdict', () => {
  for (const { input, original, diagnosis, proposal, raw } of recorded.cases) {
    const parsed = JSON.parse(raw), before = structuredClone(parsed);
    const checked = validateRepairVerification(input, original, diagnosis, proposal, parsed);
    const normalized = structuredClone(parsed);
    for (const d of normalized.decisions) for (const e of d.evidence) if (e.location === 'block.P1') e.location = 'proposed.block.P1';
    assert.deepEqual(checked, normalized); assert.deepEqual(parsed, before, 'raw model evidence is not mutated');
    assert.equal(checked.decisions[0].status, 'resolved');
    const context = JSON.parse(repairVerificationMessages(input, original, diagnosis, proposal)[1].content);
    assert.ok(context.evidenceLocations.includes('original.block.P1')); assert.ok(context.evidenceLocations.includes('proposed.block.P1'));
  }
});
test('proposed prose cannot become source evidence, and wrong versions or invented quotes fail', () => {
  const { input, original, diagnosis, proposal, raw } = recorded.cases[0], base = JSON.parse(raw);
  for (const mutate of [v => v.decisions[0].evidence[2].location = 'source.Scase',
    v => v.decisions[0].evidence[2].location = 'original.block.P1',
    v => v.decisions[0].evidence[2].quote = 'invented quote']) {
    const broken = structuredClone(base); mutate(broken); assert.throws(() => validateRepairVerification(input, original, diagnosis, proposal, broken));
  }
});
test('a bare target shared by old and new text requires a version instead of guessing', () => {
  const { input, original, diagnosis, proposal } = recorded.cases[0];
  const ctx = JSON.parse(repairVerificationMessages(input, original, diagnosis, proposal)[1].content);
  const raw = { binding: ctx.binding, decisions: [{ target: 'block.P1', status: 'resolved', reason: 'Fixture only.',
    evidence: [{ location: 'frame.judgment', quote: original.frame.judgment }] }], collateral: [] };
  assert.throws(() => validateRepairVerification(input, original, diagnosis, proposal, raw));
  raw.decisions[0].evidence[0].location = 'original.frame.judgment';
  validateRepairVerification(input, original, diagnosis, proposal, raw);
});
