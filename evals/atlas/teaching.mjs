import { atlasMessages } from '../../server/knowledge-atlas/prompts.mjs';
import { applyAtlasRevision } from '../../server/knowledge-atlas/revision.mjs';
import { checkCase,basisCase,validateChecks,readingSignal } from '../../server/knowledge-atlas/reading-check.mjs';
import { withOutputContract } from '../../server/output-contract.mjs';
import { atlasWritingExamples } from '../../shared/atlas-explanation-reference.mjs';
import { ATLAS_WRITING_POLICY as writingPolicy, atlasAreaSchema, validateAtlasArea, validateAtlasPlan, validateReadings, validateAtlasReview } from '../../shared/knowledge-atlas.mjs';

// Fixed, synthetic and unrelated to any worked example in the reference library.
const profile={background:'计算机本科生，知道百分比和条件概率，第一次做线上故障监控。',foundations:['概率论']};
const goal='一个故障告警器能发现 90% 的故障，为什么收到的告警却大多是误报？解释怎样据此排查系统。';
const data='自拟数据。观察 10000 次请求，2% 有故障。其中 90% 触发告警。正常请求中 5% 也触发告警。只讨论期望计数。';
const teaching={approach:'mechanism',startingPoint:'会算百分比，容易把两个方向的条件概率混为一谈。',
  mustExplain:['90% 所对应的分母是什么，收到告警后真正关心的分母又是什么？','两类告警如何由各自群体的人数和条件比例共同决定？','故障占比变化时应该先核对什么，再判断检测器是否退化？'],
  example:'把同一万次请求分两路算到告警池，再从告警池反向看构成。',furtherQuestions:['改报警阈值时还需考虑哪些代价？']};
