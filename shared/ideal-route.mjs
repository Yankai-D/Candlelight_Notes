import { z } from 'zod';
import { idealNodeResources, parseIdeal, unique } from './ideal-tree.mjs';

export const IDEAL_PLANNING_VERSION = 'route-2026-12-03.1';
const ref = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,49}$/);
const explanation = z.string().trim().min(8).max(1600);
export const idealRouteSchema = z.object({
  strategy: explanation,
  steps: z.array(z.object({
    branchId: ref, nodeId: ref,
    title: z.string().trim().min(1).max(160).optional(),
    also: z.array(z.object({branchId:ref,nodeId:ref}).strict()).max(30).optional(),
    reason: explanation, focus: explanation, readyWhen: explanation,
    materials: z.array(z.object({ sourceId: z.string().min(1).max(120), focus: explanation }).strict()).max(3),
  }).strict()).min(1).max(80),
  deferred: z.array(z.object({ topic: z.string().trim().min(1).max(160), reason: explanation }).strict()).max(12),
}).strict();
export const routeKey = step => `${step.branchId}/${step.nodeId}`;
export const routeMembers = step => [{branchId:step.branchId,nodeId:step.nodeId},...(step.also||[])];
const routeAuditSchema=z.object({summary:explanation,decisions:z.array(z.object({
  index:z.number().int().nonnegative(),status:z.enum(['confirmed','dismissed','uncertain']),reason:explanation,
  steps:z.array(z.number().int().nonnegative()).min(1).max(80),
}).strict()).max(30)}).strict();
export function validateRouteAudit(route,issues,raw){
  const value=parseIdeal(routeAuditSchema,raw);unique(value.decisions.map(d=>d.index),'审查意见复核');
  if(value.decisions.length!==issues.length||value.decisions.some(d=>d.index>=issues.length||d.steps.some(i=>i>=route.steps.length)))throw new Error('复核必须对应每条意见和实际主线阶段');
  return value;
}

// The sequence is an operational plan: navigation, references and prerequisites
// must work. These checks deliberately do not pretend to judge teaching quality.
export function validateIdealRoute(job, raw) {
  const value = parseIdeal(idealRouteSchema, raw);
  unique(value.steps.flatMap(routeMembers).map(routeKey), '主线节点');
  const seen = new Set(), covered = new Set(), issues=[];
  for (const step of value.steps) {
    const members=routeMembers(step),inStep=new Set(members.map(routeKey)),allowed=new Set();
    let reading=false;
    for(const member of members){
    const branch = job.skeleton.branches.find(b => b.id === member.branchId);
    const node = branch && job.branches[branch.id]?.nodes.find(n => n.id === member.nodeId);
    if (!node) {issues.push(`主线引用了未知节点 ${routeKey(member)}`);continue;}
    reading ||= node.kind==='reading';
    for (const id of node.dependsOn) if (!seen.has(`${branch.id}/${id}`)&&!inStep.has(`${branch.id}/${id}`)) issues.push(`主线 ${routeKey(member)} 缺少前置步骤 ${branch.id}/${id}`);
    for(const prior of node.crossPrerequisites||[])if(!seen.has(routeKey(prior))&&!inStep.has(routeKey(prior)))issues.push(`主线 ${routeKey(member)} 缺少跨分支前置步骤 ${routeKey(prior)}`);
    for (const id of branch.dependsOn) {
      if (!value.steps.flatMap(routeMembers).some(s => s.branchId === id && (seen.has(routeKey(s))||inStep.has(routeKey(s))))) issues.push(`主线 ${routeKey(member)} 缺少前置分支 ${id}`);
      if (value.steps.flatMap(routeMembers).some(s => s.branchId === id && !seen.has(routeKey(s))&&!inStep.has(routeKey(s)))) issues.push(`主线应先完成前置分支 ${id} 再进入 ${branch.id}`);
    }
    idealNodeResources(job,branch.id,node.id).forEach(r=>allowed.add(r.sourceId));
    node.requirementIds.forEach(id=>covered.add(id));
    }
    unique(step.materials.map(m => m.sourceId), '主线资料');
    for (const material of step.materials) if (!allowed.has(material.sourceId)) issues.push(`主线 ${routeKey(step)} 使用了未匹配到该阶段的资料 ${material.sourceId}`);
    if (reading && allowed.size && !step.materials.length) issues.push(`阅读步骤 ${routeKey(step)} 需要从已匹配资料中选择主读范围`);
    members.forEach(m=>seen.add(routeKey(m)));
  }
  const missing = job.contract.requirements.filter(r => !covered.has(r.id));
  if (missing.length) issues.push(`主线遗漏目标：${missing.map(r => r.id).join(', ')}`);
  if(issues.length)throw new Error([...new Set(issues)].slice(0,24).join('；'));
  return value;
}

// Use the same evidence map for synthesis and independent review. Never turn
// a title/abstract into a fabricated page or chapter recommendation.
export function idealRouteContext(job) {
  return {
    goal: job.input.goal, profile: job.input.profile, contract: job.contract, skeleton: job.skeleton,
    branches: Object.values(job.branches).map(branch => ({ ...branch, nodes: branch.nodes.map(node => ({
      id: node.id, parentId: node.parentId, kind: node.kind, priority: node.priority,
      title: node.title, body: node.body, outcome: node.outcome, requirementIds: node.requirementIds,
      dependsOn: node.dependsOn, deliverable: node.deliverable, feedback: node.feedback,
      ...(node.crossPrerequisites?.length ? {crossPrerequisites:node.crossPrerequisites} : {}),
      materials: idealNodeResources(job, branch.branchId, node.id).map(resource => {
        const source = job.sources.find(s => s.id === resource.sourceId);
        return { sourceId: source.id, title: source.title, level: source.level, extent: source.extent,
          explanation: resource.explanation, quote: resource.quote };
      }),
    })) })),
  };
}

// Audit the plan the learner will actually follow. Catalogue exercises are
// optional details after synthesis; resubmitting all of their deliverables as
// mandatory requirements makes reviewers undo the planner's deliberate choices.
export function idealRouteReviewContext(job) {
  const selected=new Set(job.route.steps.flatMap(routeMembers).map(routeKey));
  const context=idealRouteContext(job);
  return {...context,route:job.route,scope:'Review the selected route. Node outcomes are context; route.focus and readyWhen define the chosen learning scope.',
    branches:context.branches.map(branch=>({...branch,nodes:branch.nodes.filter(n=>selected.has(`${branch.branchId}/${n.id}`)).map(({body,deliverable,feedback,...node})=>node)}))};
}
