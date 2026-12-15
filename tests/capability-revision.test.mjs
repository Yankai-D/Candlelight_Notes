import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { capabilityFixture, capabilityReviewFixture, capabilityCases } from '../evals/capabilities/cases.mjs';
import { runCapabilityUnit, validateCapabilityUnit, validateCapabilityFrame, validateCapabilityReview,
  applyCapabilityReframe, applyCapabilityPatch, capabilityCandidateDigest, digest } from '../server/ideal-tree/capability.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';

const observed = JSON.parse(await readFile(new URL('./fixtures/capability-observed-v1.json', import.meta.url), 'utf8'));
const input = observed.input;
// The old prose remains a known bad answer. This adapts only protocol metadata;
// it does not pretend a schema can judge goal preservation or source relevance.
const badFrame = { ...capabilityFixture(input).frame, ...observed.frame };
delete badFrame.sourceIds;
const badUnit = structuredClone(observed.unit);
badUnit.blocks[1].basis = 'inference';
const revised = {
  frame: { ...structuredClone(badFrame),
    goalLink: { goalQuote: input.goal, bridge: '由同一反馈无法区分两种行为，理解优化目标与实际任务目标的关系。' },
    judgment: '给定规则内存在通过评分但任务失败的修改；真实模型是否选择它需要另行观测。',
    evidence: badFrame.evidence.map(e => e.sourceId === 'Suncertainty'
      ? { ...e, use: 'omit', reason: '本例没有随机训练观测，有限训练次数不是这个确定性机制的原因。' } : e),
    boundary: '本例说明给定规则的机制，不证明真实训练已学到漏洞或它造成了效果变化。' },
  unit: { ...structuredClone(badUnit), blocks: badUnit.blocks.map(b => {
    if (b.id === 'b3') return { ...b, text: '在这个假设中，两种修改都能得到通过信号，但只有修改函数满足任务。这解释了评分与任务可以分离，尚不能证明真实模型会选择哪种行为。' };
    if (b.id === 'b5') return { ...b, text: '先检查同一份修改在固定外部测试下是否仍通过，可以检查评分口径的问题；若要判断改变反馈是否影响训练结果，还需要比较训练过程。', sourceIds: ['Scase'] };
    return b;
  }), boundary: '人工编写的修订 fixture，验证恢复通道，不是本轮真实模型输出。' },
};
const checks = (goal = 'pass', evidence = 'pass', reasoning = 'pass') => Object.fromEntries(
  Object.entries({ goal, evidence, reasoning }).map(([key, status]) => [key, { status, reason: '根据已经人工式复核过的失败记录，预设该结论测试通道。',
    ...(key === 'goal' ? { bodyEvidence: status === 'pass' ? [{ blockId: badUnit.blocks[0].id, quote: badUnit.blocks[0].text }] : [] } : {}) }]));
const responses = review => review.findings.map(f => ({ findingId: f.id, disposition: 'changed', reason: '预设测试修订已经替换指定内容；仅验证执行通道。' }));
function observedCritique(ctx) {
  return { ...capabilityReviewFixture(ctx), verdict: 'revise', checks: checks('fail', 'fail', 'fail'),
    findings: [
      { id: 'G1', category: 'goal', target: 'frame.boundary', quote: '不涉及 RL 训练、奖励设计或评分机制', problem: '规划排除了用户希望理解的专业机制。', repair: '恢复案例与专业目标的连接。', sourceIds: [] },
      { id: 'E1', category: 'evidence', target: 'block.b5', quote: '因为有限次运行本身带有统计不确定性', problem: '统计来源不适用于这个确定性案例。', repair: '用评分可被改写解释检查原因，舍弃无关统计来源。', sourceIds: ['Suncertainty', 'Scase'] },
      { id: 'R1', category: 'reasoning', target: 'block.b3', quote: '不能据此推断任何训练动态、评分漏洞或模型行为', problem: '把例内机制推断与例外实证混淆。', repair: '允许说明给定规则的漏洞，保留真实行为与效果的证据边界。', sourceIds: ['Scase'] },
    ] };
}
function provider(handler) {
  const calls = [];
  const complete = async (messages, stage) => {
    await reserveExecutionCall();
    const ctx = JSON.parse(messages[1].content);
    calls.push({ stage, ctx, messages });
    return JSON.stringify(await handler(stage, ctx, messages));
  };
  complete.identity = { model: 'recorded-replay-with-scripted-review', endpoint: 'offline' };
  return { complete, calls };
}
const replay = (stage, ctx) => stage === 'capability-frame' ? badFrame
  : stage === 'capability-compose' ? badUnit
  : stage === 'capability-reframe' ? { ...revised, responses: responses(ctx.review) }
  : ctx.previous ? capabilityReviewFixture(ctx) : observedCritique(ctx);

