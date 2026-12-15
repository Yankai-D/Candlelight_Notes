// The rejected prompts live here only. The application never imports this file.
import { atlasWritingExamples } from '../../../shared/atlas-explanation-reference.mjs';
import { atlasOutputExample } from '../../../server/knowledge-atlas/prompts.mjs';

export const variants={current:'原有模板',checks:'增加条件核对',sample:'用样稿示范输出格式'};
const checks={
  concept:'先说清读者想知道的量和实际观察到的量。若两种解释都符合观察，具体说出缺少哪一个对照。',
  comparison:'明确比较的对象、共同条件与发生变化的关系。指出换一个目标后，原先有用的线索何时会误导判断。',
  mechanism:'沿同一个例子追踪每一步前后的状态。说清谁能看见什么、哪项信息沿用到下一步、哪一个条件会改变操作。',
  diagnosis:'把结果拆回可以直接观察的各部分，交代每个量如何算出。先核对差值、单位、方向和分母，再说这组观测能排除哪些原因。'
};
const leads={
  concept:'检索器按文字打分，读者按任务挑选答案。两者什么时候会选中不同的文章？',
  comparison:'查找单个学号和查找一段连续学号，需要利用数据中不同的关系。',
  mechanism:'每一局只走一条路，仍然可以用实际观察到的分数估计改变选择概率会带来什么影响。',
  diagnosis:'一次发布后平均耗时翻倍。要判断代码有没有变慢，先看哪些请求走了哪条路径。'
};
export function variantMessages(variant,messages,context){
  if(variant==='current')return messages;
  if(!Object.hasOwn(variants,variant))throw new Error('未知模板');
  const [system,user]=messages,mode=context.area.topics[0].teaching.approach;
  const reference=atlasWritingExamples('synthesize',context),example=JSON.stringify(atlasOutputExample('synthesize',context));
  if(!system.content.includes(example)||!system.content.includes(reference))throw new Error('样稿结构已变化，无法复现旧实验。');
  let content=system.content;
  if(variant==='checks'){
    const guidance=[
      '让读者合上原例也知道怎么判断。沿用给定情境和约定，直接从具体困惑开始。写出决定结果的那一步，再让一个关键条件变化，其他条件保持不变，推到不同结果或说明为何不变。把这种对照融进正文。能用原例讲清就不用另造一套数字。',
      mode+' · '+checks[mode],
      '定稿前逐句检查。不要把假设写成已经观察到的事实。算式必须与文字结论一致。删去复述问题、先说一遍抽象结论再重复一遍例子的铺垫。不要列出检查流程。',
      '本次没有可引用的原文摘录。示例标为 illustration，推断标为 synthesis，所有 evidence 留空数组。'
    ];
    content=content.replace(example,()=>[...guidance,example].join('\n'));
  }else{
    const block=text=>({text,basis:'illustration',evidence:[]});
    const sample={areaId:'A1',topics:[{id:'T1',mainExplanation:reference.split('\n\n').at(-1).split('\n').slice(1).map(block),optionalDepth:[]}],
      lead:[block(leads[mode])]};
    content=content.replace(reference+'\n','').replace(example,()=>[
      '以下 JSON 是其他主题的自拟成稿，只示范写法与格式。不要沿用样稿中的主题、事实、编号或段数。只写本次任务要求的全部对象。',
      JSON.stringify(sample),
      '以本次输入给出的条件、术语和数据为准。已有算例时保留它的全部关键约定，走完其中的推导，避免另造数据。明确观察到什么，还有什么尚不知道。',
      '没有原文摘录。示例标为 illustration，推断标为 synthesis，evidence 用空数组。'
    ].join('\n'));
  }
  return [{...system,content},user];
}
