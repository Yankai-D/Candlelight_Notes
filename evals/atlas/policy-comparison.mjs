import { atlasMessages } from '../../server/knowledge-atlas/prompts.mjs';
import { applyAtlasRevision } from '../../server/knowledge-atlas/revision.mjs';
import { tryTransferRepairs,transferSummary,transferSignal } from '../../server/knowledge-atlas/transfer.mjs';
import { basisCase,checkCase,validateChecks } from '../../server/knowledge-atlas/reading-check.mjs';
import { ATLAS_WRITING_POLICY as writingPolicy,validateAtlasArea,validateAtlasPlan,validateAtlasReview,validateReadings } from '../../shared/knowledge-atlas.mjs';

// New synthetic topic, a fixed teaching plan and a private transfer probe.
// No answer key, example prose, or evaluation labels in the author's input.
const goal='做强化学习实验，新策略的总胜率升了，可在简单和困难任务里分别看都降了。我应该相信哪个数字？';
const profile={background:'计算机本科生，能理解百分比和加权平均，刚开始比较不同版本的策略。',foundations:['概率论']};
const scope='自拟实验。旧策略评测简单任务 20 局，赢 18 局，困难任务 80 局，赢 40 局。新策略评测简单任务 80 局，赢 68 局，困难任务 20 局，赢 9 局。只比较观测到的样本比例。';
const teaching={approach:'diagnosis',startingPoint:'懂加权平均，容易把分组表现和评测样本构成混在一起。',
  mustExplain:['两个版本的总胜率和分组胜率分别是多少，为什么能往相反方向变化？','怎样把两组的权重固定成各一半，算出可比较的胜率？','实际决定是否替换策略时，目标任务构成如何影响评测设计，还有什么不能据此断定？'],
  example:'只用给定的两组对局，解释每一步算给谁看，回到换不换策略的决定。',furtherQuestions:[]};
const challenge={question:'假设上线时简单任务占 30%，困难任务占 70%。保持主文中各自的分组胜率。两个版本各自预计总胜率是多少，按这个口径选哪个？',
  expected:'旧策略为 30% × 90% + 70% × 50% = 62%，新策略为 30% × 85% + 70% × 45% = 57%。按给定估计选旧策略。',criterion:1};
const topic={id:'T1',title:'总胜率提高，策略就更好了吗？',question:goal,gain:'能识别任务构成变化，选择对照口径。',teaching,queries:['policy evaluation'],urls:[]};
const area={id:'A1',title:'怎样比较两个版本的策略',question:goal,contribution:'让测量口径与实际部署目标一致。',topics:[topic]};
const plan=validateAtlasPlan({title:area.title,scope,areas:[area],excluded:[]},true);
const base={goal,profile,writingPolicy,sources:[]};
const validate=raw=>validateAtlasArea(plan,area.id,[],raw);
export function policyWritingRequest(){
  return atlasMessages('synthesize',{...base,globalPlan:plan,area,areaOutline:area,topicSources:{T1:[]},problems:[],previousAreas:[]});
}
// Held out from the author, the repair proposal, and its acceptance decision.
// The expected rates here come from the recorded wins and trial counts.
export async function compareUnseenMix(invoke,example){
  const easy=60,hard=100-easy;
  const rate=(a,b,c,d)=>(easy*a/b+hard*c/d);
  const expected={old:rate(18,20,40,80),next:rate(68,80,9,20)};
  const question=`现在两个版本都要面对 ${easy}% 简单任务、${hard}% 困难任务。组内胜率采用笔记中的观测值。分别给出旧版和新版的预计总胜率，并说明该选择哪个版本。`;
  async function read(key,draft){
    const cases=[{id:topic.id,question,paragraphs:draft.topics[0].summary.map(b=>b.text)}];
    const reader=await invoke('unseen-'+key,atlasMessages('reading',{profile,cases}),raw=>validateReadings(cases,raw)[0]);
    const reported=Array.from(reader.answer.normalize('NFKC').matchAll(/(\d+(?:\.\d+)?)\s*%/gu),m=>Number(m[1]));
    return {reader,reported,bothRatesPresent:[expected.old,expected.next].every(n=>reported.includes(n))};
  }
  const before=await read('original',example.original);
  const final=(example.after||example.first).draft;
  return {question,expected,before,after:JSON.stringify(final)===JSON.stringify(example.original)?before:await read('final',final)};
}
export async function policyComparison(invoke){
  const original=await invoke('policy-write',policyWritingRequest(),validate);
  async function inspect(key,draft,previousIssues){
    const body=draft.topics[0],{details}=body;
    const item={id:topic.id,question:challenge.question,paragraphs:body.summary.map(b=>b.text)};
    const reader=await invoke(key+'-read',atlasMessages('reading',{profile,cases:[item]}),raw=>validateReadings([item],raw)[0]);
    const verify=(stage,cases)=>invoke(key+'-'+stage,atlasMessages(stage,{cases}),raw=>validateChecks(stage,cases,raw)[0]);
    const check=await verify('reading-check',[checkCase(item,challenge,reader)]);
    const basis=await verify('reading-basis',[basisCase(item,teaching.mustExplain[challenge.criterion],teaching.approach)]);
    const [trial]=previousIssues?[]:await tryTransferRepairs([{item,criterion:teaching.mustExplain[challenge.criterion],challenge,reader,check,basis}],
      (stage,cases,parse)=>invoke(key+'-trial-'+stage,atlasMessages(stage,{profile,cases}),parse));
    const summary=transferSummary(body.summary,trial);
    draft=validate({...draft,topics:[{...body,summary}]});
    const reading=transferSignal(item,check,basis,trial),scope=['topic/T1'];
    const reviewTargets=[{target:'topic',id:topic.id,question:topic.question,teaching,challenge,reading,content:{summary,details}}];
    const job={writingPolicy,plan,areas:{A1:draft},challenges:{T1:challenge},readings:{T1:{result:reading}}};
    const review=await invoke(key+'-review',atlasMessages('review',{...base,plan,reviewTargets,scope,previousIssues}),raw=>validateAtlasReview(job,raw,scope));
    return {draft,reader,check,basis,trial,reading,review};
  }
  const first=await inspect('policy',original),draft=first.draft;
  const result={goal,scope,challenge,original,first};
  const issues=first.review.issues.filter(i=>i.severity==='important');
  if(!issues.length)return result;
  const understandingGaps=first.review.coverage.filter(c=>c.status==='gap').map(c=>({question:teaching.mustExplain[c.criterion],reason:c.reason}));
  const current=draft.topics[0];
  const next=await invoke('policy-edit',atlasMessages('revise',{...base,globalPlan:plan,area,target:'topic',current,issues,understandingGaps}),
    raw=>validate({...draft,topics:[applyAtlasRevision(current,issues,raw,[])]}));
  if(JSON.stringify(next)===JSON.stringify(draft))return {...result,noProgress:true};
  return {...result,after:await inspect('policy-after',next,first.review.issues)};
}
