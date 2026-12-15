import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCapabilityUnit, validateCapabilityInput, validateCapabilityFrame, validateCapabilityUnit,
  validateCapabilityReview, digest } from '../../server/ideal-tree/capability.mjs';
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
  for (const file of ['evals/capabilities/repair-experiment.mjs', 'scripts/evaluate-capability-repair.mjs'])
    tooling[file] = createHash('sha256').update(await readFile(resolve(root, file))).digest('hex');
  return { ...runtime, tooling, fingerprint: digest({ runtime: runtime.fingerprint, tooling }) };
}
export async function planCapabilityRepair(observed) {
  const input = validateCapabilityInput(observed.input), frame = validateCapabilityFrame(input, observed.before.frame);
  const unit = validateCapabilityUnit(input, frame, observed.before.unit);
  const diagnosis = validateCapabilityReview(input, frame, unit, null, observed.diagnosis);
  if (diagnosis.verdict !== 'revise') throw new Error('Repair probe requires unresolved, located findings');
  const specimen = { input, candidate: { frame, unit }, diagnosis };
  return { schema: 'capability-repair-experiment-v1', id: randomUUID(), createdAt: new Date().toISOString(),
    specimen, specimenDigest: digest(specimen), provenance: observed.provenance, runtime: await identity(),
    lanes: ['autonomous', 'provided-diagnosis'], budget: { ...capabilityBudget, autonomousCalls: 3 },
    limitations: ['Autonomous review never receives the recorded diagnosis.',
      'The provided-diagnosis lane tests correction with assistant-authored feedback, not autonomous diagnosis.',
      'The same saved draft is reused; neither lane creates a tree or drafts from scratch.',
      'Changed prose and model acceptance are not evidence of factual accuracy or learning gains.',
      'One failed public case is a development probe, not a general benchmark.'] };
}
export async function runCapabilityRepair(plan, { config, output, fetcher = fetch, mode = 'live', onProgress = () => {} }) {
  if (plan.schema !== 'capability-repair-experiment-v1' || plan.specimenDigest !== digest(plan.specimen)) throw new Error('Frozen repair specimen changed');
  if (!['live', 'transport-fixture'].includes(mode)) throw new Error('Unknown mode');
  if (resolve(plan.runtime.root) !== resolve(root) || plan.runtime.fingerprint !== (await identity()).fingerprint) throw new Error('Frozen repair runtime changed');
  if (JSON.stringify(plan.lanes) !== JSON.stringify(['autonomous', 'provided-diagnosis'])) throw new Error('Invalid repair lanes');
  for (const key of ['maxCalls', 'maxCompletionTokens', 'totalCompletionTokens', 'maxPromptCharacters', 'timeoutMs', 'autonomousCalls'])
    if (!Number.isSafeInteger(plan.budget[key]) || plan.budget[key] < 1) throw new Error(`Invalid repair budget: ${key}`);
  if (plan.budget.autonomousCalls >= plan.budget.maxCalls) throw new Error('Reserve calls for the correction probe');
  if (!Number.isFinite(plan.budget.temperature) || plan.budget.temperature < 0 || plan.budget.temperature > 2) throw new Error('Invalid temperature');
  if (!config.apiKey || !config.model || !config.baseUrl) throw new Error('Missing model configuration');
  const endpoint = new URL(config.baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid provider endpoint');
  const destination = resolve(output); await mkdir(resolve(destination, '..'), { recursive: true }); await mkdir(destination);
  await save(join(destination, 'plan.json'), plan);
  const trace = [], records = [], began = performance.now(), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('EVAL_TIME_BUDGET')), plan.budget.timeoutMs);
  const bounded = meteredFetcher(fetcher, plan.budget, trace);
  let lane, stage;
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
  try {
    for (lane of plan.lanes) {
      const offset = trace.length, started = performance.now();
      const record = { lane, diagnosisOrigin: lane === 'autonomous' ? 'model' : 'provided-assistant-review', status: 'running' };
      records.push(record);
      const persist = () => save(join(destination, `${lane}.json`), record);
      try {
        controller.signal.throwIfAborted();
        const complete = (messages, action) => runModel(config, messages, controller.signal, tracked, { action, onRequest: info => { stage = info.stage; } });
        complete.identity = { model: config.model, endpoint: config.baseUrl };
        const seed = { ...plan.specimen.candidate, ...(lane === 'provided-diagnosis' ? { review: plan.specimen.diagnosis } : {}) };
        record.job = await runCapabilityUnit({ input: plan.specimen.input, complete, seed, signal: controller.signal,
          limits: { calls: lane === 'autonomous' ? plan.budget.autonomousCalls : Math.max(0, plan.budget.maxCalls - trace.length) },
          saveCheckpoint: async checkpoint => { record.checkpoint = checkpoint; await persist(); } });
        record.status = record.job.status;
      } catch (error) {
        record.status = 'interrupted'; record.failure = { code: bounded.blockedReason || error.code || error.name, message: error.message };
      } finally {
        const job = record.job || record.checkpoint;
        record.initialVerdict = job?.history[0]?.review.verdict || job?.review?.verdict || null;
        record.changedParagraphs = job?.unit?.blocks.filter(block => !plan.specimen.candidate.unit.blocks.some(old => old.id === block.id && old.text === block.text)).length ?? null;
        record.elapsedMs = Math.round(performance.now() - started); record.usage = usageReport(trace.slice(offset)); await persist();
      }
    }
  } finally { clearTimeout(timer); }
  const summary = { status: (await identity()).fingerprint === plan.runtime.fingerprint ? 'awaiting-content-assessment' : 'invalidated-runtime-change',
    mode, realModelCalls: mode === 'live' ? trace.length : 0, model: config.model, elapsedMs: Math.round(performance.now() - began),
    actualUsage: usageReport(trace), results: records.map(({ lane, status, initialVerdict, changedParagraphs }) => ({ lane, status, initialVerdict, changedParagraphs })),
    qualityConclusion: null, learningEfficacy: 'not-evaluated', limitations: plan.limitations };
  await save(join(destination, 'summary.json'), summary);
  await writeFile(join(destination, 'review.html'), await repairReviewHTML(plan, records, summary), 'utf8');
  return summary;
}

