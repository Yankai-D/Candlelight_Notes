// Only provider-reported usage is summed. Missing cache fields are unknown,
// never inferred to be cache misses or converted into a currency estimate.
export function generationUsage(events = []) {
  const stages = new Map();
  for (const event of events) {
    if (!Number.isFinite(event.promptTokens) && !Number.isFinite(event.completionTokens)) continue;
    const stage = event.stage || 'unclassified-legacy';
    if (!stages.has(stage)) stages.set(stage, { stage, completions: 0, inputTokens: 0, outputTokens: 0,
      cacheHitTokens: 0, cacheMissTokens: 0, cacheReportedCalls: 0, elapsedMs: 0, timedCalls: 0 });
    const value = stages.get(stage); value.completions++;
    value.inputTokens += event.promptTokens || 0; value.outputTokens += event.completionTokens || 0;
    if (Number.isFinite(event.cacheHitTokens) && Number.isFinite(event.cacheMissTokens)) {
      value.cacheReportedCalls++; value.cacheHitTokens += event.cacheHitTokens; value.cacheMissTokens += event.cacheMissTokens;
    }
    if (Number.isFinite(event.elapsedMs)) { value.elapsedMs += event.elapsedMs; value.timedCalls++; }
  }
  return [...stages.values()];
}

function emptyBreakdown() {
  return { content: 0, local: 0, patch: 0, retry: 0, other: 0 };
}

// Repair events describe actions, not billable requests. A local edit
// has no model call and a single diagnosis can lead to several actions.
function repairBreakdown(events) {
  const counts = emptyBreakdown();
  for (const event of events) {
    if (!event.repair) continue;
    if (event.phase === 'workflow-repair') counts.content++;
    else if (event.strategy === 'syntax-patch') counts.local++;
    else if (event.strategy === 'patch') counts.patch++;
    else if (['repair', 'reframe', 'refresh-binding'].includes(event.strategy)) counts.retry++;
    else counts.other++;
  }
  return counts;
}

// The workflow survives pauses, unlike a progress subscription or a single POST.
// Never infer that two legacy operations belong together from their timestamps.
export function generationSummary(record) {
  const { request, calls, events } = record;
  const workflow = request.workflow;
  const runId = record.runId || workflow?.id || request.planningId || record.id;
  const stageUsage = generationUsage(events);
  // Older files have stage labels only on reported usage. Keep unreported
  // attempts separate when their stage cannot be established.
  const actual = new Map();
  for (const call of calls) if (call.stage) actual.set(call.stage, (actual.get(call.stage) || 0) + 1);
  for (const row of stageUsage) {
    row.requests = actual.get(row.stage) ?? row.completions;
    actual.delete(row.stage);
  }
  for (const [stage, requests] of actual) stageUsage.push({ stage, requests, completions: 0, inputTokens: 0, outputTokens: 0,
    cacheHitTokens: 0, cacheMissTokens: 0, cacheReportedCalls: 0, elapsedMs: 0, timedCalls: 0 });
  const sum = key => stageUsage.reduce((n, row) => n + row[key], 0);
  const chapter = request.chapterId && request.document?.chapters?.find(c => c.id === request.chapterId);
  return {
    id: record.id, documentId: record.documentId, runId, action: request.action, notebookId: request.notebookId,
    chapterId: request.chapterId, chapterTitle: request.action === 'bundle-plan' ? '整理规划' : chapter?.title,
    startedAt: record.startedAt, finishedAt: record.finishedAt, status: record.status, model: record.model,
    latestAt: record.finishedAt || Math.max(
      calls.reduce((time,c)=>Math.max(time,(c.startedAt || 0)+(c.elapsedMs || 0)),record.startedAt),
      events.reduce((time,e)=>Math.max(time,e.at || 0),record.startedAt)),
    revision: request.revision, attempt: workflow?.attempt, completedChapters: workflow?.completedChapters,
    totalChapters: workflow?.totalChapters, resumedFrom: record.resumedFrom,
    calls: calls.length, repairs: events.filter(event => event.repair).length, repairBreakdown: repairBreakdown(events),
    failedCalls: calls.filter(c => c.status === 'transport-failed' || c.httpStatus >= 400 || c.responseError).length,
    inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'), reportedCalls: sum('completions'),
    usageReported: stageUsage.length > 0, stageUsage, errorCode: record.errorCode,
    legacy: !record.runId, compacted: !!record.compacted || calls.some(c => c.messagesOmitted),
  };
}

