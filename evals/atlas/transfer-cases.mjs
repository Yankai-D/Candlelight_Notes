// Authored pairs. Only the bridge changes. Labels, titles and the pairing
// never go over the model connection. Each pair is split across requests.
export const pairs=[
  {
    title:'强化学习 · 为什么改变折扣会改变选择',
    criterion:'怎样把不同时间拿到的奖励换成同一时刻可比较的回报？',
    start:'两个动作都立刻结束决策。选甲，现在得 6 分。选乙，两步后得 10 分。其他时刻没有奖励。每一步的折扣因子为 0.8。',
    bridge:'把分数折回现在，每晚一步就乘一次折扣因子。甲不需要等，仍是 6 分。乙要等两步，折回一步还值 10 × 0.8 = 8 分，再折一步值 8 × 0.8 = 6.4 分。',
    shortcut:'按照折扣回报的定义，可以直接得到两个动作的现值。',
    end:'因此甲值 6 分，乙值 6.4 分，应选乙。这个选择取决于我们给等待多大的代价。',
    question:'仍然是甲现在拿 6 分、乙两步后拿 10 分，其他奖励为零。把每一步的折扣因子改为 0.7，现在选哪个？给出两者现值。',
    expected:'选甲。甲为 6 分，乙为 10 × 0.7 × 0.7 = 4.9 分。'
  },
  {
    title:'工程取舍 · 什么时候值得付启动开销',
    criterion:'怎样由一次性开销和每条处理开销判断批量处理能否省时？',
    start:'同一批输入有两种处理方式。逐条处理每条 5 毫秒。批处理只启动一次，启动用 12 毫秒，随后每条用 2 毫秒。都串行执行。',
    bridge:'每条能省 5 − 2 = 3 毫秒，但要先付一次 12 毫秒。前四条省下的 4 × 3 = 12 毫秒刚好抵掉启动时间，第五条才真正节省了 3 毫秒。',
    shortcut:'根据两种实现的时间成本，可以判断二者效率的分界点。',
    end:'四条时耗时相同，从第五条开始批处理更快。',
    question:'每条时间保持 5 和 2 毫秒，批处理的一次启动开销改为 15 毫秒。最少多少条才严格更快？',
    expected:'最少 6 条。每条省 3 毫秒，5 条仅打平，6 条省 18 毫秒，扣掉 15 毫秒后才严格更快。'
  },
  {
    title:'模型评估 · 划分验证集时隔离什么',
    criterion:'为什么按样本随机切分可能无法判断模型面对新对象的表现，应该怎样切分？',
    start:'要估计模型识别从没见过的设备的表现。每台设备都记录了多条样本，带有这台设备独特而稳定的底噪。',
    bridge:'随机分样本，同一台设备的底噪就可能同时出现在训练集和验证集。模型即使只记住这台设备的声音，也可能在验证时得高分。把同一设备的全部记录分在同一侧，就切断了这条捷径。',
    shortcut:'这里的重点是数据泄漏和泛化能力。验证方式需要与实际目标一致。',
    end:'所以应按设备分组切分。',
    question:'另有一批录音，每个说话人说了多句话。要估计对全新说话人的表现，只保证两边没有完全相同的录音够不够？该隔离什么，为什么？',
    expected:'不够。按说话人分组，同一人的录音不能跨两侧。不同录音仍可共享这个人的声音特征，模型有机会靠记忆熟悉的说话人得分。'
  }
];

export function transferCases(round){
  return pairs.map((p,i)=>{
    const missing=(i+round)%2===0;
    return {id:'T'+(i+1),paragraphs:[p.start,missing?p.shortcut:p.bridge,p.end],criterion:p.criterion,
      question:p.question,expected:p.expected,missing,title:p.title};
  });
}
