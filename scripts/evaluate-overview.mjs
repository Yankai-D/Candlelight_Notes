import { overviewCase, source } from '../evals/notes/overview-case.mjs';
import { applyOverview, overviewSample, overviewText } from '../shared/paper-overview.mjs';
import { paperOverview } from '../server/paper-overview.mjs';
import { runModel } from '../server/harness.mjs';
import { meteredFetcher } from '../server/model-budget.mjs';

// Fixed public fixture only. Never load a workspace, learner or personal notes.
const document = overviewCase();
const sample = overviewSample(document);
if (!sample) throw Error('Missing overview fixture');
const config = {};
const budget = {maxCalls:2, maxCompletionTokens:2100, totalCompletionTokens:4200, maxPromptCharacters:25000, temperature:0};
const trace = [];
if (process.argv.includes('--live')) {
  process.loadEnvFile('.env');
  const {DEEPSEEK_API_KEY:apiKey, DEEPSEEK_MODEL:model, DEEPSEEK_BASE_URL:baseUrl} = process.env;
  if (!apiKey || !model || !/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/u.test(baseUrl)) throw Error('Expected configured DeepSeek endpoint.');
  Object.assign(config, {apiKey,model,baseUrl});
  const signal = AbortSignal.timeout(90000);
  const fetcher = meteredFetcher((url,options) => fetch(url,{...options,redirect:'error'}),budget,trace);
  const complete = messages => runModel(config, messages, signal, fetcher, {action:'paper-overview', retryDelays:[]});
  try {
    const result = await paperOverview(sample.input,complete,signal);
    const updated = applyOverview(document,sample,result);
    console.log(JSON.stringify({source, model, text:overviewText(updated.chapters[0],updated), refs:result.paragraphs.map(p=>p.refs)},null,2));
  } finally {
    console.log(JSON.stringify({calls:trace.length,usage:trace.map(item=>item.response?.usage?.total_tokens || item.status)}));
  }
} else {
  console.log(JSON.stringify({source, rows:sample.input.evidence.length, sections:new Set(sample.input.evidence.map(e=>e.order)).size, budget}));
}