export function analyzeGenerationRun(rows) {
  const timeline = [...rows].sort((a,b) => a.startedAt - b.startedAt);
  const ids = new Set(timeline.map(row => row.id));
  const stages = new Map(), chapters = new Map();
  const breakdown = emptyBreakdown();
  const totals = { calls: 0, failedCalls: 0, repairs: 0, reportedCalls: 0, inputTokens: 0, outputTokens: 0 };
  const gaps = new Set();
  for (const row of timeline) {
    if (row.resumedFrom && !ids.has(row.resumedFrom)) gaps.add('missing-checkpoint');
    if (row.compacted) gaps.add('compacted');
    if (row.legacy) gaps.add('legacy');
    if (!row.finishedAt) gaps.add('unfinished');
    for (const key of Object.keys(totals)) totals[key] += row[key] || 0;
    if (row.repairBreakdown) {
      for (const key of Object.keys(breakdown)) breakdown[key] += row.repairBreakdown[key] || 0;
    } else breakdown.other += row.repairs || 0;
    for (const stage of row.stageUsage) {
      if (!stages.has(stage.stage)) stages.set(stage.stage, { stage: stage.stage });
      const sum = stages.get(stage.stage);
      for (const [key, value] of Object.entries(stage)) if (Number.isFinite(value)) sum[key] = (sum[key] || 0) + value;
    }
    if (row.action === 'generate' && row.chapterId) {
      if (row.completedChapters > chapters.size) gaps.add('missing-chapters');
      if (!chapters.has(row.chapterId)) chapters.set(row.chapterId, {
        chapterId: row.chapterId, title: row.chapterTitle, attempts: 0, calls: 0, reportedCalls: 0, inputTokens: 0, outputTokens: 0,
      });
      const chapter = chapters.get(row.chapterId);
      chapter.attempts++; chapter.status = row.status;
      for (const key of ['calls', 'reportedCalls', 'inputTokens', 'outputTokens']) chapter[key] += row[key] || 0;
    }
  }
  const stageUsage = [...stages.values()].sort((a,b) => b.inputTokens - a.inputTokens);
  for (const stage of stageUsage) stage.inputShare = totals.inputTokens && stage.completions ? stage.inputTokens / totals.inputTokens : null;
  return { ...totals, repairBreakdown: breakdown, unreportedCalls: Math.max(0, totals.calls - totals.reportedCalls),
    startedAt: timeline[0]?.startedAt, latestAt: timeline.reduce((last, row) => Math.max(last, row.latestAt || row.finishedAt || row.startedAt), 0),
    stageUsage, chapters: [...chapters.values()], warnings: [...gaps], timeline };
}

export function groupGenerationRuns(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.runId || item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups].map(([runId, rows]) => ({ runId, ...analyzeGenerationRun(rows) }))
    .sort((a,b) => b.latestAt - a.latestAt);
}

// Build the download in parts. Keep one decoded record in memory at a time,
// and compute totals from the exact snapshots included in the file.
export async function generationRunExport(run, read, progress = _completed => {}) {
  const summaries = [], parts = [];
  const documentId = run.timeline[0].documentId;
  for (const item of run.timeline) {
    const record = await read(item.id);
    if (!record || record.documentId !== documentId || record.id !== item.id) throw new Error('调用记录已变更，请刷新后重新导出。');
    const summary = generationSummary(record);
    if (summary.runId !== run.runId) throw new Error('任务编号不一致，导出已取消。');
    if (parts.length) parts.push(',');
    parts.push(new Blob([JSON.stringify(record)]));
    summaries.push(summary);
    progress(summaries.length);
  }
  const header = { format: 'candlelight-generation-run-v1', exportedAt: Date.now(), documentId, runId: run.runId,
    analysis: analyzeGenerationRun(summaries) };
  return new Blob([JSON.stringify(header).slice(0, -1), ',"records":[', ...parts, ']}'], { type: 'application/json' });
}
