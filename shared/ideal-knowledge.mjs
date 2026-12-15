import { z } from 'zod';
import { noteBlocks } from './note-format.mjs';
import { parseIdeal, unique } from './ideal-tree.mjs';

export const IDEAL_KNOWLEDGE_VERSION = 'knowledge-2026-12-04.1';
const ref = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,49}$/);
const body = z.string().trim().min(1).max(8000);
const evidence = z.array(z.object({ sourceId: z.string().min(1).max(120), excerptId: ref }).strict()).max(8);
export const knowledgeGuideSchema = z.object({
  overview: z.object({ body, evidence }).strict(),
  branches: z.array(z.object({ branchId: ref, question: z.string().trim().min(1).max(400), body, evidence }).strict()).min(1).max(16),
  relations: z.array(z.object({ from: ref, to: ref,
    kind: z.enum(['prerequisite', 'alternative', 'complement', 'extends']), explanation: body,
  }).strict()).max(80),
  concepts: z.array(z.object({ term: z.string().trim().min(1).max(160), meaning: body, introducedIn: ref }).strict()).max(40),
}).strict();

// Knowledge relationships are not a second prerequisite graph. In particular,
// alternatives and complementary approaches need not have a learning order.
export function validateKnowledgeGuide(job, sources, raw) {
  const value = parseIdeal(knowledgeGuideSchema, raw);
  const ids = new Set(job.skeleton.branches.map(b => b.id));
  unique(value.branches.map(b => b.branchId), '导读分支');
  if (value.branches.length !== ids.size || value.branches.some(b => !ids.has(b.branchId))) throw new Error('导读必须覆盖每条现有主干，不能增删分支');
  unique(value.concepts.map(c => c.term.toLowerCase()), '共享概念');
  if (value.concepts.some(c => !ids.has(c.introducedIn))) throw new Error('共享概念引用了不存在的分支');
  const edges = [];
  for (const r of value.relations) {
    if (!ids.has(r.from) || !ids.has(r.to) || r.from === r.to) throw new Error('知识关系必须连接两条不同的现有分支');
    edges.push(`${r.kind}/${['alternative','complement'].includes(r.kind) ? [r.from,r.to].sort().join('/') : `${r.from}/${r.to}`}`);
    if (r.kind === 'prerequisite' && !job.skeleton.branches.find(b => b.id === r.to).dependsOn.includes(r.from)) throw new Error('先修关系必须与骨架的直接先修一致；互补和替代不能写成先修');
    noteBlocks(r.explanation, {}, { strict: true });
  }
  unique(edges, '知识关系');
  for (const branch of job.skeleton.branches) for (const from of branch.dependsOn) {
    if (!value.relations.some(r => r.kind === 'prerequisite' && r.from === from && r.to === branch.id)) throw new Error(`需要解释 ${from} 到 ${branch.id} 的先修作用`);
  }
  for (const section of [value.overview, ...value.branches]) {
    noteBlocks(section.body, {}, { strict: true });
    unique(section.evidence.map(e => `${e.sourceId}/${e.excerptId}`), '导读依据');
    for (const e of section.evidence) if (!sources.some(s => s.id === e.sourceId && s.excerpts.some(x => x.id === e.excerptId))) throw new Error('导读引用了未提供的来源摘录');
  }
  value.concepts.forEach(c => noteBlocks(c.meaning, {}, { strict: true }));
  return value;
}

export function knowledgeBranchContext(job, branchId) {
  if (!job.knowledgeGuide) return {};
  const guide = job.knowledgeGuide;
  return { knowledge: {
    overview: guide.overview.body,
    current: guide.branches.find(b => b.branchId === branchId),
    surrounding: guide.branches.filter(b => b.branchId !== branchId),
    relations: guide.relations.filter(r => r.from === branchId || r.to === branchId),
    concepts: guide.concepts,
  } };
}

export function validateKnowledgeBranch(branch) {
  for (const node of branch.nodes) if (['knowledge','reading'].includes(node.kind)) {
    if (!node.question?.trim()) throw new Error(`节点 ${node.id} 需要 question，说明它接住上层的哪个具体问题`);
    const parent = branch.nodes.find(n => n.id === node.parentId);
    if (parent?.body.trim() === node.body.trim()) throw new Error(`节点 ${node.id} 重复上层正文，需要增加机制、条件或判断依据`);
  }
  return branch;
}

// Review shallow explanations in full and inspect the questions opened by
// deeper nodes. This scope is explicit: it is not certification of every
// derivation or of the learner's competence. No paragraph is silently cut off.
export function knowledgeReviewContext(job) {
  return {
    knowledge: job.knowledgeGuide,
    knowledgeScope: '完整总览、全部分支导读和根知识节点正文；更深节点只核对问题承接与层次关系，不宣称逐条验证推导。',
    knowledgeBranches: Object.values(job.branches).map(b => ({ branchId: b.branchId, nodes: b.nodes.map(n => ({
      id: n.id, parentId: n.parentId, kind: n.kind, title: n.title, question: n.question,
      outcome: n.outcome, dependsOn: n.dependsOn, requirementIds: n.requirementIds,
      ...(!n.parentId && n.kind === 'knowledge' ? { body: n.body } : {}),
    })) })),
  };
}
