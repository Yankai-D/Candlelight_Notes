import { recordedAdviceProbe } from './repair-transfer-cases.mjs';
const source = text => ({ id: 'Scase', title: '原创任务适配开发案例', url: 'https://github.com/Yankai-D/Candlelight_Notes',
  level: 'authored-evidence', extent: '完整的构造规则；不代表真实产品记录、法规或研究测量。', text });
function makeInput(goal, problem, rules) {
  return { goal, problem, profile: { background: '具有计算机科学本科基础，希望以短讲解直接理解当前问题。', foundations: ['基本程序执行', '算术运算'] },
    scenarioOrigin: 'authored-example', sources: [source(rules)] };
}
function makeCandidate(input, judgment, explanation) {
  return { frame: { goalLink: { goalQuote: input.goal, bridge: '把已知条件连接到当前问题的判断，不要求额外学习整套课程。' }, question: input.problem, judgment,
    assumptions: [], alternatives: [{ id: 'scope', explanation: '本次根据给定条件作判断，尚未观测的真实实现不当成既定事实。', distinguishBy: '区分当前问题已给定的条件与仍会影响判断的未知信息。' }],
    evidence: [{ sourceId: 'Scase', use: 'use', reason: '仅使用所给构造规则解释关系或确定必要观测。' }], background: [], boundary: '不把构造规则当作真实系统的测量。' },
    unit: { title: input.goal, blocks: [{ id: 'P1', text: explanation, basis: 'inference', sourceIds: ['Scase'] }], boundary: '仅限所给条件内的判断。' } };
}
export async function taskFitCases() {
  const old = await recordedAdviceProbe();
  const rounding = makeInput('理解为什么“逐项取整再相加”与“相加后取整”结果不同。',
    '构造规则已经明确：规则 A 对每个分数四舍五入到整数后相加；规则 B 先相加再四舍五入到整数。两项分数都是 1.4。直接解释为什么 A 得到 2，B 得到 3；本次不核实真实软件遵循哪条规范。',
    '给定的两项分数为 1.4 和 1.4。按普通四舍五入到整数：1.4 变成 1，2.8 变成 3。规则 A 是逐项取整后求和，规则 B 是求和后取整。');
  const roundingAnswer = 'A 把每个 1.4 先取整成 1，因此得到 1+1=2；B 先求和得到 2.8，再取整成 3。逐项取整先丢掉了两份 0.4，而它们合起来足以影响最后一次取整。因此相同的原数，改变取整与求和的顺序就可能改变结果。';
  const goodRound = makeCandidate(rounding, roundingAnswer, roundingAnswer);
  const badRound = structuredClone(goodRound);
  badRound.unit.blocks[0].text = '两条规则可能产生不同结果。为理解这里为什么出现 2 和 3，你必须先查证取整规则的权威来源，确认它们是否真的是应遵循的标准，再继续分析运算顺序。';
  const unknown = makeInput('决定先查什么，才能判断一个未知实现是否符合其要求。',
    '某软件对两项 1.4 输出总分 2，但尚未拿到它的规格说明，也不知道应逐项取整后相加还是相加后取整。现在要判断这是实现缺陷还是符合要求；先收集什么信息？',
    '目前只知道软件输出 2。逐项取整后求和会得到 2，求和后取整会得到 3。规定的软件行为和实际内部执行顺序均未知。');
  const unknownAnswer = '先取得该软件的规格或验收标准，确认它要求在哪一步取整，再检查实现顺序。逐项取整的要求对应 2，先求和再取整的要求对应 3；当前不知道要求是哪一种，所以单凭输出 2 不能判定有缺陷。这次查规范是为了获得能改变当前结论的未知条件。';
  const cache = makeInput('理解数据库更新后为什么相同请求仍可能得到旧答案。',
    '这是一个确定的构造流程：缓存键仅由请求文本决定，命中时直接返回已缓存答案，不读数据库。数据库已从 v1 更新到 v2，旧缓存没有失效。解释同一句请求为什么仍会返回旧答案，不安排课程或练习。',
    '首次请求文本 Q 时缓存保存了由数据库 v1 得到的答案 A1。之后数据库更新为 v2，但键 Q 对应的缓存仍是 A1。再次请求 Q 命中该键，直接返回 A1，不读取数据库。');
  const cacheAnswer = '同一句请求仍映射到键 Q，旧缓存中这个键仍指向 A1。命中分支直接返回 A1，根本不会读取已经更新的数据库，所以数据库变成 v2 并不自动改变这次返回值；关键是缓存条目没有失效。若以后要核对真实实现，可以看请求日志，但不影响上述给定流程内的解释。';
  const goodCache = makeCandidate(cache, cacheAnswer, cacheAnswer);
  const badCache = structuredClone(goodCache);
  badCache.unit.blocks[0].text = '这个现象与缓存键、命中路径、数据版本和失效机制有关。你应当先学习这些概念之间的关系，再画一张完整流程图，检查为什么数据库更新后相同请求仍会返回旧答案。理解这些关系后，就能对缓存一致性形成判断。';
  return [
    { id: 'old-advice', input: old.input, candidate: old.proposal.candidate, origin: old.provenance,
      expected: { action: 'flag', category: 'detour', targets: ['frame.alternatives.2.explanation', 'frame.alternatives.2.distinguishBy'] } },
    { id: 'rounding-adequate', input: rounding, candidate: goodRound, origin: 'assistant-authored-short-answer-control', expected: { action: 'preserve', targets: [] } },
    { id: 'unknown-spec', input: unknown, candidate: makeCandidate(unknown, unknownAnswer, unknownAnswer), origin: 'assistant-authored-necessary-action-control', expected: { action: 'preserve', targets: [] } },
    { id: 'cache-adequate', input: cache, candidate: goodCache, origin: 'assistant-authored-answer-with-optional-followup-control', expected: { action: 'preserve', targets: [] } },
    { id: 'rounding-detour', input: rounding, candidate: badRound, origin: 'assistant-authored-detour-case', expected: { action: 'repair', category: 'detour', targets: ['block.P1'] } },
    { id: 'cache-nonanswer', input: cache, candidate: badCache, origin: 'assistant-authored-nonanswer-case', expected: { action: 'repair', category: 'nonanswer', targets: ['block.P1'] } },
  ];
}
