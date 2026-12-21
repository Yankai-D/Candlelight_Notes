import { z } from 'zod';

export const workflowDiagnoses = ['ORIGINAL_PAGE_AS_ID', 'OUTSIDE_EVIDENCE', 'EDIT_FORMAT', 'GOAL_MISMATCH', 'COVERAGE_GAP', 'UNSUPPORTED_CLAIM', 'UNCLEAR_REASONING', 'REVIEW_PROTOCOL', 'REVIEW_UNRESOLVED'];
export const workflowTriggers = ['SOURCE_REPAIR', 'FORMAT_REPAIR', 'SHORT_RESPONSE', 'MISSING_SOLUTION', 'NO_SOURCE_ANCHORS', 'SOURCE_QUOTE_MISMATCH', 'ANALYSIS_RISK', 'LECTURE_REDUNDANCY', 'LECTURE_EXPANSION', 'LECTURE_COVERAGE'];
const diagnoses = z.array(z.enum(workflowDiagnoses)).max(workflowDiagnoses.length);
export const workflowRequestSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), attempt: z.number().int().positive(), chapterId: z.string().min(1).max(100),
  totalChapters: z.number().int().min(1).max(300), completedChapters: z.number().int().min(0).max(300),
  reviewPolicy: z.enum(['always', 'on-anomaly']), repairAllowance: z.number().int().nonnegative().optional(), priorDiagnoses: diagnoses,
}).strict().transform(({ repairAllowance: _legacyAllowance, ...request }) => request);
export const workflowReportSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), attempt: z.number().int().positive(), chapterId: z.string().min(1).max(100),
  outcome: z.enum(['accepted', 'blocked', 'cancelled']), totalSegments: z.number().int().min(1).max(1000),
  localIndex: z.literal(true).optional(),
  reviewedSegments: z.number().int().min(0).max(1000), reviewCalls: z.number().int().nonnegative(),
  reusedReviewStages: z.number().int().nonnegative().default(0),
  repairsUsed: z.number().int().nonnegative(), diagnoses,
  requiredReviewSegments: z.number().int().min(0).max(1000).default(0), reviewTriggers: z.array(z.enum(workflowTriggers)).max(workflowTriggers.length).default([]),
  execution: z.object({ calls: z.number().int().nonnegative(), recoveryActions: z.number().int().nonnegative(),
    completedStages: z.number().int().nonnegative() }).strict().optional(),
}).strict();
export const workflowStateSchema = z.object({
  version: z.literal(1), id: z.string().uuid(), attempt: z.number().int().positive(), reviewPolicy: z.enum(['always', 'on-anomaly']),
  repairLimit: z.number().int().positive().optional(), repairsUsed: z.number().int().nonnegative(),
  history: z.array(workflowReportSchema).max(900),
}).strict().transform(({ repairLimit: _legacyLimit, ...state }) => state);

export function startWorkflow(previous, chapterCount, reviewPolicy = 'on-anomaly', runId) {
  const prior = previous ? workflowStateSchema.parse(previous) : undefined;
  return workflowStateSchema.parse({ version: 1, id: prior?.id || runId || crypto.randomUUID(), attempt: (prior?.attempt || 0) + 1,
    reviewPolicy: prior?.reviewPolicy || reviewPolicy, repairsUsed: 0, history: prior?.history || [] });
}
export function workflowRequest(state, chapterId, totalChapters, completedChapters) {
  return workflowRequestSchema.parse({ version: 1, id: state.id, attempt: state.attempt, chapterId, totalChapters, completedChapters,
    reviewPolicy: state.reviewPolicy,
    priorDiagnoses: [...new Set(state.history.flatMap(report => report.diagnoses))] });
}
export function workflowFailure(message = '本次任务的审查记录不完整，已停止提交并保留原笔记。') {
  return Object.assign(new Error(message), { code: 'WORKFLOW_REVIEW_FAILED' });
}
export function acceptWorkflowReport(state, request, raw, outcome) {
  const parsed = workflowReportSchema.safeParse(raw);
  if (!parsed.success) throw workflowFailure();
  const report = parsed.data;
  if (report.id !== state.id || report.attempt !== state.attempt || report.chapterId !== request.chapterId || report.outcome !== outcome
      || state.history.some(prior => prior.id === report.id && prior.attempt === report.attempt && prior.chapterId === report.chapterId)
      || report.reviewedSegments > report.totalSegments
      || report.reviewCalls + report.reusedReviewStages < report.reviewedSegments || report.requiredReviewSegments > report.totalSegments || outcome === 'accepted' && (report.reviewedSegments < report.requiredReviewSegments || report.reviewTriggers.length > 0 && !report.reviewedSegments)
      || report.localIndex && (outcome !== 'accepted' || report.totalSegments !== 1 || report.execution?.calls !== 0 ||
        report.execution.recoveryActions || report.repairsUsed || report.reviewCalls || report.reviewedSegments || report.reusedReviewStages || report.diagnoses.length)
      || outcome === 'accepted' && !report.localIndex && request.reviewPolicy === 'always' && report.reviewedSegments !== report.totalSegments) throw workflowFailure();
  return workflowStateSchema.parse({ ...state, repairsUsed: state.repairsUsed + report.repairsUsed, history: [...state.history, report].slice(-900) });
}
