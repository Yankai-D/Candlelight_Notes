import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditContractMessages, auditedReviewMessages, validateAuditContract, validateAuditedReview } from '../server/ideal-tree/capability-audit.mjs';
import { digest, runCapabilityUnit } from '../server/ideal-tree/capability.mjs';
import { capabilityCases, capabilityFixture, capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';

const input = capabilityCases[0].input, fixture = capabilityFixture(input);
export function auditFixture(value) {
  return { inputDigest: digest(value), givens: [{ id: 'G1', location: 'problem', quote: value.problem, meaning: 'Scripted given, not semantic evaluation.' }],
    questions: [{ id: 'Q1', anchor: 'goal', quote: value.goal, question: 'Scripted question.', relationship: 'Scripted relationship.' }], limits: [] };
}
function reviewed(context, contract) {
  return { ...capabilityReviewFixture(context),
    questionChecks: contract.questions.map(q => ({ questionId: q.id, status: 'answered', answer: context.unit.blocks[0].text,
      evidence: [{ blockId: context.unit.blocks[0].id, quote: context.unit.blocks[0].text }], reason: 'Protocol fixture only.', findingIds: [] })),
    givenChecks: contract.givens.map(g => ({ givenId: g.id, status: 'consistent', reason: 'Protocol fixture only.', findingIds: [] })) };
}
test('independent reconstruction only receives original request and sources, not author frame or known diagnosis', () => {
  const wire = JSON.parse(auditContractMessages({ ...input, frame: { secret: 'AUTHOR' }, diagnosis: 'GOLD', unit: fixture.unit })[1].content);
  assert.deepEqual(Object.keys(wire).sort(), ['goal', 'profile', 'problem', 'scenarioOrigin', 'sources', 'inputDigest'].sort());
  assert.deepEqual(wire.sources, input.sources); assert.equal(wire.frame, undefined); assert.equal(wire.diagnosis, undefined);
  const contract = auditFixture(input); validateAuditContract(input, contract);
  for (const mutate of [x => x.inputDigest = 'x'.repeat(64), x => x.givens[0].location = 'source.invented',
    x => x.givens[0].quote = 'invented quote', x => x.questions[0].quote = 'invented goal', x => x.givens.push(x.givens[0])]) {
    const broken = structuredClone(contract); mutate(broken); assert.throws(() => validateAuditContract(input, broken));
  }
});
test('audited review requires complete checks with true quotations and corresponding located findings', () => {
  const contract = auditFixture(input), context = { ...input, ...fixture };
  const accepted = reviewed(context, contract), validate = x => validateAuditedReview(input, fixture.frame, fixture.unit, null, contract, x);
  validate(accepted);
  for (const mutate of [x => x.questionChecks = [], x => x.givenChecks[0].givenId = 'unknown',
    x => x.questionChecks[0].evidence[0].quote = 'invented answer', x => x.questionChecks[0].answer = '',
    x => x.questionChecks[0].status = 'missing', x => x.givenChecks[0].status = 'conflict',
    x => x.questionChecks[0].findingIds = ['not-a-finding']]) {
    const broken = structuredClone(accepted); mutate(broken); assert.throws(() => validate(broken));
  }
  const outside = structuredClone(accepted); Object.assign(outside.questionChecks[0], { status: 'not-required', answer: '', evidence: [], reason: 'The request does not require this item.' });
  validate(outside); // Model may dispute a bad extracted requirement; no forced expansion.
  const messages = auditedReviewMessages(context, contract);
  assert.ok(messages[0].content.indexOf('"questionChecks"') < messages[0].content.indexOf('"verdict"'));
});
test('independent contract is checkpointed once and reused after interrupted review; policy and supplied contract are bound', async () => {
  const stages = []; let checkpoint, failOnce = true;
  const complete = async (messages, stage) => {
    await reserveExecutionCall(); stages.push(stage); const context = JSON.parse(messages[1].content);
    if (stage === 'capability-audit-contract') return JSON.stringify(auditFixture(input));
    assert.equal(stage, 'capability-grounded-review');
    if (failOnce) { failOnce = false; throw Object.assign(new Error('fixture disconnect'), { code: 'MODEL_NETWORK' }); }
    return JSON.stringify(reviewed(context, context.auditContract));
  };
  complete.identity = { model: 'fixture', endpoint: 'offline' };
  await assert.rejects(runCapabilityUnit({ input, seed: fixture, complete, reviewPolicy: 'independent-contract',
    saveCheckpoint: s => { checkpoint = s; } }), { code: 'MODEL_NETWORK' });
  assert.deepEqual(checkpoint.auditContract, auditFixture(input));
  const result = await runCapabilityUnit({ input, checkpoint, complete });
  assert.equal(result.status, 'model-reviewed');
  assert.deepEqual(stages, ['capability-audit-contract', 'capability-grounded-review', 'capability-grounded-review']);
  await assert.rejects(runCapabilityUnit({ input, checkpoint, complete, reviewPolicy: 'standard' }), { code: 'CAPABILITY_BINDING_CHANGED' });
  await runCapabilityUnit({ input, seed: fixture, complete, reviewPolicy: 'independent-contract', auditContract: auditFixture(input), saveCheckpoint: s => { checkpoint = s; } });
  const changed = auditFixture(input); changed.limits.push('Changed interpretation');
  await assert.rejects(runCapabilityUnit({ input, checkpoint, complete, auditContract: changed }), { code: 'CAPABILITY_BINDING_CHANGED' });
});
