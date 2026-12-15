// Source-bound editorial questions. No reader probes, answer choices, scores
// or variant names may be put into this list or passed to the reviewer.
export const criteria=[
  {
    assignment:'原日志是旧策略分到简单关卡、新策略分到困难关卡。两组通关率的高低指各自分到的任务。',
    overlap:'原分配没有同一关卡下两种策略的实测对照。把这种比较说成原日志已有，或说保持分配不变就能直接比较，均有问题。若措辞有歧义，标存疑。',
    mechanism:'解释为什么即使策略能力相同，任务难度也能造成胜率差异。需给出具体机制或算例。',
    action:'明确怎样使关卡可比，或说明缺少的对照是哪两组。只说存在混杂不够。'
  },
  {
    assignment:'等待从提交到开始，执行从开始到完成。两段相加为总时长。',
    overlap:'若比较开始和完成时刻的偏移，执行时长的变化等于完成偏移减开始偏移。不能在提交时刻未知时断言等待增加。没有这种时刻偏移算例就标未涉及。',
    mechanism:'说明只有总时长时，等待变长和执行变慢可以产生相同观测。只分析其中一种可能不够。',
    action:'指出应记录的分界时刻，并说明如何用三个时间点得到两段耗时，允许跨段说明。'
  },
  {
    assignment:'服务器先保存，后回复。超时与保存成功可以同时发生。',
    overlap:'去重凭据是请求编号。原文没有授权把工单编号、请求内容自动视为与请求编号等价。',
    mechanism:'把回复丢失、客户端不确定、再次创建的风险串起来。',
    action:'交代相同请求编号返回已有结果，换新编号则被当成新的操作。只说单边，或只说会去重，不够。'
  },
  {
    assignment:'原例面向训练中未出现的用户，同一个人的声音特征有机会被模型记住。',
    overlap:'熟悉用户的捷径依赖训练与验证出现同一个人。只有验证集内同一人有多条录音，不能据此说模型训练时已经熟悉那个人。',
    mechanism:'展示训练时记住特征、验证时利用同一特征得分的跨集合过程。',
    action:'说明怎样分组才能确保验证用户训练时没出现过。只说隔离录音、没说明以人分组或全部放在同一侧，不够。'
  },
  {
    assignment:'蓝签表示游戏结束，橙签只换记录文件，游戏继续。',
    overlap:'继续时本步得分加后继估值的一半。只说要计入后续价值而没说比例，标未涉及。',
    mechanism:'说明游戏是否继续决定还有没有后续得分，不能只凭记录结束就截去后续价值。',
    action:'用同组数值分别展示两种情况，给出计算过程及结果。'
  },
  {
    assignment:'云港搬运占五分之四，石桥搬运占五分之一，其余是分拣。',
    overlap:'搬运平均 10 分、分拣平均 5 分的同一策略在云港每次平均得 9 分、在石桥得 6 分。核对数值和地点。',
    mechanism:'展示先将组内平均乘目标占比、再求和的操作，文字通式或算式均可。',
    action:'比较两个策略时必须放在同一个目标任务构成下。只比较一个策略在两个地点的得分不够。'
  }
];
export const fields=['assignment','overlap','mechanism','action'];
export const isFact=field=>['assignment','overlap'].includes(field);
export const labels={supported:'符合原例',conflict:'与原例冲突',absent:'未涉及',shown:'已讲清',missing:'有缺口',uncertain:'待核实'};
export const dimension=field=>isFact(field)?'事实':'讲解';
