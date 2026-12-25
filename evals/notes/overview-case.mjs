// Original Chinese paraphrases for an open, repeatable editorial check.
// The fixture is deliberately uneven. The strongest controls and measurement
// definitions occur inside long sections, not at fixed paragraph intervals.
import { paragraph } from '../../shared/document.mjs';

export const source = 'https://arxiv.org/html/2602.07729v1';
export const paperTitle = 'Do We Need Adam? Surprisingly Strong and Sparse Reinforcement Learning with SGD in LLMs';
const sections = [
  ['Abstract', [
    '论文的标题直接抛出两个判断。大模型在强化学习时也许可以不用 AdamW，更省内存的随机梯度下降（SGD）还表现出稀疏的参数更新。摘要先提出问题，再把分析、假说和实验串联起来。',
  ]],
  ['1 Introduction', [
    '预训练和监督微调（SFT）都需要预测下一个词。可验证奖励强化学习（RLVR）则让模型生成答案，再根据答案能否通过检验给奖励。策略变了，接下来采到的回答也跟着变。',
    'AdamW 为每个参数维护两份额外状态。朴素 SGD 无须保存这些历史统计量，因此能省下优化器状态所占的显存。',
  ]],
  ['2 Background', [
    'AdamW 用历史梯度的移动平均决定更新方向，还根据每个参数过去梯度的平方来缩放步长。带动量 SGD 只保留前者，RMSProp 只保留后者，朴素 SGD 两者都去掉。这是方法上的近似拆分，忽略权重衰减等差异。',
  ]],
  ['3 Analysis', [
    '作者想弄清两份状态各自带来了什么。',
    '历史动量和当步梯度的余弦相似度，在这组 SFT 观测中为 0.997，在强化学习中约为 -0.007，接近零。随策略变化而改变的采样分布，可能让过去积累的方向不再适合当下。',
    '比较二阶矩的平方根，RLVR 的分布比 SFT 更集中。作者据此猜想，逐参数调整学习率的收益也会减小。观测本身不能证明去掉两者仍能学好。',
  ]],
  ['4 Experiments', [
    '这里考察的是已经预训练好的语言模型，比较不同优化器用于后训练的表现。',
    '在 GRPO 的数学任务上，作者评测 Qwen3 和 Llama 模型。SGD 与 AdamW 整体表现接近，单项各有胜负。Qwen3-1.7B 在代码任务上用 SGD 表现更好。',
    '实验中 SGD 需要比 AdamW 大得多的学习率，不能照搬 AdamW 的超参数。',
  ]],
  ['5 Update sparsity', [
    '成绩接近不意味着模型权重发生了同样的变化。',
    '全参数微调允许所有权重参与训练。这里比较的是训练结束和训练开始时同一参数的差值，以 10⁻⁵ 为阈值统计有多少参数发生可测的净变化。该口径不统计每一步有多少非零梯度，也不能直接换算为训练计算量的节省。',
    '例如，在 Qwen3-8B 的一组 GRPO 实验中，训练前后净变化超过阈值的参数占比，SGD 约为 0.01%，AdamW 约为 10%。这是一组对照的结果，不是对所有模型和训练时长的上限。',
    'SGD 加动量后更新依然很稀疏，采用逐参数缩放的 RMSProp 则更接近 AdamW。这个对照把差异更多地指向了逐参数缩放。',
    '另一个观察是更新矩阵的有效秩也更低。',
  ]],
  ['6 Validation', [
    '换用 PPO，双方成绩依旧接近。延长训练后，SGD 的更新仍然更稀疏，但变化比例会随设置改变。',
  ]],
  ['7 Discussion', [
    '有限精度下，极小的梯度步加到权重上，舍入后可能仍是旧值。作者推测，逐参数缩放会把一部分原本被舍入抹掉的小步放大。这是可能的解释，尚未被确认为唯一原因。',
  ]],
  ['References',['此处不作为证据。']],
];

export function overviewCase() {
  const original = '这里用公开论文的中文转述代替原文。作者考察可验证奖励强化学习能否改用朴素 SGD。实验显示 SGD 可与 AdamW 竞争，有时更好，参数变化还十分稀疏。';
  return {
    id:'overview-public-example', activeNotebookId:'adaptive', revision:1, intent:'看懂这篇文章',
    preparation:{status:'complete', settings:{mode:'adaptive'}},
    pages: sections.map(([name],i)=>({number:i+1,text:i ? name : paperTitle+'\nSagnik Mukherjee et al.\nAbstract\n'+original})),
    chapters:sections.map(([title,texts],i)=>({
      id:'c'+i, title, sourcePages:[i+1], status:'ready',
      content:{type:'doc',content:texts.map(s=>paragraph(s,{sourcePages:[i+1]}))},
    })),
  };
}
