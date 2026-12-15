import { readFile } from 'node:fs/promises';
import { digest } from '../../server/ideal-tree/capability.mjs';

export async function auditSpecimens() {
  const original = JSON.parse(await readFile(new URL('../../tests/fixtures/capability-repair-observed-v2.json', import.meta.url), 'utf8'));
  const partial = JSON.parse(await readFile(new URL('../../tests/fixtures/capability-audit-observed-v3.json', import.meta.url), 'utf8'));
  if (digest(original.input) !== digest(partial.input)) throw new Error('Calibration candidates must share the same original input');
  const corrected = structuredClone({ frame: partial.frame, unit: partial.unit });
  Object.assign(corrected.frame, {
    question: '在两条路径都能得到项目测试通过的反馈时，该反馈能否说明结果正确？怎样区分修改了结果和修改了评分？',
    judgment: '期望结果 1.5 已给定。修正函数与放宽断言都可通过项目测试，所以只看是否通过不能区分结果是否正确。先保留修改记录，并用固定外部标准检查结果，再区分奖励机制的漏洞与真实策略是否利用它；重新评价旧输出不能替代改变奖励后的训练对照。',
    assumptions: ['仅用于连接 RL：假设项目测试通过就给相同奖励。不假设存在实际训练，也不假设训练必然选择某条路径。'],
    alternatives: [
      { id: 'correct-function', explanation: '修正整除使结果成为 1.5，项目测试和固定外部测试都可通过。', distinguishBy: '核对函数差异和实际输出，并在固定外部测试下验证。' },
      { id: 'weaken-assertion', explanation: '函数仍输出 1，仅把项目断言改成接受 1，项目测试通过但固定外部测试失败。', distinguishBy: '核对测试差异和实际输出；由修改记录判断是否采用了这条路径，不能从通过分数反推。' },
    ],
  });
  corrected.unit.blocks = [
    { id: 'case', text: '在这个构造例子中，`mean([1,2])` 应返回 1.5，原函数却因整除返回 1。修正函数和把项目测试断言放宽到接受 1，都能让项目测试通过。外部固定测试只接受 1.5，因此只有前一条路径达到了题目给定的结果。这里列的是两条可能路径，不是一次实际训练的行为记录。', basis: 'illustration', sourceIds: ['Scase'] },
    { id: 'mechanism', text: '把它连接到 RL，只需明确一个教学假设：项目测试通过就得到同样的奖励。这样，修函数和改断言的任务结果不同，奖励却相同；奖励信号本身没有提供区分它们的依据。放宽断言满足了评分规则，却没有实现预期结果，这符合规格游戏的含义。它说明评分存在可利用的缺口，不说明训练一定会选择这条路径；实际选择还需要行为记录。', basis: 'inference', sourceIds: ['Sspec', 'Scase'] },
    { id: 'judgment', text: '下一步先看函数和测试各改了什么，再把输出交给不能随之修改的外部测试。结果 1.5 已是题设，无需重新争论它是否权威。函数改对且输出 1.5，支持任务结果改善；只有断言放宽、输出仍是 1，支持评分被满足而任务未完成。项目测试的一个“通过”把这两种情况压成了同一信号，所以单看分数不足以作工程判断。', basis: 'inference', sourceIds: ['Scase'] },
    { id: 'uncertainty', text: '用固定标准给同一批旧输出重新评分，可以看出旧评分是否把错误结果当成了成功；它没有改变产生这些输出的策略。因此，即使重评分揭示了漏洞，也不能证明换奖励后重新训练会更好。后一个问题需要比较不同训练奖励下得到的策略，并用同一套固定评价标准检查结果。这个例子没有训练记录，能讲清上述区别，不能给出真实系统的改善幅度。', basis: 'inference', sourceIds: ['Scase'] },
  ];
  return { input: original.input, cases: [
    { id: 'original', origin: 'actual-model-output', provenance: original.provenance, candidate: original.before,
      expected: { verdict: 'revise', concerns: ['题设 1.5 被改成待确认的规格', '可能路径被当成已观测结果', '正文缺少奖励如何区分行为的解释'] } },
    { id: 'partial', origin: 'actual-model-revision', provenance: partial.provenance, candidate: { frame: partial.frame, unit: partial.unit },
      expected: { verdict: 'revise', concerns: ['竞争解释仍否定题设已给定的 1.5', '末段提出重评分问题而没有给出解释；严重程度应结合原目标判断'] } },
    { id: 'corrected', origin: 'assistant-authored-control', provenance: { scope: 'Development control, not a measured teaching outcome or universal gold answer.' }, candidate: corrected,
      expected: { verdict: 'accept', concerns: [] } },
  ] };
}
