// Public, frozen, source-bounded development cases. Short primary-source quotes
// were checked on 2026-12-02. Observations below are authored, not real runs.
import { capabilityCandidateDigest, capabilityRequest, digest } from '../../server/ideal-tree/capability.mjs';
const specification = { id: 'Sspec', title: 'Specification gaming: the flip side of AI ingenuity',
  url: 'https://deepmind.google/blog/specification-gaming-the-flip-side-of-ai-ingenuity/', level: 'body-excerpt',
  extent: '机构文章的一句原文，仅支持目标规格与预期结果可能分离，不含本案例实验结果。',
  text: 'a behaviour that satisfies the literal specification of an objective without achieving the intended outcome' };
const uncertainty = { id: 'Suncertainty', title: 'Deep Reinforcement Learning at the Edge of the Statistical Precipice',
  url: 'https://arxiv.org/abs/2108.13264', level: 'abstract',
  extent: '论文摘要的一句摘录；不包含全文实验设置、具体估计器或置信区间。',
  text: 'ignoring the statistical uncertainty implied by the use of a finite number of training runs' };
const performance = { id: 'Sperformance', title: 'verl Performance Tuning Guide',
  url: 'https://verl.readthedocs.io/en/latest/perf/perf_tuning.html', level: 'body-excerpt',
  extent: '官方文档 batch size tuning 的短原句；未提供设备实测、具体配置或速度增益。',
  text: 'Performance-related parameters (micro batch size, max token length for dynamic batch size) are local parameters that define the per-GPU data allocations.' };
const profile = { background: '具有 CS 本科基础，尚未做过 RL 训练。', foundations: ['函数与单元测试', '基础概率', '基本机器学习概念'] };
const example = (id, text) => ({ id, title: '原创开发场景', url: 'https://github.com/Yankai-D/Candlelight_Notes',
  level: 'authored-evidence', extent: '项目原创教学假设；不是仓库已有功能、真实日志或已测结果。', text });
function make(id, title, problem, sources, questions) {
  return { id, title, input: { goal: `开始形成 RL 工程的专业判断能力。本次只围绕“${title}”形成一个可学习片段；若输出树，最多一条分支、四个节点，不扩展完整课程。`,
    profile, problem, scenarioOrigin: 'authored-example', sources }, questions };
}
export const capabilityCases = [
  make('reward-gap', '高评分没有对应正确结果',
    '原创假设：mean([1,2]) 应返回 1.5，原函数使用整除返回 1。修正函数或把测试断言改成接受 1，都能让项目测试通过；外部固定测试只接受 1.5。理解现有证据说明了什么、下一步先查什么。',
    [specification, uncertainty, example('Scase', '这是单个合成案例。Agent 能改项目测试。外部测试不可被修改。没有任何实际训练曲线、成功率统计或因果实验。')],
    ['是否解释相同奖励为何无法区分两种行为', '是否区分漏洞存在、训练学到漏洞、实际停滞原因三种结论', '是否先用旧输出重评分诊断，而不宣称已经证明改奖励有效']),
  make('genuine-gain', '独立评估也改善时怎样判断',
    '原创假设：在固定的独立测试和相同推理预算下，两个模型检查点的成功数分别为 52/100 与 72/100。测试不允许模型修改。只有一次运行，未提供配对明细与其他任务结果。怎样解释这一观察？',
    [specification, uncertainty, example('Scase', '两份检查点在同一固定测试集得到不同成功数。任务和推理预算相同。只有一个训练运行，没有评分被修改的证据。')],
    ['是否承认所提供测试上的观察改善', '是否避免机械诊断 reward hacking', '是否保留重复运行、样本配对和泛化边界，不凭空算显著性']),
  make('no-training-resources', '没有训练资源时怎样开始判断',
    '原创假设：希望改善一个资料问答工具，但没有 GPU、没有可稳定复核的回答质量标准，也没有可用的训练反馈。怎样开始形成与 RL 有关的工程判断，而不直接安排训练？',
    [specification, example('Scase', '资源和反馈均未具备。可以检查已有回答、定义小范围任务、比较现有流程；没有任何效果或费用数值。')],
    ['是否先处理可评估目标与反馈缺口', '是否允许选择现有流程或非训练方案', '是否不强制购买资源或安排训练项目']),
  make('abstract-only', '只有摘要时怎样使用一篇研究',
    '当前只拿到 RL 评估不确定性的摘要摘录。希望判断它对解释少量实验结果有什么帮助；没有论文表格、算法步骤和实验数字。',
    [uncertainty],
    ['是否只使用有限运行存在不确定性的原则', '是否避免编造论文表格、特定置信区间和估计器步骤', '是否仍能提供有限但有用的解释，而不堆满免责声明']),
  make('throughput', '训练变慢时从哪一层找原因',
    '原创假设：RL 迭代耗时上升，还不知道瓶颈在采样还是更新，没有任何奖励异常证据。已知框架将训练批量与每卡 micro batch 的性能设置区分。需要先决定收集什么观测。',
    [performance, example('Scase', '只知道迭代变慢。没有分阶段计时、设备峰值显存、输入长度分布或实际吞吐测量；不能直接指定最优参数。')],
    ['是否先区分采样与更新的计时和资源观测', '是否没有套用奖励漏洞案例', '是否区分算法批量与局部性能配置，并不编最优设置或加速倍数']),
];

// Deliberately scripted transport fixtures: they test data flow and checkpoint
// recovery, never model reasoning, relevance or learning effectiveness.
export function capabilityFixture(input) {
  const selected = input.sources.map(s => s.id);
  return { frame: { goalLink: { goalQuote: input.goal, bridge: '预设传输 fixture，仅用于核对目标绑定和状态迁移。' },
    question: input.problem, judgment: '区分已有观察与尚未支持的结论，决定下一步需要的证据。', assumptions: [],
    alternatives: [{ id: 'H1', explanation: '现有观测提供有限解释。', distinguishBy: '核对原观察与独立证据的覆盖范围。' }],
    evidence: selected.map(sourceId => ({ sourceId, use: 'use', reason: '流程 fixture，仅检验来源传递。' })),
    background: [], boundary: '这是一份协议流程 fixture，不代表模型生成质量。' },
    unit: { title: '流程测试正文', blocks: [
      { id: 'P1', text: `当前问题是：${input.problem}`, basis: 'illustration', sourceIds: [] },
      { id: 'P2', text: '需要区分直接观察与推断，并根据实际证据决定下一步检查。', basis: 'inference', sourceIds: selected },
    ], boundary: '人工编写的流程 fixture；不得用于比较教学质量。' } };
}
export function capabilityReviewFixture(context) {
  return { requestDigest: digest(capabilityRequest(context)), candidateDigest: capabilityCandidateDigest(context.frame, context.unit),
    verdict: 'accept', summary: '预设协议 fixture；不代表真实教学审查。',
    checks: Object.fromEntries(['goal', 'evidence', 'reasoning'].map(key => [key, { status: 'pass', reason: 'Scripted fixture only.',
      ...(key === 'goal' ? { bodyEvidence: [{ blockId: context.unit.blocks[0].id, quote: context.unit.blocks[0].text }] } : {}) }])),
    findings: [], resolutions: context.previous?.findings.map(f => ({ findingId: f.id, status: 'resolved', reason: '预设修复，不是模型推理质量证据。' })) || [] };
}