test('both observed provenance failures report every invalid paragraph together without rewriting evidence', () => {
  for (const [index, unit] of observed.rejectedWrites.entries()) {
    const before = digest(unit);
    assert.throws(() => validateCapabilityUnit(input, badFrame, unit), error => {
      assert.equal(error.code, 'STAGE_CONTRACT');
      assert.deepEqual(error.issues.map(i => i.path), (index ? [1, 2] : [0, 1, 2]).map(i => ['blocks', i, 'basis']));
      return true;
    });
    assert.equal(digest(unit), before, 'the validator must not relabel statements into validity');
  }
});

test('one repair response can fix all recorded provenance violations; no diagnosis call is forced', async () => {
  let writes = 0;
  const fixed = structuredClone(observed.rejectedWrites[0]);
  fixed.blocks[0].basis = 'illustration'; fixed.blocks[1].basis = 'inference'; fixed.blocks[2].basis = 'inference';
  const p = provider((stage, ctx, messages) => {
    if (stage === 'capability-frame') return badFrame;
    if (stage === 'capability-compose') {
      if (!writes++) return observed.rejectedWrites[0];
      const feedback = JSON.parse(messages.at(-1).content);
      assert.equal(feedback.failure.issues.length, 3);
      return fixed;
    }
    assert.equal(stage, 'capability-review', 'no generic recovery planner needed in this scripted successful repair');
    return capabilityReviewFixture(ctx);
  });
  const job = await runCapabilityUnit({ input, complete: p.complete });
  assert.equal(job.status, 'model-reviewed'); assert.equal(job.execution.recoveries, 1); assert.equal(p.calls.length, 4);
});

test('recorded goal drift and source misuse remain semantic judgments, and a review can repair the plan and prose in one invocation', async () => {
  assert.deepEqual(validateCapabilityUnit(input, badFrame, badUnit), badUnit, 'schema acceptance does not certify teaching quality');
  const p = provider(replay);
  const job = await runCapabilityUnit({ input, complete: p.complete });
  assert.equal(job.status, 'model-reviewed');
  assert.deepEqual(p.calls.map(c => c.stage), ['capability-frame', 'capability-compose', 'capability-review', 'capability-reframe', 'capability-review']);
  assert.deepEqual(job.frame, revised.frame); assert.deepEqual(job.unit, revised.unit);
  assert.equal(job.history[0].repairType, 'reframe'); assert.deepEqual(job.history[0].frame, badFrame);
  assert.equal(job.originalRequest.goal, input.goal);
  assert.equal(p.calls.at(-1).ctx.candidateDigest, capabilityCandidateDigest(revised.frame, revised.unit));
  assert.equal(p.calls.at(-1).ctx.previous.findings.length, 3);
  assert.deepEqual(p.calls.at(-1).ctx.sources, input.sources, 'reviewer can challenge omitted sources');
  assert.equal(job.learningEfficacy, 'not-evaluated');
});

