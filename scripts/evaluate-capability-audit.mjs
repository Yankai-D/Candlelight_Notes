import { parseArgs } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { planCapabilityAudit, runCapabilityAudit } from '../evals/capabilities/audit-experiment.mjs';
const { values } = parseArgs({ options: { live: { type: 'boolean' }, plan: { type: 'string' }, out: { type: 'string' }, 'ack-public-evaluation': { type: 'boolean' } } });
const output = resolve(values.out || `artifacts/capability-evaluation/${Date.now()}-audit-${values.live ? 'live' : 'plan'}`);
if (values.live) {
  if (!values.plan || !values['ack-public-evaluation']) throw new Error('Live evaluation requires a frozen plan and acknowledgement');
  const plan = JSON.parse(await readFile(resolve(values.plan), 'utf8'));
  process.loadEnvFile(resolve('.env'));
  const config = { apiKey: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL, baseUrl: process.env.DEEPSEEK_BASE_URL };
  process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
  const result = await runCapabilityAudit(plan, { config, output, onProgress: event => console.log(JSON.stringify(event)) });
  console.log(JSON.stringify({ output, ...result }));
} else {
  if (values.plan) throw new Error('Use --live for a frozen plan');
  const plan = await planCapabilityAudit();
  await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
  await writeFile(join(output, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  console.log(JSON.stringify({ output, status: 'planned-not-executed', budget: plan.budget, realModelCalls: 0 }));
}