export async function repairReviewHTML(plan, records, summary) {
  const css = await readFile(new URL('../../examples/capability-path/preview.css', import.meta.url), 'utf8');
  const prose = unit => unit?.blocks.map(b => renderNoteHTML({ type: 'doc', content: noteBlocks(b.text, {}, { strict: true }) })).join('') || '<p>尚无正文。</p>';
  const labels = { autonomous: '自行发现问题并修复', 'provided-diagnosis': '提供已定位意见后修复' };
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:"><title>识别与修复复测 · 烛光笔记</title><style>${css}</style></head><body><main><div class="eyebrow">${summary.mode === 'live' ? '真实模型输出 · 尚待内容验收' : '预设传输测试 · 不评估模型质量'}</div><h1>识别问题与真正修复，分别检查</h1><p>复用同一份公开案例失败稿。第一条流程未获得已有诊断；第二条获得协作助手此前给出的具体意见。正文改变和模型判定通过，均不等于内容正确。</p><p>${escape(plan.specimen.input.problem)}</p><p>${summary.actualUsage.calls} 次请求 · 输入 ${summary.actualUsage.promptTokens} / 输出 ${summary.actualUsage.completionTokens} token</p><details><summary>原失败稿</summary><div class="prose">${prose(plan.specimen.candidate.unit)}</div></details>${records.map(record => {
    const job = record.job || record.checkpoint;
    return `<section><h2>${labels[record.lane]}</h2><p>执行状态：${escape(record.status)} · 首次结论：${escape(record.initialVerdict || '未得到')} · 正文变化 ${record.changedParagraphs ?? '未知'} 段</p>${record.failure ? `<p>${escape(record.failure.message)}</p>` : ''}<div class="prose">${prose(job?.unit)}</div><details><summary>审查与修订轨迹</summary>${(job?.history || []).map(h => `<p>${escape(h.reviewOrigin || '')} · ${escape(h.review.summary)}</p>${h.responses.map(r => `<p>${escape(r.findingId)} · ${escape(r.disposition)}：${escape(r.reason)}</p>`).join('')}`).join('')}<p>${escape(job?.review?.summary || '尚未完成审查。')}</p></details></section>`;
  }).join('')}<footer>本次仅用开发案例，不访问个人资料库，不修改正式学习树。金额未由服务商返回。<a href="summary.json">完整统计</a></footer></main></body></html>`;
}
