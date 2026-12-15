import { z } from 'zod';
import { noteBlocks } from './note-format.mjs';
import { unique } from './ideal-tree.mjs';
import { atlasNoteKey, atlasNoteContent } from './atlas-notes.mjs';

export const ATLAS_VERSION = 'knowledge-atlas-2026-12-06.1';
export const ATLAS_WRITING_POLICY = 'explanation-2026-12-15.1';
// Preserve parser positions and schema paths for the recovery workbench. A
// generic "invalid JSON" error hides the very location the controller needs.
export function parseAtlas(schema, raw) {
  let value=raw;
  if(typeof raw==='string'){
    const wire=raw.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i,'$1');
    try{value=JSON.parse(wire)}catch(error){
      // Show the whole nesting structure without spending a diagnosis call on
      // each prose window. This is an observation, never a guessed correction.
      const containers=[];let quoted=false,escaped=false,mismatch;
      for(let offset=0;offset<wire.length;offset++){
        const c=wire[offset];
        if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
        if(c==='"')quoted=true;
        else if(c==='{'||c==='[')containers.push({offset,expects:c==='{'?'}':']'});
        else if(c==='}'||c===']'){if(containers.at(-1)?.expects!==c){mismatch={offset,found:c,expects:containers.at(-1)?.expects};break;}containers.pop();}
      }
      const outline=wire.replace(/"(?:\\.|[^"\\])*"/g,(token,offset)=>/^\s*:/.test(wire.slice(offset+token.length))||token.length<70?token:'"<prose>"');
      error.details=JSON.stringify({unclosedContainers:containers,unterminatedString:quoted,mismatch,structuralOutline:outline.slice(0,4500),outlineTruncated:outline.length>4500});
      throw error;
    }
  }
  return schema.parse(value);
}
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,49}$/);
const title = z.string().trim().min(1).max(240);
const prose = z.string().trim().min(1).max(12000);
const profile = z.object({background:z.string().max(6000),foundations:z.array(z.string().max(300)).max(100)}).strict();
export const atlasInputSchema = z.object({goal:z.string().trim().min(4).max(12000),profile}).strict();
export const atlasCommandSchema = z.discriminatedUnion('command',[
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('note-save'),id:z.string().uuid(),key:atlasNoteKey,revision:z.number().int().nonnegative(),mutationId:z.string().uuid(),content:atlasNoteContent}).strict(),
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('note-edit'),id:z.string().uuid(),key:atlasNoteKey,revision:z.number().int().nonnegative(),mode:z.enum(['question','rewrite']),anchorId:z.string().max(240),selection:z.string().max(16000).default(''),instruction:z.string().trim().min(1).max(4000)}).strict(),
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('create'),requestId:z.string().uuid(),input:atlasInputSchema}).strict(),
  ...['list'].map(command=>z.object({action:z.literal('knowledge-atlas'),command:z.literal(command)}).strict()),
  ...['get','resume','pause','export'].map(command=>z.object({action:z.literal('knowledge-atlas'),command:z.literal(command),id:z.string().uuid()}).strict()),
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('delete'),id:z.string().uuid(),confirm:z.literal(true)}).strict(),
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('rebuild'),id:z.string().uuid(),revision:z.number().int().nonnegative(),requestId:z.string().uuid(),feedback:z.string().trim().max(6000).default('')}).strict(),
  z.object({action:z.literal('knowledge-atlas'),command:z.literal('resource'),id:z.string().uuid(),sourceId:z.string().min(1).max(120)}).strict(),
]);
export const atlasApproach=z.enum(['concept','mechanism','comparison','diagnosis']);
export const atlasTeachingSchema=z.object({startingPoint:prose,mustExplain:z.array(title).min(2).max(8),example:prose,furtherQuestions:z.array(title).max(4),approach:atlasApproach.optional()}).strict();
export const atlasPlanSchema = z.object({title,scope:prose,excluded:z.array(title).max(24),areas:z.array(z.object({
  id,title,question:title,contribution:prose,
  topics:z.array(z.object({id,title,question:title,gain:prose,
    teaching:atlasTeachingSchema.optional(),
    queries:z.array(z.string().trim().min(2).max(180)).min(1).max(2),
    urls:z.array(z.url().refine(s=>s.startsWith('https://'))).max(2),
  }).strict()).min(1).max(32),
}).strict()).min(1).max(16)}).strict();
export const atlasTeachingPlanSchema=atlasPlanSchema.extend({areas:z.array(atlasPlanSchema.shape.areas.element.extend({topics:z.array(atlasPlanSchema.shape.areas.element.shape.topics.element.extend({teaching:atlasTeachingSchema})).min(1).max(32)})).min(1).max(16)});
const challenge=z.object({criterion:z.number().int().min(0).max(7),question:title,expected:z.string().trim().min(1).max(600)}).strict();
const checkedTopic=atlasPlanSchema.shape.areas.element.shape.topics.element.extend({
  teaching:atlasTeachingSchema.extend({approach:atlasApproach}),challenge,
});
export const atlasCheckedPlanSchema=atlasPlanSchema.extend({areas:z.array(atlasPlanSchema.shape.areas.element.extend({topics:z.array(checkedTopic).min(1).max(32)})).min(1).max(16)});
export function separateChallenges(raw){
  const plan=parseAtlas(atlasCheckedPlanSchema,raw),challenges=Object.create(null);
  for(const t of plan.areas.flatMap(a=>a.topics)){
    const {criterion,question}=t.challenge;
    if(!t.teaching.mustExplain[criterion]||[t.question,...t.teaching.mustExplain].includes(question))
      throw new Error('迁移问题需要对应已有的主文问题，并改变一个条件，不能照抄原问题');
    challenges[t.id]=t.challenge;
    delete t.challenge;
  }
  return {plan:validateAtlasPlan(plan,true),challenges};
}
export const atlasReadingSchema=z.object({readings:z.array(z.object({
  id,status:z.enum(['supported','gap','unsuitable']),answer:prose,quote:z.string().trim().min(1).max(600),reason:prose,
}).strict()).min(1).max(6)}).strict();
export const atlasReadingWireSchema=z.object({readings:z.array(z.object({
  id,passage:z.number().int().min(1).max(16),reason:prose,answer:prose,status:z.enum(['supported','gap','unsuitable']),
}).strict()).min(1).max(6)});
export function validateReadings(cases,raw){
  const parsed=parseAtlas(z.union([atlasReadingWireSchema,atlasReadingSchema]),raw);
  const readings=parsed.readings.map(r=>{
    if(!('passage' in r))return r;
    const {passage,...rest}=r;
    const text=cases.find(c=>c.id===r.id)?.paragraphs[passage-1];
    if(!text)throw new Error('阅读依据必须指向该主题的现有主文段落编号');
    return {...rest,quote:text.slice(0,600)};
  });
  unique(readings.map(r=>r.id),'独立阅读对象');
  if(readings.length!==cases.length)throw new Error('每个阅读对象都应有且只有一条结果');
  for(const r of readings){
    const target=cases.find(c=>c.id===r.id);
    if(!target?.paragraphs.some(p=>p.includes(r.quote)))throw new Error('独立阅读的引用须来自对应主文的连续原话');
  }
  return readings;
}
const block = z.object({text:prose,basis:z.enum(['source','synthesis','illustration']),
  evidence:z.array(z.object({sourceId:z.string().min(1).max(120),excerptId:id}).strict()).max(8),
}).strict();
const blocks = z.array(block).min(1).max(16);
export const atlasTopicSchema = z.object({id,summary:blocks,
  details:z.array(z.object({title,question:title,blocks}).strict()).max(8),
}).strict();
export const atlasAreaSchema = z.object({areaId:id,lead:blocks,topics:z.array(atlasTopicSchema).min(1).max(32)}).strict();
// Keep the editor and existing documents on summary/details. The model-facing
// fields name the actual writing task, with the short area introduction last.
export const atlasDraftTopicSchema=z.object({id,mainExplanation:blocks,optionalDepth:atlasTopicSchema.shape.details}).strict();
export const atlasDraftAreaSchema=z.object({areaId:id,topics:z.array(atlasDraftTopicSchema).min(1).max(32),lead:blocks}).strict();
export function atlasDraftTopic(value){
  if(!value||!('mainExplanation' in Object(value)))return value;
  const {id,mainExplanation,optionalDepth}=atlasDraftTopicSchema.parse(value);
  return {id,summary:mainExplanation,details:optionalDepth};
}
export const atlasMapSchema = z.object({overview:blocks,relations:z.array(z.object({
  from:id,to:id,kind:z.enum(['prerequisite','alternative','complement','extends']),explanation:prose,
}).strict()).max(256)}).strict();
export const atlasReviewSchema = z.object({summary:prose,issues:z.array(z.object({
  target:z.enum(['map','area','topic']),id,quote:z.string().trim().min(1).max(1000),
  problem:prose,repair:prose,severity:z.enum(['important','suggestion']),
}).strict()).max(32),coverage:z.array(z.object({id,criterion:z.number().int().nonnegative(),status:z.enum(['explained','gap']),paragraphs:z.array(z.string().regex(/^(summary\/\d+|details\/\d+\/blocks\/\d+)$/)).max(12),reason:prose,counterEvidence:z.string().trim().max(600).optional()}).strict()).max(4096).optional()}).strict();

