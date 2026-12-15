import { randomUUID, randomInt } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IdealRunner } from '../../server/ideal-tree/runner.mjs';
import { runModel } from '../../server/harness.mjs';
import { runCapabilityUnit, digest } from '../../server/ideal-tree/capability.mjs';
import { atomicWrite } from '../../server/atomic-file.mjs';
import { meteredFetcher } from '../../server/model-budget.mjs';
import { runtimeIdentity, usageReport } from '../lectures/experiment.mjs';
import { noteBlocks } from '../../shared/note-format.mjs';
import { renderNoteHTML, escapeHTML as escape } from '../../shared/note-html.mjs';

// Current IdealRunner has seven normal stages, including the knowledge guide
// and derived route. Frozen prior plans keep their own recorded allowance.
export const capabilityBudget = { maxCalls: 12, maxCallsPerArm: 8, maxCompletionTokens: 8192,
  totalCompletionTokens: 32768, maxPromptCharacters: 90000, timeoutMs: 600000, temperature: 0 };
const saveJSON = (path, value) => atomicWrite(path, JSON.stringify(value, null, 2) + '\n');
const moduleRoot = fileURLToPath(new URL('../../', import.meta.url));
export async function planCapabilityExperiment(testCase) {
  return { schema: 'capability-comparison-v1', id: randomUUID(), createdAt: new Date().toISOString(),
    testCase, caseDigest: digest(testCase), runtime: await runtimeIdentity(moduleRoot),
    order: randomInt(2) ? ['existing', 'candidate'] : ['candidate', 'existing'], budget: { ...capabilityBudget },
    scope: 'One source-bounded capability fragment. Existing IdealRunner vs experimental content pipeline; same model, goal, profile and frozen source pool.',
    limitations: ['Frozen evidence is provided to both arms; this does not evaluate web retrieval.',
      'A learning arrangement and a synthesized teaching unit have different output formats; this is a workflow comparison, not an isolated prompt ablation.',
      'One run per arm does not establish statistical superiority or learning effectiveness.',
      'The numeric limits apply only to this explicitly invoked experiment; production limits are unchanged.',
      'Sources are short excerpts; unsupported claims must remain bounded. Missing provider usage is unknown, never zero.'] };
}
function frozenTools(input) {
  const sources = input.sources.map(s => ({ ...s,
    level: s.level === 'body-excerpt' ? 'body' : s.level === 'abstract' ? 'abstract' : 'local',
    checkedAt: 1 }));
  return { search: async () => ({ sources: structuredClone(sources), problems: [] }),
    read: async url => {
      const source = sources.find(s => s.url === url);
      if (!source) throw new Error('This evaluation uses a frozen source pool; no new network retrieval.');
      return structuredClone(source);
    } };
}

