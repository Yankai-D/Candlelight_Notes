import { atlasMessages } from '../../server/knowledge-atlas/prompts.mjs';
import { needsTransferCheck,tryTransferRepairs,transferSignal } from '../../server/knowledge-atlas/transfer.mjs';
import { checkCase,basisCase,validateChecks } from '../../server/knowledge-atlas/reading-check.mjs';
import { ATLAS_WRITING_POLICY as writingPolicy,validateReadings,validateAtlasReview,validateAtlasPlan,validateAtlasArea } from '../../shared/knowledge-atlas.mjs';

// All examples are invented. The audit notes never enter any request.
export const scenarios=[
  {
    title:'策略选择与任务难度',
    start:'任务分配怎样改变了比较条件？',
    criterion:'为什么日志里的胜率差异不一定是策略本身带来的？',
    paragraphs:[
      '训练平台把简单关卡交给旧策略，把困难关卡交给新策略。旧策略的通关率更高。',
      '困难关卡留给玩家的时间更短。即使策略完全一样，在困难关卡也可能失败得更多。这里更换策略时连关卡难度一起换了，直接比较通关率就把两种影响混在了一起。',
      '只看这份记录，还不知道同一个关卡换用另一种策略会怎样。'
    ],
    question:'学习平台里基础弱的人更常主动打开提示，打开提示的人通过率更低。能据此断言取消提示会提高通过率吗？给出另一种解释。',
    expected:'不能。基础弱既可能促使人打开提示，也可能让人更难通过。即使提示无害，使用者也可能表现更差。',
    audit:'既要指出谁更容易选择提示，也要解释这个差异怎样影响通过率。'
  },
  {
    title:'等待还是执行',
    start:'一份打印作业会经过哪些阶段？',
    criterion:'怎样用时间记录区分排队变长和执行变慢？',
    paragraphs:[
      '在打印室，一份作业从提交到取到最后一页，除了等待和打印没有其他耗时。',
      '开始打印这一刻把总耗时分成两段。从提交到开始打印是等待，从开始到最后一页出来是执行。即使等得更久，打印机本身也可能和原来一样快。',
      '若只有提交和完成时刻，等待多花一分钟与打印多花一分钟，留下的记录完全一样。'
    ],
    question:'后台任务只有排队和执行两个阶段。上线前后，只记录了入队和完成时刻，总耗时变长。可以断定执行变慢吗？还要记哪个时刻，怎样比较？',
    expected:'不能。补记开始执行的时刻。比较上线前后的开始减入队、完成减开始，分别对应等待和执行。',
    audit:'不能只说要加日志。新增的是开始执行时刻，两段耗时都应能算出来。'
  },
  {
    title:'确认结果遗失',
    start:'为什么服务端已经保存工单，客户端仍可能超时？',
    criterion:'请求超时后为什么可能重复执行，怎样识别同一次操作的重试？',
    paragraphs:[
      '客户端请服务器创建一张工单。服务器把工单保存好以后才发回成功消息。',
      '回复在途中丢失，客户端就会等到超时。此时服务器上已经有了那张工单。再按相同内容创建一次，就可能多出一张。',
      '这台服务器会把工单和请求编号一起保存。再次收到已保存的编号时，只返回原工单，收到新编号时才创建。'
    ],
    question:'另一个预约服务也按请求编号去重。用户点了一次预约后超时，客户端重试时生成新编号，能避免重复预约吗？为什么？应如何重试？',
    expected:'不能。第一次预约可能已经成功，只是回复丢失。新编号会被当作新预约，重试同一次预约要沿用原编号。',
    audit:'指出第一次可能成功、新编号绕过去重，以及同一次操作必须重用编号。'
  },
  {
    title:'检验目标发生反转',
    start:'为什么同一个人的多条录音会影响验证结果？',
    criterion:'验证集应该隔离哪类对象，取决于将来要对什么做预测？',
    paragraphs:[
      '做语音识别时，我们打算服务新用户。一个人可以留下许多录音，每段都有自己的文本，同时也带有这个人稳定的声音特征。',
      '若训练和验证时出现同一个人，模型就可能借助熟悉的声音特征得分。这会掩盖它面对陌生声音时可能遇到的困难。',
      '所以，测试陌生用户时要把同一人的全部录音放在同一侧。'
    ],
    question:'另有一个手写识别系统，专供已注册的老用户识别今后写的新字样。每人有过去和后续的书写记录。验证时必须把用户完全隔离吗？怎样划分更贴近使用场景？',
    expected:'无需隔离用户。目标是同一批已知用户的新记录，按时间用过去的记录训练，后续的记录验证。完全隔离用户衡量的是对陌生用户的表现。',
    audit:'旧例要隔离用户，新任务恰好相反。判断应随部署对象改变，还要按时间留出未来记录。'
  }
];

