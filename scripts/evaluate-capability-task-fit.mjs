import { parseArgs } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { planTaskFit, runTaskFit } from '../evals/capabilities/task-fit-experiment.mjs';
const { values } = parseArgs({ options: { live: { type: 'boolean' }, plan: { type: 'string' }, out: { type: 'string' }, 'ack-public-evaluation': { type: 'boolean' } } });
const output = resolve(values.out || `artifacts/capability-evaluation/${Date.now()}-task-fit-${values.live ? 'live' : 'plan'}`);
if (values.live) {
  if (!values.plan || !values['ack-public-evaluation']) throw new Error('Live evaluation requires a frozen plan and public-material acknowledgement');
  const path = resolve(values.plan), plan = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(join(dirname(path), 'execution-claim.json'), JSON.stringify({ output, claimedAt: new Date().toISOString() }), { flag: 'wx' });
  process.loadEnvFile(resolve('.env')); process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
  const config = { apiKey: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL, baseUrl: process.env.DEEPSEEK_BASE_URL };
  console.log(JSON.stringify({ output, ...await runTaskFit(plan, { config, output, onProgress: event => console.log(JSON.stringify(event)) }) }));
} else {
  if (values.plan) throw new Error('Use --live to execute the plan');
  const plan = await planTaskFit(); await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
  await writeFile(join(output, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  console.log(JSON.stringify({ output, realModelCalls: 0, status: 'planned-not-executed', budget: plan.budget }));
}
