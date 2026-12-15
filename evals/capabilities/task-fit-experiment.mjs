import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskFitCases } from './task-fit-cases.mjs';
import { digest, validateCapabilityInput, validateCapabilityFrame, validateCapabilityUnit } from '../../server/ideal-tree/capability.mjs';
import { taskFitMessages, validateTaskFit } from '../../server/ideal-tree/capability-task-fit.mjs';
import { runConsistencyRepair } from '../../server/ideal-tree/capability-repair-loop.mjs';
import { executionScope, runStage } from '../../server/execution.mjs';
import { runModel } from '../../server/harness.mjs';
import { meteredFetcher } from '../../server/model-budget.mjs';
import { atomicWrite } from '../../server/atomic-file.mjs';
import { runtimeIdentity, usageReport } from '../lectures/experiment.mjs';
import { capabilityBudget } from './experiment.mjs';
import { noteBlocks } from '../../shared/note-format.mjs';
import { renderNoteHTML, escapeHTML as escape } from '../../shared/note-html.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url)), save = (path, value) => atomicWrite(path, JSON.stringify(value, null, 2) + '\n');
const repairs = ['rounding-detour', 'cache-nonanswer'];
const ids = ['old-advice', 'rounding-adequate', 'unknown-spec', 'cache-adequate', ...repairs];
const issues = d => d.checks.filter(c => c.status !== 'sufficient');
async function identity() {
  const runtime = await runtimeIdentity(root), tooling = {};
  for (const path of ['evals/capabilities/task-fit-experiment.mjs', 'evals/capabilities/task-fit-cases.mjs', 'evals/capabilities/repair-transfer-cases.mjs', 'scripts/evaluate-capability-task-fit.mjs'])
    tooling[path] = createHash('sha256').update(await readFile(resolve(root, path))).digest('hex');
  return { ...runtime, tooling, fingerprint: digest({ runtime: runtime.fingerprint, tooling }) };
}
export async function planTaskFit() {
  const specimens = await taskFitCases();
  for (const s of specimens) validateCapabilityUnit(validateCapabilityInput(s.input), validateCapabilityFrame(s.input, s.candidate.frame), s.candidate.unit);
  return { schema: 'capability-task-fit-evaluation-v1', id: randomUUID(), createdAt: new Date().toISOString(), specimens, specimenDigest: digest(specimens),
    repairIds: repairs, runtime: await identity(), budget: { ...capabilityBudget },
    limitations: ['Authored contrast cases, not an independent teaching benchmark.', 'Expected labels and provenance are withheld; new model diagnoses drive correction.',
      'Task-fit checks complement factual consistency; passing one dimension does not prove overall quality.', 'Original planning is not counted as reader-facing explanation.',
      'The old-advice case reuses recorded advice as a detection-only probe.', 'No private materials or production changes.'] };
}
export async function runTaskFit(plan, { config, output, fetcher = fetch, mode = 'live', onProgress = () => {} }) {
  if (plan.schema !== 'capability-task-fit-evaluation-v1' || plan.specimenDigest !== digest(plan.specimens)) throw new Error('Frozen task-fit specimens changed');
  if (resolve(plan.runtime.root) !== resolve(root) || plan.runtime.fingerprint !== (await identity()).fingerprint) throw new Error('Frozen task-fit runtime changed');
  if (!['live', 'transport-fixture'].includes(mode) || JSON.stringify(plan.repairIds) !== JSON.stringify(repairs) || JSON.stringify(plan.specimens.map(s => s.id)) !== JSON.stringify(ids)) throw new Error('Invalid task-fit protocol');
  for (const key of ['maxCalls', 'maxCompletionTokens', 'totalCompletionTokens', 'maxPromptCharacters', 'timeoutMs'])
    if (!Number.isSafeInteger(plan.budget[key]) || plan.budget[key] < 1 || plan.budget[key] > capabilityBudget[key]) throw new Error('Invalid evaluation budget');
  if (plan.budget.temperature !== 0 || !config.apiKey || !config.model || !config.baseUrl) throw new Error('Invalid configuration');
  const endpoint = new URL(config.baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid provider endpoint');
  const destination = resolve(output); await mkdir(resolve(destination, '..'), { recursive: true }); await mkdir(destination); await save(join(destination, 'plan.json'), plan);
  const trace = [], records = [], controller = new AbortController(), began = performance.now();
  const timer = setTimeout(() => controller.abort(new Error('EVAL_TIME_BUDGET')), plan.budget.timeoutMs);
  const bounded = meteredFetcher(fetcher, plan.budget, trace);
  let lane, stage, phase = 'diagnosis';
  const tracked = async (url, options) => {
    const index = trace.length;
    try { return await bounded(url, options); }
    finally {
      if (trace[index]) Object.assign(trace[index], { lane, stage, phase });
      if (bounded.blockedReason) controller.abort(new Error(bounded.blockedReason));
      await save(join(destination, 'trace.json'), trace); onProgress({ lane, stage, phase, calls: trace.length, status: trace[index]?.status || 'blocked' });
    }
  };
  const complete = (messages, action) => runModel(config, messages, controller.signal, tracked, { action, onRequest: info => { stage = info.stage; } });
  complete.identity = { model: config.model, endpoint: config.baseUrl };
  const failure = e => ({ code: bounded.blockedReason || e.code || e.name, message: e.message });
  try {
    for (const specimen of plan.specimens) {
      lane = specimen.id; const record = { id: lane, status: 'running' }; records.push(record);
      const persist = () => save(join(destination, `${lane}.json`), record), offset = trace.length;
      try {
        controller.signal.throwIfAborted(); const { input, candidate } = specimen;
        record.diagnosis = await executionScope({ binding: digest({ plan: plan.id, lane }), limits: { calls: 2 },
          save: async state => { record.execution = state; await persist(); return true; } }, async () => (await runStage({ stage: 'capability-task-fit',
            messages: taskFitMessages(input, candidate.frame, candidate.unit), complete, signal: controller.signal,
            validate: raw => validateTaskFit(input, candidate.frame, candidate.unit, raw) })).value);
        record.status = 'diagnosed';
      } catch (e) { record.status = 'interrupted'; record.failure = failure(e); }
      finally { record.diagnosisUsage = usageReport(trace.slice(offset)); await persist(); }
    }
    phase = 'repair';
    for (const [i, id] of repairs.entries()) {
      lane = id; const record = records.find(r => r.id === id), specimen = plan.specimens.find(s => s.id === id);
      if (!record.diagnosis || !issues(record.diagnosis).length) continue;
      const offset = trace.length, persist = () => save(join(destination, `${lane}.json`), record);
      try {
        controller.signal.throwIfAborted();
        record.diagnosisOrigin = 'preceding-model-review'; record.seedDiagnosisDigest = digest(record.diagnosis);
        record.job = await runConsistencyRepair({ input: specimen.input, candidate: specimen.candidate, reviewPolicy: 'task-fit',
          seedDiagnosis: record.diagnosis, complete, signal: controller.signal,
          limits: { calls: Math.max(0, plan.budget.maxCalls - trace.length - (i === 0 ? 3 : 0)) },
          saveCheckpoint: async state => { record.checkpoint = state; await persist(); } });
        record.status = record.job.status;
      } catch (e) { record.status = 'interrupted'; record.failure = failure(e); }
      finally { record.repairUsage = usageReport(trace.slice(offset)); await persist(); }
    }
  } finally { clearTimeout(timer); }
  const summary = { status: plan.runtime.fingerprint === (await identity()).fingerprint ? 'awaiting-content-assessment' : 'invalidated-runtime-change',
    mode, model: config.model, realModelCalls: mode === 'live' ? trace.length : 0, elapsedMs: Math.round(performance.now() - began), actualUsage: usageReport(trace),
    results: records.map(r => ({ id: r.id, status: r.status, initialFindings: r.diagnosis ? issues(r.diagnosis).map(c => ({ target: c.target, status: c.status })) : null,
      commits: (r.job || r.checkpoint)?.history.filter(h => h.committed).length || 0 })), qualityConclusion: null, learningEfficacy: 'not-evaluated', limitations: plan.limitations };
  await save(join(destination, 'summary.json'), summary); await writeFile(join(destination, 'review.html'), await taskFitHTML(plan, records, summary), 'utf8');
  return summary;
}
export async function taskFitHTML(plan, records, summary) {
  const css = await readFile(new URL('../../examples/capability-path/preview.css', import.meta.url), 'utf8');
  const prose = unit => unit.blocks.map(b => renderNoteHTML({ type: 'doc', content: noteBlocks(b.text, {}, { strict: true }) })).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:"><title>任务适配与实际回答 · 烛光笔记</title><style>${css}</style></head><body><main><div class="eyebrow">${summary.mode === 'live' ? '真实模型记录 · 待内容验收' : '离线协议测试 · 不评价语义质量'}</div><h1>区分必要核查、多余任务和实际解释</h1><p>${summary.actualUsage.calls} 次请求 · 输入 ${summary.actualUsage.promptTokens} / 输出 ${summary.actualUsage.completionTokens} token</p>${records.map(r => {
    const s = plan.specimens.find(s => s.id === r.id), job = r.job || r.checkpoint;
    return `<section><h2>${escape(r.id)}</h2><p>${escape(s.input.problem)}</p><p>预先登记：${escape(s.expected.action)} · 状态：${escape(r.status)} · 初次定位 ${r.diagnosis ? issues(r.diagnosis).length : '未知'} 处</p><details><summary>原始正文</summary><div class="prose">${prose(s.candidate.unit)}</div></details><div class="prose">${prose(job?.candidate.unit || s.candidate.unit)}</div><details><summary>具体定位与核对记录</summary><pre>${escape(JSON.stringify({ diagnosis: r.diagnosis, history: job?.history, failure: r.failure }, null, 2))}</pre></details></section>`;
  }).join('')}<footer>模型未见预期标签；内部规划不算读者得到的解释。任务适配不等于完整事实核查或学习收益。<a href="summary.json">请求统计</a> · <a href="plan.json">冻结计划</a></footer></main></body></html>`;
}
