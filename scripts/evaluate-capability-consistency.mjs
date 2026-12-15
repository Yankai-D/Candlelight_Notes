import { parseArgs } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { digest } from '../server/ideal-tree/capability.mjs';
import { consistencyMessages, validateConsistency } from '../server/ideal-tree/capability-consistency.mjs';
import { executionScope, runStage } from '../server/execution.mjs';
import { runModel } from '../server/harness.mjs';
import { meteredFetcher } from '../server/model-budget.mjs';
import { atomicWrite } from '../server/atomic-file.mjs';
import { runtimeIdentity, usageReport } from '../evals/lectures/experiment.mjs';
import { capabilityBudget } from '../evals/capabilities/experiment.mjs';

const { values } = parseArgs({ options: { prior: { type: 'string' }, out: { type: 'string' }, 'ack-public-evaluation': { type: 'boolean' } } });
if (!values.prior || !values.out || !values['ack-public-evaluation']) throw new Error('Explicit prior run, output and public evaluation acknowledgement required');
const prior = resolve(values.prior), output = resolve(values.out);
const plan = JSON.parse(await readFile(join(prior, 'plan.json'), 'utf8')), priorTrace = JSON.parse(await readFile(join(prior, 'trace.json'), 'utf8'));
if (plan.schema !== 'capability-audit-experiment-v1' || plan.specimenDigest !== digest(plan.specimens) || !priorTrace.length) throw new Error('Invalid previous evaluation');
for (const key of ['maxCalls', 'maxCompletionTokens', 'totalCompletionTokens', 'maxPromptCharacters', 'timeoutMs'])
  if (!Number.isSafeInteger(plan.budget[key]) || plan.budget[key] < 1 || plan.budget[key] > capabilityBudget[key]) throw new Error('Invalid prior evaluation ceiling');
// Claim the remaining allowance once across ALL output directories. Creating
// another directory must never recreate a previously consumed paid budget.
await writeFile(join(prior, 'consistency-continuation.json'), JSON.stringify({ output, priorTraceDigest: digest(priorTrace), claimedAt: new Date().toISOString() }, null, 2), { flag: 'wx' });
const deadline = Date.parse(priorTrace[0].startedAt) + plan.budget.timeoutMs;
const budget = { ...plan.budget, maxCalls: plan.budget.maxCalls - priorTrace.length,
  totalCompletionTokens: plan.budget.totalCompletionTokens - priorTrace.at(-1).chargedCompletionTokens,
  timeoutMs: Math.floor(deadline - Date.now()) };
if (budget.maxCalls <= 0 || budget.totalCompletionTokens <= 0 || budget.timeoutMs <= 0) throw new Error('Previous evaluation allowance is exhausted; do not reset the budget');
await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
const save = (name, value) => atomicWrite(join(output, name), JSON.stringify(value, null, 2) + '\n');
const runtime = await runtimeIdentity(resolve('.'));
const toolingDigest = digest(await readFile(new URL('./evaluate-capability-consistency.mjs', import.meta.url), 'utf8'));
await save('plan.json', { schema: 'capability-consistency-continuation-v1', prior, priorTraceDigest: digest(priorTrace), runtime,
  toolingDigest, specimenDigest: plan.specimenDigest, budget, absoluteDeadline: new Date(deadline).toISOString(),
  scope: 'Narrow claim consistency probe. Shares the remaining physical request, output-token and time allowance of the previous run. Expected labels are never sent.' });
process.loadEnvFile(resolve('.env'));
const config = { apiKey: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL, baseUrl: process.env.DEEPSEEK_BASE_URL };
process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
const trace = [], records = [], controller = new AbortController(), began = performance.now();
const timer = setTimeout(() => controller.abort(new Error('EVAL_TIME_BUDGET')), budget.timeoutMs);
const bounded = meteredFetcher(fetch, budget, trace);
let lane, stage;
const tracked = async (url, options) => {
  const index = trace.length;
  try { return await bounded(url, options); }
  finally {
    if (trace[index]) Object.assign(trace[index], { lane, stage });
    if (bounded.blockedReason) controller.abort(new Error(bounded.blockedReason));
    await save('trace.json', trace); console.log(JSON.stringify({ lane, totalRoundCalls: priorTrace.length + trace.length }));
  }
};
const complete = (messages, action) => runModel(config, messages, controller.signal, tracked, { action, onRequest: info => { stage = info.stage; } });
try {
  for (const c of plan.specimens.cases) {
    lane = c.id; const record = { id: lane, status: 'running' }, offset = trace.length; records.push(record);
    try {
      controller.signal.throwIfAborted();
      record.value = await executionScope({ binding: digest({ runtime: runtime.fingerprint, input: plan.specimens.input, candidate: c.candidate }), limits: { calls: 2 },
        save: async state => { record.execution = state; await save(`${lane}.json`, record); return true; } }, async () => (await runStage({ stage: 'capability-consistency',
          messages: consistencyMessages(plan.specimens.input, c.candidate.frame, c.candidate.unit), complete, signal: controller.signal,
          validate: raw => validateConsistency(plan.specimens.input, c.candidate.frame, c.candidate.unit, raw) })).value);
      record.status = 'completed';
    } catch (error) { record.status = 'interrupted'; record.failure = { code: bounded.blockedReason || error.code || error.name, message: error.message }; }
    finally { record.usage = usageReport(trace.slice(offset)); await save(`${lane}.json`, record); }
  }
} finally { clearTimeout(timer); }
const summary = { status: runtime.fingerprint === (await runtimeIdentity(resolve('.'))).fingerprint
  && toolingDigest === digest(await readFile(new URL('./evaluate-capability-consistency.mjs', import.meta.url), 'utf8')) ? 'awaiting-content-assessment' : 'invalidated-runtime-change',
  realModelCalls: trace.length, totalRoundCalls: priorTrace.length + trace.length, elapsedMs: Math.round(performance.now() - began),
  actualUsage: usageReport(trace), totalRoundUsage: usageReport([...priorTrace, ...trace]),
  results: records.map(r => ({ id: r.id, status: r.status, findings: r.value?.checks.filter(c => c.status !== 'consistent') || [] })),
  limitation: 'This only tests factual compatibility of selected assertions; it does not approve teaching quality or completeness.' };
await save('summary.json', summary); console.log(JSON.stringify({ output, ...summary }));