const challenge={criterion:1,question:'固定两类请求各自的告警率。若一万次请求中故障占比从 2% 降到 1%，收到告警后真有故障的比例如何变化？说明分子和分母。',expected:'故障告警 90，正常请求触发 495 次，总数 585，90/585 约 15.38%，低于 180/670 约 26.87%。'};
const topic={id:'T1',title:'收到告警时，真有故障的可能性',question:goal,gain:'判断误报多的原因，避免误判检测器退化。',teaching,queries:['conditional probability false alerts'],urls:[]};
const area={id:'A1',title:'监控指标的含义',question:goal,contribution:'从人群构成解释告警质量。',topics:[topic]};
const plan=validateAtlasPlan({title:'故障告警的判断',scope:data,excluded:[],areas:[area]},true);
const base={goal,profile,writingPolicy},sources=[];
const context={...base,globalPlan:plan,area,areaOutline:area,sources,topicSources:{T1:[]},problems:[],previousAreas:[]};
const para=text=>({text,basis:'illustration',evidence:[]});
const lead=[para('收到一条告警后，值班人员先要判断这条告警有多可信。')];
const main=[
  '在这个自拟例子中，一万次请求里有 2% 出了故障。告警器能抓住故障里的 90%，也会对正常请求中的 5% 发出告警。值班人员看到的却是两类请求共同发出的告警。',
  '先把每类请求的数量乘以这一类发出告警的比例。200 次故障贡献 200 × 90% = 180 条真告警，9800 次正常请求贡献 9800 × 5% = 490 条误报。在全部 180 + 490 = 670 条告警里，真正有故障的比例才是 180 ÷ 670，约 26.9%。',
  '90% 的分母是全部故障。值班人员关心的分母是收到的全部告警。两者变化不一定同步。排查时先按实际故障与否分组，比较两个时期各自的告警率，再核对故障占比是否变化。'
];
export function control(missing){
  const summary=main.map(para);
  if(missing)summary[1]=para('计算可得告警中真正有故障的比例约为 26.9%。这是条件概率的应用。');
  return {areaId:'A1',lead,topics:[{id:'T1',summary,details:[]}]};
}
export function counts(rate){
  const trueAlarms=10000*rate*.9,falseAlarms=10000*(1-rate)*.05;
  return {rate,trueAlarms,falseAlarms,precision:trueAlarms/(trueAlarms+falseAlarms)};
}
export function arms(){
  const user={role:'user',content:JSON.stringify({goal,profile,data,areaId:'A1',topicId:'T1',question:topic.question})};
  const basic='用简体中文讲清这个问题，让读者看完主文就能理解。输出 JSON。areaId 用 A1，topics 仅含 T1，lead 是导读，summary 是完整主文，details 可选深入内容，无则填空数组。只用给定自拟算例与基本推导，basis 用 illustration 或 synthesis，evidence 留空。数学用 LaTeX。';
  const messages=extra=>withOutputContract([{role:'system',content:basic+extra},user],atlasAreaSchema);
  return {A:messages(''),B:messages('\n'+atlasWritingExamples('synthesize',context)),C:atlasMessages('synthesize',context)};
}
export const validateDraft=raw=>validateAtlasArea(plan,area.id,sources,raw);
export function readingRequest(draft){
  const cases=[{id:topic.id,question:challenge.question,paragraphs:draft.topics[0].summary.map(b=>b.text)}];
  return {messages:atlasMessages('reading',{profile,cases}),validate:raw=>validateReadings(cases,raw)[0]};
}
export function checkRequest(draft,reading){
  const item={id:topic.id,paragraphs:draft.topics[0].summary.map(b=>b.text)};
  const request=(stage,cases)=>({messages:atlasMessages(stage,{cases}),validate:raw=>validateChecks(stage,cases,raw)[0]});
  return {item,challenge,criterion:teaching.mustExplain[challenge.criterion],profile,grade:request('reading-check',[checkCase(item,challenge,reading)]),
    basis:request('reading-basis',[basisCase(item,teaching.mustExplain[challenge.criterion])]),
    combine:(grade,basis)=>readingSignal(item,grade,basis)};
}
export function reviewRequest(draft,reading,previousIssues){
  const {summary,details}=draft.topics[0],scope=['topic/T1'];
  const reviewTargets=[{target:'topic',id:'T1',question:topic.question,teaching,challenge,reading,content:{summary,details}}];
  const job={writingPolicy,plan,areas:{A1:draft},challenges:{T1:challenge},readings:{T1:{result:reading}}};
  return {messages:atlasMessages('review',{...base,plan,reviewTargets,sources,scope,previousIssues}),validate:raw=>validateAtlasReview(job,raw,scope)};
}
export function revisionRequest(draft,review){
  const issues=review.issues.filter(i=>i.severity==='important');
  const understandingGaps=review.coverage.filter(c=>c.status==='gap').map(c=>({question:teaching.mustExplain[c.criterion],reason:c.reason}));
  return {messages:atlasMessages('revise',{...base,globalPlan:plan,area,target:'topic',current:draft.topics[0],issues,understandingGaps,sources}),
    validate:raw=>validateDraft({...draft,topics:[applyAtlasRevision(draft.topics[0],issues,raw,sources)]})};
}
export function replay(){
  const weak=validateDraft(control(true)),strong=validateDraft(control(false));
  const reading=readingRequest(weak).validate({readings:[{id:'T1',status:'gap',answer:'仅凭结果无法复原两个群体的贡献。',quote:'计算可得告警中真正有故障的比例约为 26.9%。',reason:'缺失从各自人数和条件比例求两类告警数再合并的中间步骤。'}]});
  const stale={summary:'模拟误判，故意沿用完整稿的通过记录。',issues:[],coverage:teaching.mustExplain.map((_,criterion)=>({id:'T1',criterion,status:'explained',paragraphs:['summary/1'],reason:'模拟审查假定已讲清。'}))};
  const routed=reviewRequest(weak,reading).validate(stale);
  const repair=revisionRequest(weak,routed);
  const repaired=repair.validate({edits:[{anchor:'summary/1',replacement:[{text:strong.topics[0].summary[1].text,basis:'illustration'}]}]});
  const finalReading=readingRequest(repaired).validate({readings:[{id:'T1',status:'supported',quote:'先把每类请求的数量乘以这一类发出告警的比例。',answer:challenge.expected,reason:'模拟补足依据后的复查。'}]});
  const after=reviewRequest(repaired,finalReading).validate({...stale,summary:'模拟复查。'});
  return {weak,strong,reading,routed,after,expected:[counts(.02),counts(.01)],challenge,repair:JSON.parse(repair.messages[1].content).understandingGaps};
}
