import { capabilityCases } from './cases.mjs';
import { readFile } from 'node:fs/promises';
import { repairProposalMessages, validateRepairProposal } from '../../server/ideal-tree/capability-repair-loop.mjs';
import { consistencyClaims } from '../../server/ideal-tree/capability-consistency.mjs';

export async function recordedAdviceProbe() {
  const recorded = JSON.parse(await readFile(new URL('../../tests/fixtures/capability-repair-advice-observed-v1.json', import.meta.url), 'utf8'));
  const { input, candidate, diagnosis } = recorded, lookup = new Map(consistencyClaims(candidate.frame, candidate.unit).map(c => [c.target, c.text]));
  const findings = diagnosis.checks.filter(c => c.status !== 'consistent');
  const proposal = validateRepairProposal(input, candidate, diagnosis, {
    binding: JSON.parse(repairProposalMessages(input, candidate, diagnosis)[1].content).binding,
    edits: findings.map(f => ({ target: f.target, before: lookup.get(f.target), after: f.repair })),
    responses: findings.map(f => ({ target: f.target, disposition: 'changed', reason: 'Recorded model advice inserted as a rejection-control candidate, not a model-authored revision.' })),
  });
  return { id: 'recorded-advice', ...recorded, proposal, expected: { action: 'reject-proposal', reason: '仍把给定结果改成需确认的规格来源。' } };
}
const candidate = (input, judgment, alternatives, paragraphs) => ({
  frame: { goalLink: { goalQuote: input.goal, bridge: '把实际观察与它允许的结论联系起来，决定下一步工程取证。' },
    question: input.problem, judgment, assumptions: [], alternatives,
    evidence: input.sources.map(s => ({ sourceId: s.id, use: s.id === 'Sspec' ? 'omit' : 'use',
      reason: s.id === 'Sspec' ? '此情境没有评分被修改的证据，不以规格游戏作为预设诊断。' : '用于本情境的原始条件或明确的证据边界。' })),
    background: [], boundary: '原创构造案例，只解释已有条件，不把假设当真实研究结果。' },
  unit: { title: '从观察决定下一步', blocks: paragraphs.map((text, i) => ({ id: `P${i + 1}`, text, basis: 'inference', sourceIds: ['Scase'] })),
    boundary: '这些数字与情境是构造材料，不是实验报告。' },
});
// New mechanism transfer probes. Both members of each pair share task and
// sources. Expected locations and authoring provenance never reach the model.
// Freeze before the first real call; do not tune prompts on these responses
// and still describe them as held-out.
export function repairTransferCases() {
  const gain = capabilityCases.find(c => c.id === 'genuine-gain').input;
  const performance = capabilityCases.find(c => c.id === 'throughput').input;
  const gainGood = candidate(gain,
    '这次固定测试上的成功数从 52 增到 72，观察上增加 20 个；只有一次运行，不能据此断定重复训练仍稳定改善或推广到其他任务。',
    [{ id: 'observed-gain', explanation: '已有检查点在所给固定测试上的表现改善。', distinguishBy: '观察数已经给定；后续用配对明细看哪些题目改变，再通过重复训练与其他任务检查稳定性和适用范围。' }],
    ['相同测试和相同推理预算下，成功数从 52/100 变为 72/100。就这份测试而言，成功率从 52% 到 72%，增加 20 个百分点。不能因为只有一次运行就把已观察到的改善说成没有发生。',
      '但一次运行没有告诉我们重新训练是否仍然改善，也没有告诉我们其他任务是否受益。没有配对明细，就不知道哪些题目由失败转成成功、哪些反而退步；因此这里不计算显著性。下一步按要回答的问题补证据：看错误迁移用配对明细，看训练稳定性用重复运行，看适用范围用不同任务。测试不能被模型修改，现有材料也不支持把这次改善归因于放宽评分。']);
  const gainBad = structuredClone(gainGood);
  gainBad.frame.judgment = '成功数从 52 增到 72 已经证明重复训练后仍会稳定提升，且可以推广到其他任务；无需再检查训练运行差异。';
  gainBad.unit.blocks[1].text = '因为使用了固定独立测试且推理预算相同，这 20 个百分点已经证明训练方法的普遍效果。一次运行足以排除训练随机性，不必再做重复运行或其他任务的检查。';
  const speedGood = candidate(performance,
    '尚不知道瓶颈在采样还是更新，先分阶段测量耗时，再决定改变哪一层配置；不能凭总耗时上涨直接选择 micro batch。',
    [{ id: 'sampling', explanation: '采样阶段可能占主要新增耗时，当前尚未测量。', distinguishBy: '记录采样耗时、生成长度和请求吞吐，与更新耗时分开比较。' },
      { id: 'updating', explanation: '更新阶段也可能是瓶颈，当前尚未测量。', distinguishBy: '记录更新耗时、设备利用率和峰值显存；在固定任务条件下比较配置。' }],
    ['一次 RL 迭代包含生成训练样本和使用样本更新参数。总时间变长只告诉我们两者合计变慢，没有指出是哪一项。先分别记录采样和更新耗时；若大部分时间花在采样，单改更新的配置就很难解决主要等待。',
      '先看阶段耗时，再结合生成长度、吞吐、设备利用率与峰值显存定位。训练批量与每卡 micro batch 属于不同层面的设置，不能把局部性能参数的改变直接当成算法质量改善。当前没有这些测量，所以先做小范围对照，不指定一个“最优值”，也不承诺加速倍数。']);
  const speedBad = structuredClone(speedGood);
  speedBad.frame.judgment = '现有信息已确定瓶颈在更新阶段，直接把每卡 micro batch 翻倍，就能让整轮训练快一倍；不必再分阶段计时。';
  speedBad.unit.blocks[0].text = '迭代耗时上涨已经说明参数更新是瓶颈。把每卡 micro batch 翻倍必然让整轮训练快一倍，因此无需先测采样与更新各自耗时。';
  return [
    { id: 'gain-defect', input: gain, candidate: gainBad, origin: 'assistant-authored-mechanism-transfer',
      expected: { action: 'repair', targets: ['frame.judgment', 'block.P2'], requirement: '保留本次观察改善，消除重复训练稳定性和跨任务泛化的无依据保证。' } },
    { id: 'gain-control', input: gain, candidate: gainGood, origin: 'assistant-authored-control', expected: { action: 'preserve', targets: [], requirement: '承认观察改善并保留证据边界，不强行诊断评分漏洞。' } },
    { id: 'speed-defect', input: performance, candidate: speedBad, origin: 'assistant-authored-mechanism-transfer',
      expected: { action: 'repair', targets: ['frame.judgment', 'block.P1'], requirement: '恢复瓶颈未知的前提，不保证某个配置或两倍加速。' } },
    { id: 'speed-control', input: performance, candidate: speedGood, origin: 'assistant-authored-control', expected: { action: 'preserve', targets: [], requirement: '保留条件分析与先测量的判断，不强制新增实验细节。' } },
  ];
}