export async function runCapabilityComparison(plan, { config, output, fetcher = fetch, onProgress = () => {}, mode = 'live' }) {
  if (plan.schema !== 'capability-comparison-v1' || digest(plan.testCase) !== plan.caseDigest) throw new Error('Frozen case changed');
  if (!['live', 'transport-fixture'].includes(mode)) throw new Error('Unknown evaluation mode');
  if (resolve(plan.runtime.root) !== resolve(moduleRoot)) throw new Error('The frozen runtime is not the runtime executing this comparison');
  if (plan.order.length !== 2 || new Set(plan.order).size !== 2 || plan.order.some(arm => !['existing', 'candidate'].includes(arm))) throw new Error('Comparison requires two different arms');
  for (const key of ['maxCalls', 'maxCallsPerArm', 'maxCompletionTokens', 'totalCompletionTokens', 'maxPromptCharacters', 'timeoutMs'])
    if (!Number.isSafeInteger(plan.budget[key]) || plan.budget[key] < 1) throw new Error(`Invalid evaluation budget: ${key}`);
  if (!Number.isFinite(plan.budget.temperature) || plan.budget.temperature < 0 || plan.budget.temperature > 2) throw new Error('Invalid evaluation temperature');
  const current = await runtimeIdentity(plan.runtime.root);
  if (current.fingerprint !== plan.runtime.fingerprint) throw new Error('Frozen runtime changed; create a new plan');
  if (!config.apiKey || !config.model || !config.baseUrl) throw new Error('Configure the local provider before a live comparison');
  const endpoint = new URL(config.baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid provider endpoint');
  const destination = resolve(output);
  await mkdir(resolve(destination, '..'), { recursive: true }); await mkdir(destination); // exclusive, no silent paid resume
  await saveJSON(join(destination, 'plan.json'), plan);
  const trace = [], results = [], started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('EVAL_TIME_BUDGET')), plan.budget.timeoutMs);
  const bounded = meteredFetcher(fetcher, plan.budget, trace);
  const identity = { model: config.model, endpoint: config.baseUrl };
  let stage = 'preparing', activeArm;
  const tracked = async (url, options) => {
    const index = trace.length;
    try { return await bounded(url, options); }
    finally {
      if (trace[index]) Object.assign(trace[index], { stage, arm: activeArm });
      if (bounded.blockedReason) controller.abort(new Error(bounded.blockedReason));
      await saveJSON(join(destination, 'trace.json'), trace);
      onProgress({ arm: activeArm, stage, totalCalls: trace.length, status: trace[index]?.status || 'blocked' });
    }
  };
  try {
    for (const arm of plan.order) {
      activeArm = arm;
      const before = trace.length, began = performance.now();
      const record = { arm, status: 'running', model: config.model, sourceDigest: digest(plan.testCase.input.sources),
        inputDigest: digest(plan.testCase.input), elapsedMs: null, qualityConclusion: null };
      results.push(record);
      const persist = () => saveJSON(join(destination, `${arm}.json`), record);
      try {
        controller.signal.throwIfAborted();
        if (arm === 'candidate') {
          const complete = (messages, action) => runModel(config, messages, controller.signal, tracked,
            { action, onRequest: info => { stage = info.stage; } });
          complete.identity = identity;
          record.job = await runCapabilityUnit({ input: plan.testCase.input, complete, signal: controller.signal,
            limits: { calls: plan.budget.maxCallsPerArm },
            saveCheckpoint: async state => { record.checkpoint = state; await persist(); } });
          record.status = record.job.status;
        } else {
          const runner = new IdealRunner({ directory: join(destination, 'existing-checkpoints'), tools: frozenTools(plan.testCase.input), maxCalls: plan.budget.maxCallsPerArm, retryDelay: 0 });
          const complete = (messages, task) => runModel(config, messages,
            AbortSignal.any([controller.signal, task.signal]), tracked, { action: task.stage === 'recovery-plan' ? task.stage : `ideal-${task.stage}`,
              onRequest: info => { stage = info.stage; task.onRequest?.(info); }, onCompletion: task.onCompletion });
          complete.identity = identity;
          const input = plan.testCase.input;
          const started = await runner.command({ action: 'ideal-tree', command: 'create', requestId: randomUUID(),
            input: { goal: `${input.goal}\n当前问题：${input.problem}\n场景性质：${input.scenarioOrigin}（原创假设，不是真实实验）`, profile: input.profile, library: [] } }, complete, config.model);
          await runner.active.get(started.job.id)?.promise;
          record.job = await runner.store.read(started.job.id);
          record.status = record.job.status;
        }
      } catch (error) { record.status = 'interrupted'; record.failure = { code: bounded.blockedReason || error.code || error.name, message: error.message }; }
      finally {
        record.elapsedMs = Math.round(performance.now() - began);
        record.usage = usageReport(trace.slice(before)); await persist();
      }
    }
  } finally { clearTimeout(timer); }
  const after = await runtimeIdentity(plan.runtime.root);
  const summary = { status: after.fingerprint === plan.runtime.fingerprint ? 'awaiting-independent-review' : 'invalidated-runtime-change',
    mode, realModelCalls: mode === 'live' ? trace.length : 0,
    sourceBounded: true, planDigest: digest(plan), model: config.model, elapsedMs: Math.round(performance.now() - started),
    actualUsage: usageReport(trace), resultStates: results.map(({ arm, status }) => ({ arm, status })),
    qualityConclusion: null, learningEfficacy: 'not-evaluated', limitations: plan.limitations };
  await saveJSON(join(destination, 'summary.json'), summary);
  await writeFile(join(destination, 'review.html'), await capabilityReviewHTML(plan, results, mode), 'utf8');
  await saveJSON(join(destination, 'private-mapping.json'), Object.fromEntries(results.map((r, i) => [String.fromCharCode(65 + i), r.arm])));
  await saveJSON(join(destination, 'ratings.template.json'), { status: 'unreviewed', caseId: plan.testCase.id,
    versions: results.map((r, i) => ({ version: String.fromCharCode(65 + i), usable: null,
      questions: plan.testCase.questions.map(question => ({ question, verdict: null, evidence: '' })),
      unsupportedClaims: [], explanationGaps: [], unnecessaryReading: [], notes: '' })), preference: null, rationale: '' });
  return summary;
}

export async function capabilityReviewHTML(plan, results, mode = 'live') {
  const css = await readFile(new URL('../../examples/capability-path/preview.css', import.meta.url), 'utf8');
  const prose = text => renderNoteHTML({ type: 'doc', content: noteBlocks(text, {}, { strict: true }) });
  const html = record => record.arm === 'candidate'
    ? (record.job?.unit || record.checkpoint?.unit)?.blocks.map(b => `${prose(b.text)}<small>依据：${escape(b.basis)} · ${escape(b.sourceIds.join(', ') || '未引用外部来源')}</small>`).join('') || '<p>本版本未完成正文。</p>'
    : Object.values(record.job?.branches || {}).flatMap(b => b.nodes).map(n => `<h3>${escape(n.title)}</h3>${prose(n.body)}`).join('') || '<p>本版本未完成内容。</p>';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:"><title>能力内容对照审阅</title><style>${css}</style></head><body><main><div class="eyebrow">${mode === 'live' ? '真实模型输出 · 待独立审阅' : '预设传输测试数据 · 不评估模型质量'}</div><h1>${escape(plan.testCase.title)}</h1><p>同一模型、目标、画像和固定来源池。内容顺序随机，标签不代表优劣；不同输出形式可能暴露流程差异。这次不评估自动搜索能力。</p><p>${escape(plan.testCase.input.problem)}</p>${results.map((r, i) => `<section><h2>版本 ${String.fromCharCode(65 + i)}</h2><p class="muted">执行状态：${escape(r.status)}</p><div class="prose">${html(r)}</div></section>`).join('')}<h2>审阅时实际核对</h2><ul>${plan.testCase.questions.map(q => `<li>${escape(q)}</li>`).join('')}</ul><details><summary>两版共同使用的来源与范围</summary>${plan.testCase.input.sources.map(s => `<h3><a href="${escape(s.url)}" target="_blank" rel="noreferrer">${escape(s.title)}</a></h3><p>${escape(s.extent)}</p><blockquote>${escape(s.text)}</blockquote>`).join('')}</details><footer>没有自动教学质量分数。具体成本见 summary.json；版本映射单独保存。模型自评通过不证明用户能力提升。</footer></main></body></html>`;
}
