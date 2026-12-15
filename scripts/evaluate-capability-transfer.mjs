import { parseArgs } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { planRepairTransfer, runRepairTransfer } from '../evals/capabilities/repair-transfer-experiment.mjs';
const { values } = parseArgs({ options: { live: { type: 'boolean' }, plan: { type: 'string' }, out: { type: 'string' }, 'ack-public-evaluation': { type: 'boolean' } } });
const output = resolve(values.out || `artifacts/capability-evaluation/${Date.now()}-transfer-${values.live ? 'live' : 'plan'}`);
if (values.live) {
  if (!values.plan || !values['ack-public-evaluation']) throw new Error('Live transfer requires a frozen plan and public evaluation acknowledgement');
  const path = resolve(values.plan), plan = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(join(dirname(path), 'execution-claim.json'), JSON.stringify({ output, claimedAt: new Date().toISOString() }), { flag: 'wx' });
  process.loadEnvFile(resolve('.env'));
  process.env.READING_TREE_DIAGNOSTIC_DIR = join(output, 'diagnostics');
  const config = { apiKey: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL, baseUrl: process.env.DEEPSEEK_BASE_URL };
  console.log(JSON.stringify({ output, ...await runRepairTransfer(plan, { config, output, onProgress: e => console.log(JSON.stringify(e)) }) }));
} else {
  if (values.plan) throw new Error('Use --live to execute a frozen plan');
  const plan = await planRepairTransfer(); await mkdir(resolve(output, '..'), { recursive: true }); await mkdir(output);
  await writeFile(join(output, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  console.log(JSON.stringify({ output, realModelCalls: 0, status: 'planned-not-executed', budget: plan.budget }));
}