test('interruption after reframe resumes the repaired plan, not the original cached plan', async () => {
  let checkpoint, interrupt = true;
  const p = provider((stage, ctx) => {
    if (stage === 'capability-review' && ctx.previous && interrupt) {
      interrupt = false; throw Object.assign(new Error('test disconnection'), { code: 'MODEL_NETWORK' });
    }
    return replay(stage, ctx);
  });
  await assert.rejects(runCapabilityUnit({ input, complete: p.complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'MODEL_NETWORK' });
  assert.deepEqual(checkpoint.frame, revised.frame); assert.deepEqual(checkpoint.unit, revised.unit);
  const job = await runCapabilityUnit({ input, complete: p.complete, checkpoint });
  assert.deepEqual(job.frame, revised.frame); assert.equal(job.status, 'model-reviewed');
  for (const stage of ['capability-frame', 'capability-compose', 'capability-reframe']) assert.equal(p.calls.filter(c => c.stage === stage).length, 1);
  assert.equal(p.calls.at(-1).ctx.previous.findings.length, 3);
});

test('review binding covers the original request and plan as well as prose; failing checks cannot be accepted', () => {
  const ctx = { ...input, frame: badFrame, unit: badUnit };
  const accepted = capabilityReviewFixture(ctx);
  assert.throws(() => validateCapabilityReview(input, { ...badFrame, boundary: 'different scope' }, badUnit, null, accepted), /变化/);
  assert.throws(() => validateCapabilityReview(input, badFrame, badUnit, null, { ...accepted, requestDigest: 'f'.repeat(64) }), /原始用户目标/);
  assert.throws(() => validateCapabilityReview(input, badFrame, badUnit, null, { ...accepted, checks: checks('fail') }), /失败检查/);
  assert.throws(() => validateCapabilityFrame(input, { ...badFrame, goalLink: { ...badFrame.goalLink, goalQuote: 'invented goal' } }), /原始目标/);
  const criticism = observedCritique(ctx);
  assert.throws(() => applyCapabilityPatch(input, badFrame, badUnit, criticism, { blocks: [] }), /规划问题/);
  assert.throws(() => applyCapabilityReframe(input, badFrame, badUnit, criticism, { frame: badFrame, unit: revised.unit, responses: responses(criticism) }), /尚未落实/);
  assert.throws(() => validateCapabilityReview(input, badFrame, badUnit, null,
    { ...criticism, findings: [{ ...criticism.findings[0], target: 'frame.__proto__.boundary' }, ...criticism.findings.slice(1)] }), /真实原句/);
});

test('irrelevant sources can all be omitted without forcing citations, while review retains the original source pool', async () => {
  const frame = { ...badFrame, evidence: badFrame.evidence.map(e => ({ ...e, use: 'omit', reason: '流程用例：没有适用的外部证据。' })) };
  const unit = { title: '原创例解', blocks: [{ id: 'P1', text: '这是给定规则内的推理，不声称来自某篇文献。', basis: 'inference', sourceIds: [] }], boundary: '无真实实验结论。' };
  const p = provider((stage, ctx) => stage === 'capability-frame' ? frame : stage === 'capability-compose' ? unit : capabilityReviewFixture(ctx));
  await runCapabilityUnit({ input, complete: p.complete });
  assert.deepEqual(p.calls[1].ctx.sources, []); assert.deepEqual(p.calls[2].ctx.sources, input.sources);
  assert.throws(() => validateCapabilityUnit(input, frame, badUnit), /选用的来源/);
});

test('goal acceptance needs an actual prose quotation and cannot borrow the plan promise as proof', () => {
  const accepted = capabilityReviewFixture({ ...input, frame: badFrame, unit: badUnit });
  const missing = structuredClone(accepted); missing.checks.goal.bodyEvidence = [];
  assert.throws(() => validateCapabilityReview(input, badFrame, badUnit, null, missing), /正文中的讲解证据/);
  const borrowed = structuredClone(accepted);
  borrowed.checks.goal.bodyEvidence = [{ blockId: badUnit.blocks[0].id, quote: badFrame.goalLink.bridge }];
  assert.throws(() => validateCapabilityReview(input, badFrame, badUnit, null, borrowed), /不能引用规划/);
  assert.deepEqual(validateCapabilityReview(input, badFrame, badUnit, null, accepted), accepted,
    'exact quotation proves location only; relevance still requires semantic review');
});

test('review can restore a previously omitted source in a different scenario, not just discard the statistics source everywhere', async () => {
  const scenario = capabilityCases.find(c => c.id === 'genuine-gain').input;
  const generated = capabilityFixture(scenario), frame = structuredClone(generated.frame);
  frame.evidence[1] = { ...frame.evidence[1], use: 'omit', reason: '故意预设错误省略，用于测试纠错通道。' };
  const unit = structuredClone(generated.unit); unit.blocks[1].sourceIds = ['Scase'];
  const p = provider((stage, ctx) => {
    if (stage === 'capability-frame') return frame;
    if (stage === 'capability-compose') return unit;
    if (stage === 'capability-reframe') return { frame: generated.frame, unit: generated.unit, responses: responses(ctx.review) };
    if (ctx.previous) return capabilityReviewFixture(ctx);
    return { ...capabilityReviewFixture(ctx), verdict: 'revise', checks: { ...checks('pass', 'fail'), goal: capabilityReviewFixture(ctx).checks.goal }, findings: [{ id: 'E1', category: 'evidence', target: 'frame.evidence.1.reason', quote: frame.evidence[1].reason,
      problem: '本用例涉及一次训练观察，需要交代不确定性。', repair: '恢复适用来源但不编造显著性数字。', sourceIds: ['Suncertainty'] }] };
  });
  const job = await runCapabilityUnit({ input: scenario, complete: p.complete });
  assert.equal(job.frame.evidence[1].use, 'use'); assert.equal(job.status, 'model-reviewed');
  assert.equal(p.calls[1].ctx.sources.some(s => s.id === 'Suncertainty'), false);
  assert.equal(p.calls[2].ctx.sources.some(s => s.id === 'Suncertainty'), true);
});

test('semantic revision cycles stop with the latest complete candidate preserved, rather than oscillating plans', async () => {
  let checkpoint;
  const p = provider((stage, ctx) => {
    if (stage === 'capability-frame') return badFrame;
    if (stage === 'capability-compose') return badUnit;
    if (stage === 'capability-reframe') return { ...(ctx.frame.boundary === badFrame.boundary ? revised : { frame: badFrame, unit: badUnit }), responses: responses(ctx.review) };
    if (!ctx.previous) return observedCritique(ctx);
    return { ...capabilityReviewFixture(ctx), verdict: 'revise', checks: checks('fail'), findings: [{ id: 'G2', category: 'goal', target: 'frame.boundary', quote: ctx.frame.boundary,
      problem: '预设相反意见测试循环检测。', repair: '返回之前的规划。', sourceIds: [] }] };
  });
  await assert.rejects(runCapabilityUnit({ input, complete: p.complete, saveCheckpoint: s => { checkpoint = s; } }), { code: 'CAPABILITY_NO_PROGRESS' });
  assert.deepEqual(checkpoint.frame, revised.frame); assert.deepEqual(checkpoint.unit, revised.unit);
  assert.equal(p.calls.length, 6);
});
