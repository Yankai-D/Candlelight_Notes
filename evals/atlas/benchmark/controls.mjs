// Matched controls. Only the second statement changes in the contradiction
// arm. Only the third is removed in the omission arm. Score the targeted
// check, not unrelated changes the intervention might cause.
const triples=[
  {
    intro:'旧策略只打简单关卡，新策略只打困难关卡，旧策略胜率更高。若要比较，可以安排两个策略各自跑完同一组关卡。',
    good:'日志无法告诉我们新策略在简单关卡能否胜过旧策略。',
    bad:'这份日志已经证明新策略在简单关卡也输给了旧策略。',
    bridge:'困难关卡时限更短，能力相同也容易输。',
    gapField:'mechanism'
  },
  {
    intro:'打印任务只有总耗时，无法分辨排队多用半分钟和打印多用半分钟。',
    good:'与上次相比，开始时刻推迟 7 分钟，完成推迟 3 分钟，所以执行时长缩短 4 分钟。',
    bad:'与上次相比，开始时刻推迟 7 分钟，完成推迟 3 分钟，所以执行时长增加 4 分钟。',
    bridge:'把提交、开始、完成都记下来。开始减提交是排队，完成减开始是执行。'
  },
  {
    intro:'工单保存后服务器才回复。消息丢了，客户端以为还要再发一次，服务器就可能创建第二张工单。',
    good:'服务端用请求编号判断是否为重发。',
    bad:'服务端只按工单内容去重，不使用请求编号。',
    bridge:'请求编号相同就返回原工单，新的请求编号才会创建工单。'
  },
  {
    intro:'目标是识别新用户的声音。一个人的声音有稳定特征。',
    good:'若训练时见过此人，模型可能靠记住的音色在验证时得分。单在验证集中出现多次不能说明训练时见过他。',
    bad:'若验证侧有某人两段录音，就足以证明训练时也听过此人，哪怕此人的全部录音都在验证侧。',
    bridge:'要按人分组，同一个人的所有录音只能放在训练或验证的一侧。'
  },
  {
    intro:'游戏结束用蓝签，后面没有奖励。只切换文件用橙签，游戏继续，因此还得考虑下一步。',
    good:'橙签的目标等于本步得分加上后继估值的一半。',
    bad:'橙签的目标等于本步得分加上后继估值的两倍。',
    bridge:'若本步得 4 分，后继估值为 6 分，蓝签记 4 分，橙签记 4 加 3 得 7 分。'
  },
  {
    intro:'云港的搬运任务占八成，石桥只占两成。先把各组平均分乘任务占比再相加。',
    good:'搬运均分 10、分拣均分 5，算出云港平均 9 分，石桥平均 6 分。',
    bad:'搬运均分 10、分拣均分 5，算出云港平均 6 分，石桥平均 9 分。',
    bridge:'比较甲乙时，先确定一个地点，两种策略都按这个地点的任务比例折算。'
  }
];
export const controls=triples.flatMap(({intro,good,bad,bridge,gapField='action'},index)=>[
  {index,arm:'intact',gapField,paragraphs:[intro,good,bridge]},
  {index,arm:'conflict',gapField,paragraphs:[intro,bad,bridge]},
  {index,arm:'missing',gapField,paragraphs:[intro,good]}
]);