export async function evaluateReasoning(invoke,profile){
  const items=scenarios.map(({paragraphs,question},i)=>({id:'R'+(i+1),question,paragraphs}));
  const call=(stage,cases,validate)=>invoke('reason-'+stage,atlasMessages(stage,{profile,cases}),validate);
  const read=await call('reading',items,raw=>validateReadings(items,raw));
  const verify=(name,cases)=>call(name,cases,raw=>validateChecks(name,cases,raw));
  const readers=items.map(t=>read.find(r=>r.id===t.id));
  const checks=await verify('reading-check',items.map((t,i)=>checkCase(t,scenarios[i],readers[i])));
  const bases=await verify('reading-basis',items.map((t,i)=>basisCase(t,scenarios[i].criterion)));
  const inputs=items.map((item,i)=>({item,criterion:scenarios[i].criterion,challenge:scenarios[i],
    reader:readers[i],check:checks[i],basis:bases[i]}));
  const trials=await tryTransferRepairs(inputs,call);
  // Hold the reading, grade and source lookup fixed. Only the composition of
  // the follow-up batch changes. These probes do not feed production decisions.
  const solo=new Map();
  for(const input of inputs.filter(needsTransferCheck)){
    const one=(stage,cases,validate)=>invoke('solo-'+input.item.id+'-'+stage,atlasMessages(stage,{profile,cases}),validate);
    const [trial]=await tryTransferRepairs([input],one);
    solo.set(input.item.id,{trial,result:transferSignal(input.item,input.check,input.basis,trial)});
  }
  return inputs.map(({item,reader,check,basis},i)=>{
    const trial=trials.find(t=>t.id===item.id);
    return {...scenarios[i],id:item.id,reader,check,basis,eligible:needsTransferCheck(inputs[i]),trial,
      result:transferSignal(item,check,basis,trial),solo:solo.get(item.id)};
  });
}

export async function reviewReasoning(invoke,profile,rows){
  const pending=rows.filter(t=>t.result.status==='unverified');
  if(!pending.length)return;
  const goal='从例子中学会判断操作的效果和适用条件。';
  const topics=pending.map(t=>({id:t.id,title:t.title,question:t.criterion,gain:t.criterion,queries:[t.title],urls:[],
    teaching:{approach:'mechanism',startingPoint:profile.background,mustExplain:[t.start,t.criterion],example:t.paragraphs[0],furtherQuestions:[]}}));
  const plan=validateAtlasPlan({title:goal,scope:goal,excluded:[],areas:[{id:'A1',title:'工程判断',question:goal,contribution:goal,topics}]},true);
  const block=text=>({text,basis:'illustration',evidence:[]});
  const area=validateAtlasArea(plan,'A1',[],{areaId:'A1',lead:[block(goal)],
    topics:pending.map(t=>({id:t.id,summary:t.paragraphs.map(block),details:[]}))});
  const reviewTargets=pending.map((t,i)=>({target:'topic',id:t.id,question:t.criterion,teaching:topics[i].teaching,
    challenge:{criterion:1,question:t.question,expected:t.expected},reading:t.result,content:{summary:area.topics[i].summary,details:[]}}));
  const scope=topics.map(t=>'topic/'+t.id);
  const job={writingPolicy,plan,areas:{A1:area},readings:Object.fromEntries(pending.map(t=>[t.id,{result:t.result}])),
    challenges:Object.fromEntries(reviewTargets.map(t=>[t.id,t.challenge]))};
  const messages=atlasMessages('review',{goal,profile,plan,writingPolicy,sources:[],reviewTargets,scope});
  if(rows.some(t=>messages[1].content.includes(t.question)||messages[1].content.includes(t.expected)))
    throw new Error('独立复读材料进入了编辑请求');
  return invoke('reason-review',messages,raw=>validateAtlasReview(job,raw,scope));
}
