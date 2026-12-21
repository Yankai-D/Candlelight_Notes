// Small, allowlisted protocol: no provider output, paths or diagnostic payloads
// cross the HTTP boundary. The same classifier drives server and preparation.
import { workflowReportSchema } from './workflow-review.mjs';
const terminal = new Set(['SOURCE_CONTEXT_INVALID', 'INVALID_SOURCE_REFERENCE', 'REFERENCE_REPAIR_FAILED', 'INVALID_EDIT_FORMAT', 'OUTPUT_TRUNCATED', 'WORKFLOW_REVIEW_FAILED', 'LOCAL_SERVICE_UNAVAILABLE', 'LOCAL_RESPONSE_INVALID']);
export function noteFailureMetadata(error) {
  const parsed = workflowReportSchema.safeParse(error?.workflow);
  const code = terminal.has(error?.code) ? error.code : parsed.success && parsed.data.outcome === 'blocked' ? 'WORKFLOW_REVIEW_FAILED' : undefined;
  return { ...(code ? { code, recovery: { stopRun: true } } : {}), ...(parsed.success ? { workflow: parsed.data } : {}) };
}

export function preparationInterruption(error, consecutive, chapterId) {
  const metadata = noteFailureMetadata(error);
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
    id, typeof message === 'string' && message.startsWith('当前步骤需要补充信息或处理外部问题')
      ? '上次整理在这里中断。选择「继续未完成部分」即可恢复。' : message,
  ]);
  return { current: entries.filter(([id]) => currentIds.has(id)), previous: entries.filter(([id]) => !currentIds.has(id)) };
}
