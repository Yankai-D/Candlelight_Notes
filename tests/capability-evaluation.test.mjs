import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { capabilityCases, capabilityFixture, capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { planCapabilityExperiment, runCapabilityComparison } from '../evals/capabilities/experiment.mjs';

const config = { apiKey: 'offline-test-credential-not-real', model: 'transport-fixture', baseUrl: 'https://provider.invalid/v1' };
async function cleanup(directory) {
  const target = resolve(directory);
  assert.equal(dirname(target).toLowerCase(), resolve(tmpdir()).toLowerCase());
  assert.match(basename(target), /^capability-(eval|budget)-/);
  await rm(target, { recursive: true, force: true });
}
function fixtureTransport(input) {
  let calls = 0;
  const fetcher = async (_url, options) => {
    calls++;
    const request = JSON.parse(options.body), context = JSON.parse(request.messages[1].content), system = request.messages[0].content;
    const fixture = capabilityFixture(input);
    let result;
    if (system.includes('阶段 capability/frame')) result = fixture.frame;
    else if (system.includes('阶段 capability/compose')) result = fixture.unit;
    else if (system.includes('阶段 capability/review')) result = capabilityReviewFixture(context);
    else if (system.includes('当前阶段 ideal/contract')) result = {
      title: '理解反馈', summary: '围绕所给案例理解反馈与任务目标的关系。', capacity: { branches: 1, nodesPerBranch: 4 },
      requirements: [{ id: 'R1', label: '理解反馈', outcome: '能够解释反馈和任务目标之间的差距。' }],
      assumptions: [], excluded: [], researchQueries: ['reward specification'] };
    else if (system.includes('当前阶段 ideal/skeleton')) result = { branches: [{ id: 'B1', title: '反馈与评估', purpose: '解释评分与实际结果的关系。', requirementIds: ['R1'], dependsOn: [] }] };
    else if (system.includes('当前阶段 ideal/knowledge-guide')) result = {
      overview: {body:'反馈分数是实际目标的代理，理解它们何时一致、何时偏离，才能合理解释实验结果。',evidence:[]},
      branches:[{branchId:'B1',question:'反馈为何不能直接等同于实际效果？',body:'反馈保留了任务的部分信息，也可能遗漏关键条件。需要结合来源里的具体限制来解释分数。',evidence:[]}],relations:[],concepts:[] };
    else if (system.includes('当前阶段 ideal/branch')) result = { branchId: 'B1', nodes: ['knowledge', 'reading'].map((kind, i) => ({
      id: `N${i + 1}`, parentId: i ? 'N1' : null, kind, title: i ? '阅读来源中的规格问题' : '理解奖励与实际效果',
      question:i?'资料如何说明代理与目标可能分离？':'为什么反馈分数不能保证实际效果？',
      body: i?'来源进一步说明评分所保留的信息和未覆盖的任务条件。此处仅验证流程，不评估教学质量。':'这是用于检查现有执行流程的预设内容，不用于评估模型的教学质量。',
      outcome: '能够说明反馈目标与实际任务之间的联系。', requirementIds: ['R1'], dependsOn: [], priority: 'core',
      deliverable: '', feedback: '', queries: i ? ['reward specification'] : [], urls: [] })) };
    else if (system.includes('当前阶段 ideal/research')) {
      const source = context.sources.find(s => s.id === 'Sspec');
      result = { selections: [{ nodeId: 'N2', sourceIds: ['Sspec'], explanation: '短摘录支持规格与预期结果分离的概念。', evidence: [{ sourceId: 'Sspec', excerptId: source.excerpts[0].id }] }] };
    } else if (system.includes('当前阶段 ideal/route')) result = {
      strategy:'先理解代理与目标的区别，再阅读资料中的具体限定。',
      steps:[{branchId:'B1',nodeId:'N1',also:[{branchId:'B1',nodeId:'N2'}],reason:'概念与来源的限定共同组成一次完整理解。',focus:'对照反馈反映的内容和实际任务所需的条件。',readyWhen:'能够指出一个反馈与实际任务分离的条件。',materials:[{sourceId:context.branches[0].nodes.find(n=>n.id==='N2').materials[0].sourceId,focus:'阅读来源里关于目标规格与代理差异的部分。'}]}],deferred:[] };
    else if (system.includes('当前阶段 ideal/review')) result = { issues: [], summary: 'Transport fixture.' };
    else throw new Error('Unexpected fixture stage');
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }],
      usage: { prompt_tokens: 100, completion_tokens: 80 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetcher, calls: () => calls };
}
test('paired test uses the existing runner and candidate pipeline, counts actual requests and never records credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-eval-'));
  try {
    const plan = await planCapabilityExperiment(capabilityCases[0]); plan.order = ['existing', 'candidate'];
    const transport = fixtureTransport(plan.testCase.input), output = join(directory, 'run');
    const result = await runCapabilityComparison(plan, { config, output, fetcher: transport.fetcher, mode: 'transport-fixture' });
    assert.deepEqual(result.resultStates.map(s => s.status), ['complete', 'model-reviewed']);
    assert.equal(transport.calls(), 10); assert.equal(result.actualUsage.calls, 10); assert.equal(result.realModelCalls, 0);
    assert.equal(result.qualityConclusion, null);
    const rawTrace = await readFile(join(output, 'trace.json'), 'utf8');
    assert.ok(!rawTrace.includes(config.apiKey)); assert.ok(!rawTrace.includes('Authorization'));
    const trace = JSON.parse(rawTrace); assert.equal(trace.filter(t => t.arm === 'existing').length, 7);
    assert.equal(trace.filter(t => t.arm === 'candidate').length, 3);
    const html = await readFile(join(output, 'review.html'), 'utf8');
    assert.match(html, /预设传输测试数据/); assert.ok(!html.includes('真实模型输出'));
    assert.equal(JSON.parse(await readFile(join(output, 'ratings.template.json'))).preference, null);
    await assert.rejects(runCapabilityComparison(plan, { config, output, fetcher: transport.fetcher }), { code: 'EEXIST' });
    assert.equal(transport.calls(), 10, 'existing experiment is never silently rerun');
  } finally { await cleanup(directory); }
});
test('shared call ceiling includes both arms and retains the partial result instead of manufacturing a comparison', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'capability-budget-'));
  try {
    const plan = await planCapabilityExperiment(capabilityCases[0]); plan.order = ['candidate', 'existing']; plan.budget.maxCalls = 4;
    const transport = fixtureTransport(plan.testCase.input), output = join(directory, 'run');
    const result = await runCapabilityComparison(plan, { config, output, fetcher: transport.fetcher, mode: 'transport-fixture' });
    assert.equal(transport.calls(), 4); assert.equal(result.actualUsage.calls, 4);
    assert.equal(result.resultStates[0].status, 'model-reviewed'); assert.notEqual(result.resultStates[1].status, 'complete');
    assert.equal(result.qualityConclusion, null);
    assert.ok(JSON.parse(await readFile(join(output, 'candidate.json'))).job.unit);
  } finally { await cleanup(directory); }
});
test('frozen input or invalid budget is rejected before any request', async () => {
  const plan = await planCapabilityExperiment(capabilityCases[0]);
  const transport = fixtureTransport(plan.testCase.input);
  const modified = structuredClone(plan); modified.testCase.input.problem += ' changed';
  await assert.rejects(runCapabilityComparison(modified, { config, output: 'unused', fetcher: transport.fetcher }), /Frozen case/);
  const invalid = structuredClone(plan); invalid.budget.maxCalls = NaN;
  await assert.rejects(runCapabilityComparison(invalid, { config, output: 'unused', fetcher: transport.fetcher }), /Invalid evaluation budget/);
  assert.equal(transport.calls(), 0);
});
