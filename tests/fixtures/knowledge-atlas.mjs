// Authored synthetic protocol/UI fixture. This is not a live model result or a
// claim that a general reader has learned the subject from these paragraphs.
export const input={goal:'理解资料检索的核心问题、方法取舍和评价依据。',profile:{background:'本科计算机基础，会 Python。',foundations:['线性代数','概率论']}};
export const plan={title:'从相似到有用：理解资料检索',scope:'解释表示、排序和评价之间的关系，支持对检索方案的判断。',excluded:['暂不讨论分布式部署'],areas:[
  {id:'A1',title:'表示与匹配',question:'怎样把查询与资料联系起来？',contribution:'建立比较对象，理解方法为何保留不同信息。',topics:[
    {id:'T1',title:'相似度与相关性',question:'为什么相似的资料不一定有用？',gain:'区分模型比较的对象与用户真正需要的结果。',queries:['retrieval relevance'],urls:[]},
    {id:'T2',title:'词项与语义表示',question:'不同表达为什么可以指向同一个问题？',gain:'理解表示丢失信息带来的取舍。',queries:['term semantic representation'],urls:[]}]},
  {id:'A2',title:'评价与取舍',question:'怎样知道结果改善来自哪里？',contribution:'用固定比较条件解释检索方法的得失。',topics:[
    {id:'T3',title:'固定评价条件',question:'为什么比较方法前要先固定问题？',gain:'分清方案变化与问题变化对结果的影响。',queries:['retrieval evaluation'],urls:[]}]}]};
for(const area of plan.areas)for(const topic of area.topics)topic.teaching={startingPoint:'测试画像具有本科数学基础，正文需补上任务目标与代理信号的区别。',mustExplain:[topic.question,`${topic.title}的判断依赖哪些条件？`],example:'用一个自拟查询和两个候选资料说明判断差异，仅供流程测试。',furtherQuestions:topic.id==='T1'?['表示变化如何改变分数含义？']:[]};
export function checkedPlan(base=plan){
  const result=structuredClone(base);
  for(const t of result.areas.flatMap(a=>a.topics)){
    t.teaching.approach=({T1:'concept',T2:'comparison',T3:'diagnosis',T4:'mechanism'})[t.id];
    t.challenge={criterion:0,question:'独立检验 '+t.id+'：换成查询明确函数名的需求，结论会怎样？',expected:'隐藏答案 '+t.id+'：精确名称可以提供强线索，仍须核对任务。'};
  }
  return result;
}
export const sources=[
  {id:'S1111111111111111111111',title:'Synthetic retrieval reference',url:'https://example.org/retrieval',level:'body',extent:'测试正文摘录',text:'Retrieval ranks documents for a query. Similarity in a representation is not identical to task relevance. Different representations preserve different information.',asset:'S1111111111111111111111.txt'},
  {id:'S2222222222222222222222',title:'Synthetic evaluation reference',url:'https://example.org/evaluation',level:'body',extent:'测试正文摘录',text:'Evaluation compares systems on fixed queries and relevance judgments. Changing the query set changes the comparison conditions.',asset:'S2222222222222222222222.txt'}];
export const block=text=>({text,basis:'synthesis',evidence:[]});
export function areaContent(id,evidence=[]){
  const a=plan.areas.find(a=>a.id===id);
  const summaries={
    T1:'相似度衡量表示空间中的接近程度，相关性则取决于用户的问题。两段文字可能共享大量词语，却在讨论不同对象。因此，提高相似分数本身不能保证结果更有用；评价必须回到实际查询意图。',
    T2:'词项表示保留明确的用词，语义表示尝试保留表达背后的联系。前者对不同说法较敏感，后者可能忽略某些精确区别。选择表示时，需要辨别任务最不能丢失的信息，而非只比较表示是否先进。',
    T3:'评价先固定查询及相关性判断，才能把差异归因于方法。换一组更容易的问题也会让结果看起来改善，却不能说明方法更好。固定条件使比较可解释，同时要警惕测试集不能代表实际查询的局限。',
  };
  return {areaId:id,lead:[block(id==='A1'?'检索先要确定比较对象。不同表示保留不同信息，由此产生不同的匹配偏好；这些偏好是否有用，还要由任务评价。':'评价把模型偏好放回真实任务。共同的问题集提供比较基础，失败案例则指出表示或排序的具体不足。')],topics:a.topics.map(t=>({id:t.id,summary:[{...block(summaries[t.id]),evidence}],details:t.id==='T1'?[{title:'把分数放回比较条件',question:'一个相似分数到底比较了什么？',blocks:[block(String.raw`例如内积 \(s(q,d)=q^T d\) 只比较给定向量表示。表示发生变化时，分数的含义也随之变化，不能脱离表示方法直接解释分数大小。`)]}]:[]}))};
}
export const map={overview:[block('检索面对的核心困难是：查询很短，相关资料可能采用另一种说法。表示决定保留哪些信息，排序把这些信息变成偏好，评价再判断这种偏好是否有助于回答问题。三者连接起来，才能理解一种方法为什么有效，又在什么情况下失效。')],relations:[
  {from:'T1',to:'T3',kind:'complement',explanation:'相关性决定我们真正想找什么，固定评价条件帮助判断排序是否接近这一目标。'},
  {from:'A1',to:'A2',kind:'complement',explanation:'表示产生比较依据，评价揭示其中的不足，两者共同约束方法选择。'}]};
export function fixtureAtlas(){return {id:'10000000-0000-4000-8000-000000000003',version:'knowledge-atlas-2026-12-06.1',input,goal:input.goal,revision:1,edition:1,status:'complete',stage:'知识体系已保存',plan,areas:{A1:areaContent('A1'),A2:areaContent('A2')},map,sources:[],evidence:[],review:{summary:'离线样例，仅用于交互验证。',issues:[]},metrics:{modelCalls:0,toolCalls:0,completionTokens:0,repairs:0}}}
