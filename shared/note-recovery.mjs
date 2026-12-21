// Small, allowlisted protocol: no provider output, paths or diagnostic payloads
// cross the HTTP boundary. The same classifier drives server and preparation.
import { workflowReportSchema } from './workflow-review.mjs';
const services = new Set(['MODEL_HTTP', 'MODEL_NETWORK', 'MODEL_TIMEOUT', 'MODEL_DNS', 'EXECUTION_LIMIT', 'LOCAL_SERVICE_UNAVAILABLE', 'LOCAL_RESPONSE_INVALID']);
const terminal = new Set([...services, 'SOURCE_CONTEXT_INVALID', 'INVALID_SOURCE_REFERENCE', 'REFERENCE_REPAIR_FAILED', 'INVALID_EDIT_FORMAT', 'OUTPUT_TRUNCATED', 'WORKFLOW_REVIEW_FAILED']);
const chapterReasons = new Set(['missing-evidence', 'stale-response', 'no-progress', 'review-size', 'unusable-output']);
const outputFailures = new Set(['INVALID_SOURCE_REFERENCE', 'REFERENCE_REPAIR_FAILED', 'INVALID_EDIT_FORMAT', 'OUTPUT_TRUNCATED']);
export function noteFailureMetadata(error) {
  const parsed = workflowReportSchema.safeParse(error?.workflow);
  const blocked = parsed.success && parsed.data.outcome === 'blocked';
  const code = error?.executionReason === 'budget' ? 'EXECUTION_LIMIT' : terminal.has(error?.code) ? error.code : blocked ? 'WORKFLOW_REVIEW_FAILED' : undefined;
  // A verdict stops publication of this chapter. It has no authority over
  // unrelated chapters. Only a bound receipt can carry this over HTTP.
  const reason = outputFailures.has(code) ? 'unusable-output' : error?.executionReason ?? error?.recovery?.reason;
  if (blocked && (code === 'WORKFLOW_REVIEW_FAILED' || outputFailures.has(code)) && chapterReasons.has(reason))
    return { code, recovery: { stopRun: false, reason }, workflow: parsed.data };
  return { ...(code ? { code, recovery: { stopRun: true } } : {}), ...(parsed.success ? { workflow: parsed.data } : {}) };
}

export function deferredChapterMessage(error, chapterId) {
  const { recovery, workflow } = noteFailureMetadata(error);
  if (recovery?.stopRun !== false || workflow?.chapterId !== chapterId) return;
  return recovery.reason === 'missing-evidence'
    ? '按原文重新整理后仍无法核实，本章未写入，原有内容已保留。'
    : '自动修订未能通过复核，本章未写入，原有内容已保留。';
}

export function preparationInterruption(error, consecutive, chapterId) {
  const metadata = noteFailureMetadata(error);
  if (metadata.recovery?.stopRun === false && metadata.workflow?.chapterId === chapterId) return;
  if (services.has(metadata.code)) return { code: metadata.code, chapterId, message: error.message };
  if (metadata.code === 'WORKFLOW_REVIEW_FAILED') return { code: metadata.code, chapterId,
    message:'这部分内容还没核实，已完成章节和原笔记均已保留。' };
  if (metadata.recovery?.stopRun) return { code: metadata.code, chapterId,
    message: metadata.code === 'SOURCE_CONTEXT_INVALID' || metadata.code.startsWith('LOCAL_') ? error.message : '本节未通过生成校验，有限自动修复未能解决，已停止后续章节以避免重复调用。' };
  if (consecutive >= 2) return { code: 'REPEATED_CHAPTER_FAILURE', chapterId,
    message: '连续两节生成失败，已暂停后续调用；已完成内容保留，请检查模型连接与来源后继续。' };
}

// Old saves lack explicit attempt membership. Use their verified receipts and
// stopping point; never present all inherited errors as new failures.
export function preparationErrors(preparation) {
  const currentIds = new Set(preparation?.currentErrorIds ?? [
    ...(preparation?.workflow?.history || []).filter(report => report.attempt === preparation.workflow.attempt && report.outcome === 'blocked').map(report => report.chapterId),
    preparation?.interruption?.chapterId, '__plan', '__template',
  ]);
  // Older versions saved internal controller messages in the note itself.
  // Keep the original record, but don't request an input the UI cannot take.
  const entries = Object.entries(preparation?.errors || {}).map(([id,message]) => [
    id, typeof message === 'string' && /^(?:当前步骤需要补充信息或处理外部问题|本段依据不足，无法根据原文)/u.test(message)
      ? '上次整理未能核实这一章。选择「继续未完成部分」即可恢复。' : message,
  ]);
  return { current: entries.filter(([id]) => currentIds.has(id)), previous: entries.filter(([id]) => !currentIds.has(id)) };
}

// An exhausted queue with explicitly withheld chapters is distinct from
// an interrupted queue, including after a reload of a saved notebook.
export function deferredSummary(preparation, total) {
  const ids = preparation?.currentErrorIds;
  if (preparation?.status !== 'partial' || preparation.interruption || !ids?.length ||
      preparation.completedIds.length + ids.length !== total || !preparation.workflow) return;
  const { history, attempt } = preparation.workflow;
  const held = new Set(history.filter(r => r.attempt === attempt && r.outcome === 'blocked').map(r => r.chapterId));
  if (ids.every(id => held.has(id))) return `已处理全部 ${total} 章，其中 ${ids.length} 章未通过核实，已保留原有内容。`;
}