export function validateAtlasPlan(raw,teaching=false) {
  const p=parseAtlas(teaching?atlasTeachingPlanSchema:atlasPlanSchema,raw);
  unique([...p.areas.map(a=>a.id),...p.areas.flatMap(a=>a.topics.map(t=>t.id))],'知识对象编号');
  unique(p.areas.flatMap(a=>a.topics.map(t=>t.question.toLowerCase())),'节点问题');
  for(const topic of p.areas.flatMap(a=>a.topics))if(topic.teaching)unique(topic.teaching.mustExplain,'节点必须讲清的问题');
  return p;
}
function checkBlocks(items,sources) {
  for(const b of items){
    noteBlocks(b.text,{}, {strict:true});
    if(b.basis==='source'&&!b.evidence.length)throw new Error('来源主张需要真实摘录依据；综合推断和示例需如实标注');
    unique(b.evidence.map(e=>`${e.sourceId}/${e.excerptId}`),'段落引用');
    for(const e of b.evidence)if(!sources.some(s=>s.id===e.sourceId&&s.excerpts.some(x=>x.id===e.excerptId)))throw new Error('段落引用了本次未读取的来源或摘录');
  }
}
export function validateAtlasArea(plan,areaId,sources,raw) {
  const area=plan.areas.find(a=>a.id===areaId);
  const v=parseAtlas(z.preprocess(value=>Array.isArray(value?.topics)?{...value,topics:value.topics.map(atlasDraftTopic)}:value,atlasAreaSchema),raw);
  if(v.areaId!==areaId||!area)throw new Error('正文属于错误的知识领域');
  unique(v.topics.map(t=>t.id),'正文节点');
  if(v.topics.length!==area.topics.length||v.topics.some(t=>!area.topics.some(n=>n.id===t.id)))throw new Error('正文必须回答本领域全部已确定的问题');
  checkBlocks(v.lead,sources);
  for(const t of v.topics){
    checkBlocks(t.summary,sources);
    for(const detail of t.details){checkBlocks(detail.blocks,sources);if(detail.blocks.map(b=>b.text).join('\n')===t.summary.map(b=>b.text).join('\n'))throw new Error('深入内容重复节点概括，没有新增理解');}
  }
  return v;
}
export function validateAtlasMap(job,sources,raw) {
  const v=parseAtlas(atlasMapSchema,raw),ids=new Set(job.plan.areas.flatMap(a=>[a.id,...a.topics.map(t=>t.id)]));
  checkBlocks(v.overview,sources);
  const keys=[];
  for(const r of v.relations){
    if(!ids.has(r.from)||!ids.has(r.to)||r.from===r.to)throw new Error('知识关系只能连接两个不同的现有对象');
    keys.push(`${r.kind}/${['alternative','complement'].includes(r.kind)?[r.from,r.to].sort().join('/'):r.from+'/'+r.to}`);
    noteBlocks(r.explanation,{}, {strict:true});
  }
  unique(keys,'知识关系');return v;
}
export function contrastReviewSchema(targets){
  const shape=Object.fromEntries(targets.map(({id,summary})=>[id,z.object({
    recalculation:z.string().trim().min(1).max(800),
    contradictions:z.array(z.object({anchor:z.enum(summary.map((_,i)=>'summary/'+i)),problem:prose,repair:prose}).strict()).max(8),
  }).strict()]));
  return z.object(shape).strict();
}
export function jointReviewSchema(targets){
  const finding=z.string().trim().min(1).max(400);
  return z.object(Object.fromEntries(targets.map(({id,reading})=>[id,z.object({
    ['summary/'+(reading.passage-1)]:finding,
    ['summary/'+(reading.secondaryPassage-1)]:finding,
    combined:finding
  }).strict()]))).strict();
}
export function validateAtlasReview(job,raw,allowed) {
  const normalized=z.preprocess(value=>{
    if(!Array.isArray(value?.issues)||!job.writingPolicy)return value;
    const {comparisons,jointEvidence,...review}=value;
    const joint=Object.values(job.areas).flatMap(a=>a.topics).filter(t=>
      (!allowed||allowed.includes('topic/'+t.id))&&job.readings?.[t.id]?.result?.secondaryPassage);
    if(joint.length||jointEvidence!==undefined)
      jointReviewSchema(joint.map(t=>({id:t.id,reading:job.readings[t.id].result}))).parse(jointEvidence);
    const measured=Object.values(job.areas).flatMap(a=>a.topics).filter(t=>
      (!allowed||allowed.includes('topic/'+t.id))&&job.readings?.[t.id]?.result?.changes?.length);
    const issues=[...value.issues];
    if(measured.length||comparisons!==undefined){
      const contrasts=contrastReviewSchema(measured).parse(comparisons);
      for(const [id,item] of Object.entries(contrasts))for(const issue of [...(job.readings[id].result.conflicts||[]),...item.contradictions]){
        if(!issues.some(i=>i.target==='topic'&&i.id===id&&i.anchor===issue.anchor&&i.kind==='incorrect-claim'&&i.severity==='important'))
          issues.push({...issue,target:'topic',id,kind:'incorrect-claim',severity:'important'});
      }
    }
    return {...review,issues:issues.map(item=>{
      if(item?.target!=='topic'||typeof item.anchor!=='string'||'quote' in item)return item;
      const {anchor,kind,...issue}=item;
      const topic=Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===issue.id);
      const match=/^(?:summary\/(\d+)|details\/(\d+)\/blocks\/(\d+))$/.exec(anchor);
      const block=match&&(match[1]!==undefined?topic?.summary[+match[1]]:topic?.details[+match[2]]?.blocks[+match[3]]);
      if(!block)throw new Error('审查意见的 anchor 必须选用当前主题的真实正文段落编号');
      // Additional teaching topics cannot silently broaden a completed plan.
      // Factual errors remain actionable regardless of the coverage verdict.
      if(kind==='optional'||(kind==='missing-step'&&Array.isArray(value.coverage)&&
        !value.coverage.some(c=>c.id===issue.id&&c.status==='gap')))issue.severity='suggestion';
      return {...issue,quote:block.text.slice(0,1000)};
    })};
  },atlasReviewSchema);
  const v=parseAtlas(normalized,raw);
  for(const [index,issue] of v.issues.entries()){
    const key=`${issue.target}/${issue.id}`;
    if(allowed&&!allowed.includes(key))throw Object.assign(new Error(`复核只能检查本次修改的对象：${allowed.join(', ')}；${key} 仅作只读上下文`),{code:'STAGE_CONTRACT',issues:[{path:['issues',index],message:'移除这个范围外意见，保留对指定对象的有效意见',expected:allowed}]});
    const topic=Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===issue.id);
    const texts=issue.target==='map'&&issue.id==='overview'?[...(job.map?.overview||[]).map(b=>b.text),...(job.map?.relations||[]).map(r=>r.explanation)]:issue.target==='area'?(job.areas[issue.id]?.lead||[]).map(b=>b.text):issue.target==='topic'&&topic?[...topic.summary,...(job.writingPolicy?topic.details.flatMap(d=>d.blocks):[])].map(b=>b.text):[];
    // Quotes anchor a proposed change in actual prose, not reviewer inventions.
    if(!texts.some(text=>text.includes(issue.quote)))throw Object.assign(new Error(`审查意见 ${key} 未定位到当前正文的实际原话`),{code:'STAGE_CONTRACT',issues:[{path:['issues',index,'quote'],message:'quote 必须来自此对象真实正文，不能借用其他对象、问题标题或自行改写',context:texts.join('\n').slice(0,300)}]});
  }
  if(job.writingPolicy){
    if(!v.coverage)throw new Error('解释审查缺少逐项 coverage 记录');
    const topics=job.plan.areas.flatMap(a=>a.topics).filter(t=>!allowed||allowed.includes(`topic/${t.id}`));
    const expected=topics.flatMap(t=>t.teaching.mustExplain.map((_,index)=>`${t.id}/${index}`));
    const coverage=v.coverage||[];
    // Only a complete, unambiguous 1..N series can be reindexed safely.
    for(const t of topics){
      const items=coverage.filter(c=>c.id===t.id),count=t.teaching.mustExplain.length;
      if(items.length===count&&new Set(items.map(c=>c.criterion)).size===count&&items.every(c=>c.criterion>=1&&c.criterion<=count))
        for(const item of items)item.criterion--;
    }
    unique(coverage.map(c=>`${c.id}/${c.criterion}`),'解释覆盖审查');
    if(coverage.length!==expected.length||coverage.some(c=>!expected.includes(`${c.id}/${c.criterion}`)))throw new Error('解释审查必须逐项对应本次正文目标的 mustExplain，不能漏项或审查范围外节点');
    for(const c of coverage){
      const topic=Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===c.id);
      const locate=path=>{const p=path.split('/');return p[0]==='summary'?topic.summary[Number(p[1])]:topic.details[Number(p[1])]?.blocks[Number(p[3])];};
      if(c.paragraphs.some(p=>!locate(p)))throw new Error('解释审查必须定位实际存在的正文段落');
      const challenge=job.challenges?.[c.id],reading=job.readings?.[c.id]?.result;
      // A bare "explained" is not enough to dismiss a concrete reading failure.
      // Keep the gap actionable without asking the provider to redo a whole review.
      if(challenge?.criterion===c.criterion&&reading?.status==='gap'&&c.status==='explained'){
        const supported=c.counterEvidence&&c.paragraphs.some(p=>p.startsWith('summary/')&&locate(p).text.includes(c.counterEvidence));
        if(!supported){
          const anchor=topic.summary.findIndex(b=>b.text.includes(reading.quote));
          if(anchor<0)throw new Error('独立阅读引用已与主文不符，请复核当前版本');
          const missing=topics.find(t=>t.id===c.id).teaching.mustExplain[c.criterion];
          c.status='gap';c.paragraphs=['summary/'+anchor];c.reason='独立阅读未找到足够依据。请用正文原有例子说明'+missing;
          if(!v.issues.some(i=>i.target==='topic'&&i.id===c.id&&i.quote===reading.quote&&i.severity==='important'))
            v.issues.push({target:'topic',id:c.id,quote:reading.quote,severity:'important',problem:c.reason,
              repair:'在原例中补足上述推断缺失的一步，保留正确解释，不增加测试题。'});
        }
      }
      if(c.status==='explained'&&(!c.paragraphs.length||!c.paragraphs.some(p=>p.startsWith('summary/'))))throw new Error('必要理解必须在主文中完成，不能只在折叠内容里成立');
      if(c.status==='gap'&&!v.issues.some(i=>i.target==='topic'&&i.id===c.id&&i.severity==='important'))throw new Error('解释缺口必须附带对应节点的重要问题与具体修订要求');
    }
  }
  return v;
}
export function atlasSummary(job) {return {id:job.id,title:job.plan?.title||job.input.goal.slice(0,80),status:job.status,stage:job.stage,updatedAt:job.updatedAt,edition:job.edition||1};}
export function publicAtlas(job) {
  const {execution,input,sources,research,repair,provider,noteHistory,challenges,readings,...rest}=job;
  return {...rest,goal:input.goal,sources:(sources||[]).map(({text,asset,...s})=>({...s,importable:!!asset,pdf:!!asset?.endsWith('.pdf')})),
    evidence:Object.values(research||{}).flatMap(r=>r.sources),
  };
}
