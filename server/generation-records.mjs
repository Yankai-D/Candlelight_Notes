import { mkdir, readdir, open, lstat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { z } from 'zod';
import { readJSON } from './workspace-state.mjs';
import { atomicWrite } from './atomic-file.mjs';
import { requestSchema, buildMessages } from './harness.mjs';
import { optionalRecord } from './recovery.mjs';
import { executionBinding } from './execution.mjs';
import { bundlePlanInputSchema } from '../shared/bundle-context.mjs';
import { generationSummary } from '../shared/generation-usage.mjs';
import { templateOperationSchema } from './template-harness.mjs';
import { nameRequestSchema } from '../shared/note-naming.mjs';
import { overviewRequestSchema } from '../shared/paper-overview.mjs';
const compress = promisify(gzip), decompress = promisify(gunzip);
const traceSchema = z.object({ documentId: z.string(), notebookId: z.string().max(100).optional(), runId: z.string().uuid() }).strict();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const documentId = value => { if (!/^[a-zA-Z0-9_-]{1,100}$/.test(value || '')) throw new Error('无效的资料编号。'); return value; };
const recordId = value => { if (!/^[a-f0-9-]{36}$/.test(value || '')) throw new Error('无效的生成记录编号。'); return value; };
const activeRecords = new Set();
// A record UUID has one immutable request digest. Negative lookups can skip
// earlier unrelated chapters. Always recheck a matching file before reuse.
const knownDigests = new Map();
async function directory(system, id, create = false) {
  const path = join(system, 'generation-records', documentId(id));
  if (create) await mkdir(path, { recursive: true });
  const info = await lstat(path); if (!info.isDirectory() || info.isSymbolicLink() || await realpath(path) !== resolve(path)) throw new Error('生成记录路径被重定向。'); return path;
}
// Keep the index and payload in one atomic file. Listing and resume lookup
// normally read only the first line, independent of the full prompt size.
async function readIndex(file) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(8192);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const prefix = buffer.toString('utf8', 0, bytesRead);
    if (prefix.startsWith('{"index":') && prefix.includes(',\n')) return JSON.parse(prefix.slice(0, prefix.indexOf(',\n')) + '}').index;
  } finally { await handle.close(); }
  const raw = await readJSON(file);
  return raw.index || { resumeDigest: raw.resumeDigest, summary: generationSummary(raw) };
}
async function readRecord(file) {
  const raw = await readJSON(file);
  if (!raw.index) return raw;
  if (raw.record) return raw.record;
  return JSON.parse((await decompress(Buffer.from(raw.gzip, 'base64'))).toString('utf8'));
}
export async function readGenerationRecords(system, id, selected) {
  const path = await directory(system, id).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!path) return selected ? null : [];
  if (selected) {
    const file = join(path, recordId(selected) + '.json'); if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error('记录路径异常。');
    return readRecord(file);
  }
  const records = [];
  for (const name of await readdir(path)) if (/^[a-f0-9-]{36}\.json$/.test(name)) {
    const file = join(path, name);
    if (!(await lstat(file)).isFile() || await realpath(file) !== file) continue;
    records.push((await readIndex(file)).summary);
  }
  return records.sort((a,b) => b.startedAt - a.startedAt);
}
export async function generationRecordFiles(system, id) {
  const path = await directory(system, id).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!path) return [];
  const files = [];
  for (const name of await readdir(path)) {
    const file = join(path, name), info = await lstat(file);
    if (!/^[a-f0-9-]{36}\.json$/.test(name) || !info.isFile() || info.isSymbolicLink() || await realpath(file) !== file || activeRecords.has(file)) throw new Error('生成记录仍在写入或目录异常，未永久删除。');
    files.push(file);
  }
  return files;
}
export async function createGenerationRecord(system, input, model, fetcher = fetch, trace) {
  const auxiliary = ['select-template', 'note-name', 'paper-overview'].includes(input.action);
  let request;
  if (auxiliary) {
    const { action, ...sample } = input;
    const parsed = action === 'select-template' ? templateOperationSchema.parse(input) :
      action === 'paper-overview' ? overviewRequestSchema.parse(sample) : nameRequestSchema.parse(sample);
    request = { ...parsed, action, ...traceSchema.parse(trace) };
  } else request = input.action === 'bundle-plan' ? bundlePlanInputSchema.parse(input) : requestSchema.parse(input);
  const path = await directory(system, request.documentId, true);
  // Resume only the same task/input. A new regeneration workflow, changed goal,
  // source, revision or model starts fresh. Credentials never enter this key.
  const resumeDigest = auxiliary ? undefined : hash({ messages: executionBinding(buildMessages(request)), revision: request.revision,
    documentId: request.documentId, notebookId: request.notebookId, workflowId: request.workflow?.id, planningId: request.planningId, reviewPolicy: request.workflow?.reviewPolicy, model });
  let execution, resumedFrom, priorRun;
  if (resumeDigest) await optionalRecord(async () => {
    const entries = (await readdir(path)).filter(name => /^[a-f0-9-]{36}\.json$/.test(name));
    const recent = [];
    for (const name of entries) {
      const candidate = join(path, name);
      if (knownDigests.has(candidate) && knownDigests.get(candidate) !== resumeDigest) continue;
      const info = await lstat(candidate);
      if (!info.isFile() || info.isSymbolicLink() || activeRecords.has(candidate) || await realpath(candidate) !== candidate) continue;
      recent.push({ file: candidate, time: info.mtimeMs });
    }
    for (const entry of recent.sort((a,b) => b.time-a.time)) {
      const index = await optionalRecord(() => readIndex(entry.file), 'generation-index-read');
      if (index) knownDigests.set(entry.file, index.resumeDigest);
      if (index?.resumeDigest !== resumeDigest) continue;
      const previous = await readRecord(entry.file);
      if (previous.resumeDigest === resumeDigest) {
        // Server acceptance can precede a failed client receipt check or write.
        // Replay only a later attempt of the same uncommitted chapter. The
        // execution binding and each original validator still have to match.
        const repeat = request.action === 'generate' && request.workflow
          && previous.request?.workflow?.id === request.workflow.id
          && previous.request.chapterId === request.chapterId
          && previous.request.workflow.attempt < request.workflow.attempt;
        if (previous.execution && (!['accepted', 'success'].includes(previous.status) || repeat)) {
          execution = previous.execution; resumedFrom = previous.id; priorRun = previous.runId || previous.id;
        }
        break;
      }
    }
  }, 'execution-checkpoint-read');
  const id = randomUUID();
  const runId = request.workflow?.id || request.planningId || request.runId || priorRun || id;
  const record = { format: 'candlelight-generation-v1', id, runId, documentId: request.documentId, model, startedAt: Date.now(), status: 'running', request, requestDigest: hash(request), resumeDigest,
    ...(execution ? { execution, resumedFrom } : {}), calls: [], events: [] };
  const file = join(path, record.id + '.json');
  let pending = Promise.resolve();
  function save() {
    const write = pending.then(async () => {
      const index = { resumeDigest, summary: generationSummary(record) };
      const json = JSON.stringify(record);
      const payload = record.finishedAt ? '"gzip":"' + (await compress(json, { level: 1 })).toString('base64') + '"' : '"record":' + json;
      await atomicWrite(file, '{"index":' + JSON.stringify(index) + ',\n' + payload + '}\n', { delays: [80,160] });
      knownDigests.set(file, resumeDigest);
    });
    pending = write.catch(() => {});
    return write;
  }
  await optionalRecord(save, 'generation-record-start');
  activeRecords.add(file);
  const responses = new WeakMap();
  let next;
  const wrapped = async (url, options) => {
    const body = JSON.parse(options.body), call = { ...next, number: record.calls.length + 1, startedAt: Date.now(), maxTokens: body.max_tokens, messagesDigest: hash(body.messages), messages: body.messages, status: 'requested' };
    next = undefined;
    record.calls.push(call); await optionalRecord(save, 'generation-record-call');
    try { const response = await fetcher(url, options); call.status = 'response'; call.httpStatus = response.status; call.elapsedMs = Date.now() - call.startedAt; responses.set(response, call); return response; }
    catch (error) { call.status = 'transport-failed'; call.elapsedMs = Date.now() - call.startedAt; throw error; }
  };
  // Observe the provider body already decoded by the harness. Never copy
  // headers, arbitrary error payloads or private reasoning into the log.
  function responseReceived(response, data) {
    const call = responses.get(response);
    if (!call) return;
    call.elapsedMs = Date.now() - call.startedAt;
    const choice = data?.choices?.[0];
    if (typeof choice?.message?.content === 'string') call.content = choice.message.content;
    if (typeof choice?.finish_reason === 'string') call.finishReason = choice.finish_reason;
    if (!data) call.responseError = 'MODEL_RESPONSE';
    else if ((!call.finishReason || call.finishReason === 'stop') && !choice?.message?.refusal && !call.content?.trim()) call.responseError = 'MODEL_EMPTY';
    const usage = data?.usage;
    if (usage) call.usage = Object.fromEntries(['prompt_tokens','completion_tokens','prompt_cache_hit_tokens','prompt_cache_miss_tokens']
      .filter(key => Number.isFinite(usage[key])).map(key => [key, usage[key]]));
    // An empty reply may carry billable usage. It short-circuits before the
    // normal completion event, so retain its counters exactly once.
    if (call.responseError === 'MODEL_EMPTY' && call.usage) record.events.push({
      at: Date.now(), stage: call.stage, phase: 'empty-response', elapsedMs: call.elapsedMs,
      promptTokens: call.usage.prompt_tokens, completionTokens: call.usage.completion_tokens,
      cacheHitTokens: call.usage.prompt_cache_hit_tokens, cacheMissTokens: call.usage.prompt_cache_miss_tokens,
    });
  }
  async function finish(status, result, error) {
    record.status = status; record.finishedAt = Date.now();
    if (result) { record.result = result; record.resultDigest = hash(result); record.resultSummary = String(result.summary || '').slice(0,4000); }
    if (error) record.errorCode = error.name === 'AbortError' ? 'CANCELLED' : String(error.code || 'GENERATION_FAILED').slice(0,100);
    await optionalRecord(save, 'generation-record-finish');
    activeRecords.delete(file);
  }
  return { id: record.id, fetch: wrapped, event: value => record.events.push({ at: Date.now(), ...value }), finish,
    request: ({ stage, attempt }) => { next = { stage, attempt }; }, response: responseReceived,
    checkpoint: execution, saveCheckpoint: async state => { record.execution = state; await save(); } };
}
