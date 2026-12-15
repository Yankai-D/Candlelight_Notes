import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditSpecimens } from './audit-cases.mjs';
import { digest, capabilityRequest, capabilityCandidateDigest, capabilityReviewTargets, validateCapabilityInput,
  validateCapabilityFrame, validateCapabilityUnit, runCapabilityUnit } from '../../server/ideal-tree/capability.mjs';
import { auditContractMessages, validateAuditContract, auditedReviewMessages, validateAuditedReview, baseCapabilityReview } from '../../server/ideal-tree/capability-audit.mjs';
import { executionScope, runStage } from '../../server/execution.mjs';
import { runModel } from '../../server/harness.mjs';
import { meteredFetcher } from '../../server/model-budget.mjs';
import { atomicWrite } from '../../server/atomic-file.mjs';
import { runtimeIdentity, usageReport } from '../lectures/experiment.mjs';
import { capabilityBudget } from './experiment.mjs';
import { noteBlocks } from '../../shared/note-format.mjs';
import { renderNoteHTML, escapeHTML as escape } from '../../shared/note-html.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const save = (path, value) => atomicWrite(path, JSON.stringify(value, null, 2) + '\n');
async function identity() {
  const runtime = await runtimeIdentity(root), tooling = {};
  for (const path of ['evals/capabilities/audit-experiment.mjs', 'evals/capabilities/audit-cases.mjs', 'scripts/evaluate-capability-audit.mjs'])
    tooling[path] = createHash('sha256').update(await readFile(resolve(root, path))).digest('hex');
  return { ...runtime, tooling, fingerprint: digest({ runtime: runtime.fingerprint, tooling }) };
}
function validateSpecimens(specimens) {
  const input = validateCapabilityInput(specimens.input);
  if (JSON.stringify(specimens.cases.map(c => c.id)) !== JSON.stringify(['original', 'partial', 'corrected'])) throw new Error('Invalid calibration cases');
  for (const { candidate } of specimens.cases) validateCapabilityUnit(input, validateCapabilityFrame(input, candidate.frame), candidate.unit);
}
export async function planCapabilityAudit() {
  const specimens = await auditSpecimens(); validateSpecimens(specimens);
  return { schema: 'capability-audit-experiment-v1', id: randomUUID(), createdAt: new Date().toISOString(), specimens,
    specimenDigest: digest(specimens), runtime: await identity(), budget: { ...capabilityBudget },
    correction: { caseId: 'original', onlyIf: 'model-review-revise', diagnosisOrigin: 'preceding-model-review' },
    limitations: ['Three related development examples do not establish general detection accuracy or teaching gains.',
      'The corrected control is authored by the assistant; acceptance is not independent proof of correctness.',
      'Expected outcomes and provenance are withheld from all model calls.',
      'The contract is generated once from original inputs only, and reused across candidates and correction.',
      'The correction lane uses the new model diagnosis, never the recorded assistant diagnosis.',
      'No tree, private library, document generation or production integration is involved.'] };
}
export async function runCapabilityAudit(plan, { config, output, fetcher = fetch, mode = 'live', onProgress = () => {} }) {
  if (plan.schema !== 'capability-audit-experiment-v1' || plan.specimenDigest !== digest(plan.specimens)) throw new Error('Frozen audit specimens changed');
  validateSpecimens(plan.specimens);
  if (resolve(plan.runtime.root) !== resolve(root) || plan.runtime.fingerprint !== (await identity()).fingerprint) throw new Error('Frozen audit runtime changed');
  if (!['live', 'transport-fixture'].includes(mode)) throw new Error('Unknown mode');
  for (const key of ['maxCalls', 'maxCompletionTokens', 'totalCompletionTokens', 'maxPromptCharacters', 'timeoutMs'])
    if (!Number.isSafeInteger(plan.budget[key]) || plan.budget[key] < 1 || plan.budget[key] > capabilityBudget[key]) throw new Error(`Invalid evaluation ceiling: ${key}`);
  if (plan.budget.temperature !== 0) throw new Error('Fixed calibration temperature required');
  if (JSON.stringify(plan.correction) !== JSON.stringify({ caseId: 'original', onlyIf: 'model-review-revise', diagnosisOrigin: 'preceding-model-review' })) throw new Error('Frozen correction policy changed');
  if (!config.apiKey || !config.model || !config.baseUrl) throw new Error('Missing model configuration');
  const endpoint = new URL(config.baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid provider endpoint');
  const destination = resolve(output); await mkdir(resolve(destination, '..'), { recursive: true }); await mkdir(destination);
  await save(join(destination, 'plan.json'), plan);
  const trace = [], records = [], began = performance.now(), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('EVAL_TIME_BUDGET')), plan.budget.timeoutMs);
  const bounded = meteredFetcher(fetcher, plan.budget, trace);
  let lane = 'contract', stage, contract, contractFailure, correction;
  const failure = error => ({ code: bounded.blockedReason || error.code || error.name, message: error.message });
  const tracked = async (url, options) => {
    const index = trace.length;
    try { return await bounded(url, options); }
    finally {
      if (trace[index]) Object.assign(trace[index], { lane, stage });
      if (bounded.blockedReason) controller.abort(new Error(bounded.blockedReason));
      await save(join(destination, 'trace.json'), trace);
      onProgress({ lane, stage, totalCalls: trace.length, status: trace[index]?.status || 'blocked' });
    }
  };
  const complete = (messages, action) => runModel(config, messages, controller.signal, tracked, { action, onRequest: info => { stage = info.stage; } });
  complete.identity = { model: config.model, endpoint: config.baseUrl };
  const { input } = plan.specimens;
  const execute = async (record, path, operation) => {
    const offset = trace.length;
    try {
      controller.signal.throwIfAborted();
      const value = await executionScope({ binding: digest({ plan: plan.id, lane }), limits: { calls: 3 },
        save: async state => { record.execution = state; await save(path, record); return true; } }, operation);
      record.value = value; record.status = 'completed'; return value;
    } catch (error) { record.status = 'interrupted'; record.failure = failure(error); }
    finally { record.usage = usageReport(trace.slice(offset)); await save(path, record); }
  };
  try {
    const contractRecord = { status: 'running' };
    contract = await execute(contractRecord, join(destination, 'contract.json'), async () => (await runStage({ stage: 'capability-audit-contract',
      messages: auditContractMessages(input), complete, signal: controller.signal, validate: raw => validateAuditContract(input, raw) })).value);
    contractFailure = contractRecord.failure;
    if (contract) {
      for (const specimen of plan.specimens.cases) {
        lane = specimen.id;
        const record = { id: lane, status: 'running' }; records.push(record);
        // Only original input and candidate reach the reviewer. No expected
        // verdict, prior diagnosis, authorship or candidate labels are supplied.
        const { frame, unit } = specimen.candidate;
        const context = { ...capabilityRequest(input), sources: input.sources, frame, unit,
          requestDigest: digest(capabilityRequest(input)), candidateDigest: capabilityCandidateDigest(frame, unit),
          reviewTargets: [...capabilityReviewTargets(frame, unit).keys()], previous: null, repairResponses: [] };
        await execute(record, join(destination, `${lane}.json`), async () => (await runStage({ stage: 'capability-grounded-review',
          messages: auditedReviewMessages(context, contract), complete, signal: controller.signal,
          validate: raw => validateAuditedReview(input, frame, unit, null, contract, raw) })).value);
      }
      const diagnosis = records.find(r => r.id === plan.correction.caseId)?.value;
      if (diagnosis?.verdict === 'revise' && !controller.signal.aborted && trace.length < plan.budget.maxCalls) {
        lane = 'model-directed-correction';
        correction = { status: 'running', diagnosisOrigin: 'preceding-model-review', diagnosisDigest: digest(diagnosis) };
        const persist = () => save(join(destination, 'correction.json'), correction), offset = trace.length;
        try {
          const candidate = plan.specimens.cases.find(c => c.id === plan.correction.caseId).candidate;
          correction.job = await runCapabilityUnit({ input, complete, signal: controller.signal,
            reviewPolicy: 'independent-contract', auditContract: contract, seed: { ...candidate, review: baseCapabilityReview(diagnosis) },
            limits: { calls: plan.budget.maxCalls - trace.length }, saveCheckpoint: async checkpoint => { correction.checkpoint = checkpoint; await persist(); } });
          correction.status = correction.job.status;
        } catch (error) { correction.status = 'interrupted'; correction.failure = failure(error); }
        finally { correction.usage = usageReport(trace.slice(offset)); await persist(); }
      }
    }
  } finally { clearTimeout(timer); }
  const summary = { status: (await identity()).fingerprint === plan.runtime.fingerprint ? 'awaiting-content-assessment' : 'invalidated-runtime-change',
    mode, realModelCalls: mode === 'live' ? trace.length : 0, model: config.model, elapsedMs: Math.round(performance.now() - began),
    actualUsage: usageReport(trace), contractStatus: contract ? 'completed' : 'interrupted', ...(contractFailure ? { contractFailure } : {}),
    results: records.map(r => ({ id: r.id, status: r.status, verdict: r.value?.verdict || null })),
    correctionStatus: correction?.status || 'not-run', qualityConclusion: null, learningEfficacy: 'not-evaluated', limitations: plan.limitations };
  await save(join(destination, 'summary.json'), summary);
  await writeFile(join(destination, 'review.html'), await auditReviewHTML(plan, records, correction, summary), 'utf8');
  return summary;
}
export async function auditReviewHTML(plan, records, correction, summary) {
  const css = await readFile(new URL('../../examples/capability-path/preview.css', import.meta.url), 'utf8');
  const prose = unit => unit.blocks.map(b => renderNoteHTML({ type: 'doc', content: noteBlocks(b.text, {}, { strict: true }) })).join('');
  const labels = { original: '原失败稿', partial: '上轮真实修订稿', corrected: '人工修正对照稿' };
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:"><title>独立审查复测 · 烛光笔记</title><style>${css}</style></head><body><main><div class="eyebrow">${summary.mode === 'live' ? '真实模型调用 · 待内容验收' : '预设传输测试 · 不评价语义质量'}</div><h1>审查能否发现问题，也放过正确解释</h1><p>三个版本共用原始目标、来源及独立提取的验收依据。预期判定、稿件来历与旧诊断不交给模型。</p><p>${summary.actualUsage.calls} 次请求 · 输入 ${summary.actualUsage.promptTokens} / 输出 ${summary.actualUsage.completionTokens} token</p>${plan.specimens.cases.map(c => {
    const record = records.find(r => r.id === c.id);
    return `<section><h2>${labels[c.id]}</h2><p>预先登记：${escape(c.expected.verdict)} · 本次判定：${escape(record?.value?.verdict || '未完成')}</p><p>${escape(record?.value?.summary || record?.failure?.message || '')}</p><div class="prose">${prose(c.candidate.unit)}</div><details><summary>定位意见与原规划</summary>${(record?.value?.findings || []).map(f => `<p><strong>${escape(f.target)}</strong>：${escape(f.problem)}</p>`).join('')}<pre>${escape(JSON.stringify(c.candidate.frame, null, 2))}</pre></details></section>`;
  }).join('')}${correction ? `<section><h2>由本次模型诊断驱动的修订</h2><p>状态：${escape(correction.status)}；共 ${correction.usage.calls} 次请求。未传入此前的人工诊断。</p><div class="prose">${prose((correction.job || correction.checkpoint).unit)}</div><p>${escape((correction.job || correction.checkpoint).review?.summary || '')}</p></section>` : ''}<footer>这是同一公开案例的开发检查，不是通用准确率或学习效果测量。<a href="summary.json">调用统计</a> · <a href="contract.json">独立验收依据</a> · <a href="plan.json">预先登记</a></footer></main></body></html>`;
}
