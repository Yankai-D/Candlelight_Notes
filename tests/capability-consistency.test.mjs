import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consistencyClaims, consistencyMessages, validateConsistency } from '../server/ideal-tree/capability-consistency.mjs';
import { capabilityCases, capabilityFixture } from '../evals/capabilities/cases.mjs';
import { digest } from '../server/ideal-tree/capability.mjs';
import { readFile } from 'node:fs/promises';
test('consistency checks cover every supplied alternative and paragraph, and bind conflicts to actual original premises', () => {
  const input = capabilityCases[0].input, { frame, unit } = capabilityFixture(input);
  const claims = consistencyClaims(frame, unit), value = { binding: digest({ input, frame, unit }),
    checks: claims.map(c => ({ target: c.target, status: 'consistent', reason: 'Protocol fixture only.', premise: [], repair: '' })) };
  validateConsistency(input, frame, unit, value);
  assert.ok(claims.some(c => c.target === 'frame.alternatives.0.distinguishBy'));
  assert.ok(claims.some(c => c.target === `block.${unit.blocks.at(-1).id}`));
  assert.deepEqual(JSON.parse(consistencyMessages(input, frame, unit)[1].content).claims, claims);
  const reordered = { sources: input.sources, problem: input.problem, goal: input.goal, scenarioOrigin: input.scenarioOrigin, profile: input.profile };
  assert.equal(JSON.parse(consistencyMessages(reordered, frame, unit)[1].content).binding, value.binding);
  validateConsistency(reordered, frame, unit, value);
  for (const mutate of [v => v.checks.pop(), v => v.checks.push(v.checks[0]), v => v.binding = 'x'.repeat(64),
    v => { v.checks[0].status = 'contradiction'; v.checks[0].repair = 'Fix the contradiction.'; },
    v => { v.checks[0].premise = [{ location: 'problem', quote: 'invented' }]; }]) {
    const invalid = structuredClone(value); mutate(invalid); assert.throws(() => validateConsistency(input, frame, unit, invalid));
  }
  const echoed = structuredClone(value); echoed.checks[0].text = claims[0].text;
  assert.deepEqual(validateConsistency(input, frame, unit, echoed), value);
  assert.equal(echoed.checks[0].text, claims[0].text, 'normalization does not mutate evidence');
  echoed.checks[0].text += ' changed'; assert.throws(() => validateConsistency(input, frame, unit, echoed));
  const unknown = structuredClone(value); unknown.checks[0].accept = true;
  assert.throws(() => validateConsistency(input, frame, unit, unknown), 'unknown decisions cannot be silently discarded');
});
test('actual echoed-claim failure replays locally without changing a verdict or another provider call', async () => {
  const record = JSON.parse(await readFile(new URL('./fixtures/capability-consistency-observed-v1.json', import.meta.url), 'utf8'));
  const result = validateConsistency(record.input, record.frame, record.unit, record.raw);
  assert.deepEqual(result.checks, JSON.parse(record.raw).checks.map(({ text, ...check }) => check));
  assert.deepEqual(result.checks.filter(c => c.status === 'contradiction').map(c => c.target),
    ['frame.alternatives.2.explanation', 'frame.alternatives.2.distinguishBy']);
});
