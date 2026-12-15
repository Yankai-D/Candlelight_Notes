import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { capabilityCases, capabilityFixture, capabilityReviewFixture } from '../evals/capabilities/cases.mjs';
import { planCapabilityExperiment, runCapabilityComparison } from '../evals/capabilities/experiment.mjs';
import { runCapabilityUnit } from '../server/ideal-tree/capability.mjs';
import { reserveExecutionCall } from '../server/execution.mjs';

const { values } = parseArgs({ options: { demo: { type: 'boolean' }, live: { type: 'boolean' },
  plan: { type: 'string' }, case: { type: 'string' }, out: { type: 'string' }, 'ack-public-evaluation': { type: 'boolean' } } });
if (values.demo && values.live) throw new Error('Choose demo or live');
if (values.live && (!values.plan || !values['ack-public-evaluation'])) throw new Error('Live calls require a frozen --plan and explicit --ack-public-evaluation');
if (values.demo && values.plan || values.plan && values.case) throw new Error('Do not modify the inputs of a frozen plan');
const selected = values.case ? capabilityCases.find(c => c.id === values.case) : capabilityCases[0];
if (!selected) throw new Error('Unknown capability development case');
const output = resolve(values.out || `artifacts/capability-evaluation/${Date.now()}-${values.demo ? 'demo' : values.live ? 'live' : 'plan'}`);
if (values.demo) {
  await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
  process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
  const cases = values.case ? [selected] : capabilityCases, results = [];
  for (const testCase of cases) {
    const calls = [];
    const complete = async (messages, stage) => {
      await reserveExecutionCall(); calls.push(stage);
      const context = JSON.parse(messages[1].content), fixture = capabilityFixture(testCase.input);
      if (stage === 'capability-frame') return JSON.stringify(fixture.frame);
      if (stage === 'capability-compose') return JSON.stringify(fixture.unit);
      return JSON.stringify(capabilityReviewFixture(context));
    };
    complete.identity = { model: 'scripted-fixture-not-a-model', endpoint: 'offline' };
    const job = await runCapabilityUnit({ input: testCase.input, complete,
      saveCheckpoint: state => writeFile(join(output, `${testCase.id}.json`), JSON.stringify(state, null, 2)) });
    results.push({ caseId: testCase.id, status: job.status, scriptedCalls: calls, actualModelCalls: 0 });
  }
  const summary = { status: 'simulation-only', results, qualityConclusion: null, realModelCalls: 0,
    explanation: 'Preset responses verify orchestration only; none of these cases demonstrates model quality.' };
  await writeFile(join(output, 'summary.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify({ output, ...summary }));
} else if (values.live) {
  const plan = JSON.parse(await readFile(resolve(values.plan), 'utf8'));
  try { process.loadEnvFile(resolve('.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const config = { apiKey: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL, baseUrl: process.env.DEEPSEEK_BASE_URL };
  process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
  const summary = await runCapabilityComparison(plan, { config, output, onProgress: value => console.log(JSON.stringify(value)) });
  console.log(JSON.stringify({ output, ...summary }));
} else {
  if (values.plan) throw new Error('Use --live to execute a frozen plan');
  const plan = await planCapabilityExperiment(selected);
  await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
  await writeFile(join(output, 'plan.json'), JSON.stringify(plan, null, 2));
  console.log(JSON.stringify({ status: 'planned-not-executed', output, caseId: selected.id, budget: plan.budget, realModelCalls: 0 }));
}
