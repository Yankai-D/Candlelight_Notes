import { idealNodeResources } from '../../shared/ideal-tree.mjs';
import { sourceContext } from './research.mjs';
import { digest, runCapabilityUnit, validateCapabilityInput } from './capability.mjs';
import { runConsistencyRepair } from './capability-repair-loop.mjs';

export const NODE_STUDY_VERSION = 'node-study-v2';
export function nodeStudyInput(job, branchId, nodeId, question = '') {
  const node = job.branches[branchId]?.nodes.find(n => n.id === nodeId);
  if (!node || !['knowledge', 'reading'].includes(node.kind)) throw new Error('请从知识或阅读节点打开短讲解。');
  const resources = idealNodeResources(job, branchId, nodeId);
  const guide = job.knowledgeGuide, branch = guide?.branches.find(b => b.branchId === branchId);
  const parent = job.branches[branchId].nodes.find(n => n.id === node.parentId);
  // Keep complete context units within the existing problem input budget.
  // Never cut a formula or silently treat a partial paragraph as the full text.
  const context = [];
  let remaining = Math.max(0, 13500 - node.body.length - node.outcome.length - question.length);
  for (const part of guide ? [
    `当前层接住的问题：${node.question || node.title}`,
    parent && `上层已经解释：${parent.body}`,
    branch && `所属主干：${branch.question}\n${branch.body}`,
    `全局导读：${guide.overview.body}`,
    ...guide.relations.filter(r => r.from === branchId || r.to === branchId).map(r => `与其他主干的联系：${r.explanation}`),
  ].filter(Boolean) : []) if (part.length <= remaining) { context.push(part); remaining -= part.length; }
  const sources = resources.map(r => job.sources.find(s => s.id === r.sourceId))
    .filter(s => s?.text?.trim() && ['body', 'abstract', 'local'].includes(s.level)).slice(0, 4)
    .map(s => ({ id: s.id, title: s.title, url: s.url || `candlelight://material/${encodeURIComponent(s.documentId)}`,
      level: s.level === 'abstract' ? 'abstract' : 'body-excerpt',
      extent: `${s.extent || '已读取摘录'}；本段只收到与节点相关的有限摘录，不代表全文核对。`,
      text: sourceContext(s, `${node.title} ${node.outcome} ${question}`, 6000) }));
  return validateCapabilityInput({ goal: job.input.goal, profile: job.input.profile, scenarioOrigin: 'learning-question',
    problem: `当前学习问题：${question || `理解「${node.title}」的关键机制，以及它怎样帮助达成原始目标。`}
节点期望：${node.outcome}
${guide ? '当前层已有讲解' : '节点规划'}（这是模型生成的上下文，不是来源证据，也不代表读者已掌握）：${node.body}
${context.join('\n\n')}
交付一段可直接学习的短讲解：用一个具体问题贯通机制、判断和适用边界。${guide ? '承接当前问题，增加机制、条件、数学或实现依据，不重复已有导读，不重讲全领域；发现上层解释有误时明确纠正。' : ''}解释足够即可，不凑段落和字数，不把阅读清单或练习安排当作回答。`, sources });
}

export function publicStudy(state) {
  const { status, stage, error, unit, sources, question, updatedAt, model, metrics } = state;
  return { status, stage, error, unit, sources, question, updatedAt, model, metrics };
}

// Durable draft -> diagnosed edits -> independent recheck -> publish. The old
// published unit remains visible until the replacement clears the same checks.
export async function runNodeStudy({ state, complete, signal, save }) {
  const persist = async () => { state.updatedAt = Date.now(); await save(); };
  try {
    state.status = 'running'; state.error = ''; await persist();
    if (!state.draft || state.draft.status !== 'model-reviewed') {
      state.stage = '围绕问题整理讲解'; await persist();
      state.draft = await runCapabilityUnit({ input: state.input, complete, signal, checkpoint: state.draft,
        saveCheckpoint: async checkpoint => { state.draft = checkpoint; await persist(); } });
    }
    if (state.draft.status !== 'model-reviewed') {
      state.status = 'needs-evidence'; state.stage = '已有讲解草稿，部分判断还缺少依据';
      state.error = state.draft.review?.summary || '补充相关资料后可以继续整理。'; await persist(); return;
    }
    state.candidate ||= { frame: state.draft.frame, unit: state.draft.unit };
    state.seen ||= [digest(state.candidate)];
    for (;;) {
      signal?.throwIfAborted();
      if (!state.fit) state.fitOriginal = structuredClone(state.candidate);
      state.stage = '核对是否真正回答了问题'; await persist();
      state.fit = await runConsistencyRepair({ input: state.input, candidate: state.fitOriginal, complete, signal,
        reviewPolicy: 'task-fit', checkpoint: state.fit,
        saveCheckpoint: async checkpoint => { state.fit = checkpoint; await persist(); } });
      if (state.fit.status === 'needs-evidence') {
        state.status = 'needs-evidence'; state.error = '当前问题还缺少必要依据，已保留草稿和原讲解。'; await persist(); return;
      }
      const changed = digest(state.fit.candidate) !== digest(state.candidate);
      state.candidate = structuredClone(state.fit.candidate);
      // Newly constructed examples carry an extra risk: a plausible narrative
      // can contain impossible state transitions even when its theme is right.
      // Reuse a completed check; do not audit every unchanged source paragraph.
      state.consistencyRequired ||= changed || state.consistencyReviewedDigest !== digest(state.candidate) && state.candidate.unit.blocks.some(b => b.basis === 'illustration');
      if (!state.consistencyRequired) break;
      if (!state.consistency) state.consistencyOriginal = structuredClone(state.candidate);
      state.stage = '核对修订后的依据与推论'; await persist();
      state.consistency = await runConsistencyRepair({ input: state.input, candidate: state.consistencyOriginal, complete, signal,
        checkpoint: state.consistency, saveCheckpoint: async checkpoint => { state.consistency = checkpoint; await persist(); } });
      if (state.consistency.status === 'needs-evidence') {
        state.status = 'needs-evidence'; state.error = '修订中的部分推论仍缺少依据，已保留原讲解。'; await persist(); return;
      }
      const next = state.consistency.candidate;
      state.consistencyReviewedDigest = digest(next);
      if (digest(next) === digest(state.candidate)) break;
      if (state.seen.includes(digest(next))) throw Object.assign(new Error('两项核查回到了同一版本，已保留原讲解和具体分歧。'), { code: 'CAPABILITY_NO_PROGRESS' });
      state.seen.push(digest(next)); state.candidate = structuredClone(next); state.consistencyRequired = false; delete state.fit; delete state.consistency; await persist();
    }
    signal?.throwIfAborted();
    state.unit = structuredClone(state.candidate.unit);
    state.sources = state.input.sources.map(({ text, ...source }) => source);
    state.status = 'ready'; state.stage = '讲解已保存'; state.error = ''; await persist();
  } catch (error) {
    state.status = signal?.aborted ? 'paused' : 'failed';
    state.stage = signal?.aborted ? '已暂停，进度已保存' : '整理暂时中断';
    state.error = signal?.aborted ? '' : error.message;
    await persist();
    if (!signal?.aborted) throw error;
  }
}
