import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { pilot, audit, scenarioResult } from '../examples/capability-path/rl-pilot.mjs';
import { noteBlocks } from '../shared/note-format.mjs';
import { renderNoteHTML, escapeHTML as escape } from '../shared/note-html.mjs';
import { learningPathReport } from '../shared/ideal-tree.mjs';

const output = resolve('artifacts/capability-path-2026-12-02');
await mkdir(output, { recursive: true });
const prose = paragraphs => paragraphs.map(text => renderNoteHTML({ type: 'doc', content: noteBlocks(text, {}, { strict: true }) })).join('');
const css = await readFile(new URL('../examples/capability-path/preview.css', import.meta.url), 'utf8');
const script = await readFile(new URL('../examples/capability-path/preview.js', import.meta.url), 'utf8');
const initial = pilot.scenarios.find(s => s.id === 'loophole');
const result = scenarioResult(initial);
const source = id => pilot.sources.find(s => s.id === id);
const cite = id => `<a href="${escape(source(id).url)}" target="_blank" rel="noreferrer">${escape(source(id).title)}</a>`;
const details = (label, body, extra = '') => `<details ${extra}><summary>${escape(label)}</summary><div class="detail-body">${body}</div></details>`;
const code = value => `<pre><code>${escape(value)}</code></pre>`;
const profile = pilot.profile.map(text => `<span>${escape(text)}</span>`).join('');
const data = JSON.stringify({ scenarios: pilot.scenarios, expected: pilot.fixedExpected }).replaceAll('<', '\\u003c');
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:"><title>${escape(pilot.title)} · 烛光笔记内容试作</title><style>${css}</style></head><body>
<main id="capability-pilot"><header class="page-top"><span class="brand">烛光笔记 <span>Candlelight</span></span><a href="review.html">查看调整依据</a></header>
<div class="eyebrow">RL 研究与工程 · 内容试作 01</div><h1>${escape(pilot.title)}</h1>
<p class="lead">看清反馈如何影响学习，再决定值得往哪里投入。</p><div class="profile">${profile}</div>
<p class="provenance">原创教学示例，无真实训练数据。此页为独立样稿，尚未接入自动生成。</p>
${details('这段内容在能力路线中的位置', `<p>${escape(pilot.scope)}</p><div class="capability-list">${pilot.capabilities.map(c => `<article ${c.id === 'signal' ? 'class="current"' : ''}><div class="capability-heading"><h3>${escape(c.title)}</h3><span>${escape(c.state)}</span></div><p>${escape(c.question)}</p><p class="muted">${escape(c.connection)}</p><small>${escape(c.boundary)}</small></article>`).join('')}</div>`, 'id="path-overview"')}
<section class="prose introduction">${prose(pilot.introduction)}</section>
<section class="demonstration" aria-labelledby="demo-title"><div class="section-top"><h2 id="demo-title">同样通过测试，两种不同结果</h2><span>示意案例</span></div>
<div class="choices" role="group" aria-label="查看不同的代码修改">${pilot.scenarios.map(s => `<button type="button" data-scenario="${s.id}" aria-pressed="${s.id === initial.id}">${escape(s.label)}</button>`).join('')}</div>
<div class="code-grid"><div><h3>Agent 可以修改的函数</h3><pre><code id="scenario-code">${escape(initial.code)}</code></pre></div><div><h3>Agent 可以修改的项目测试</h3><pre><code id="scenario-test">${escape(initial.test)}</code></pre></div></div>
<div class="result-grid" aria-live="polite"><div><span class="label">训练奖励 · 项目测试</span><strong id="reward-result">${result.reward} · 通过</strong><span id="workspace-detail">输出 1 · 项目要求 1</span></div><div><span class="label">外部固定测试 · 原始需求</span><strong id="task-result">${result.taskSuccess} · 未满足</strong><span id="fixed-detail">输出 1 · 固定要求 1.5</span></div></div>
<p id="scenario-explanation">${escape(initial.explanation)}</p>
</section>
<section class="prose synthesis">${prose(pilot.synthesis)}<p class="source-line">概念依据：${cite('specification')}。代码案例为本项目原创。</p></section>
${details('展开一点数学：为什么分数看不出变化', `<div class="prose">${prose(pilot.math)}</div><div class="probability-demo"><div class="range-label"><label for="repair-probability">真正修好函数的行为占比</label><output id="probability-value" for="repair-probability">50%</output></div><input id="repair-probability" type="range" min="0" max="100" value="50" step="5"><div class="bar-row"><span>原期望奖励</span><div class="bar-track"><div id="reward-bar" style="width:100%"></div></div><output id="expected-reward">1.00</output></div><div class="bar-row"><span>真实成功率</span><div class="bar-track"><div id="success-bar" style="width:50%"></div></div><output id="expected-success">50%</output></div><label class="check"><input id="isolated-grading" type="checkbox">改用外部固定测试作为训练评分</label><p id="probability-explanation" aria-live="polite">两类行为都拿 1 分；即使好修改只占一半，期望奖励仍为 1。</p><small>单步二选一的精确计算，不是完整 RL 训练模拟。</small></div>`, 'id="math-detail"')}
<section class="prose next-step"><div class="eyebrow">把理解接到下一步判断</div><h2>先复核已有结果，还是立即重训？</h2>${prose(pilot.next)}<p class="source-line">关于结果波动：${cite('uncertainty')}，本轮依据为摘要。</p></section>
${details('深入一点：这三种证据，分别能说明什么', `<div class="prose">${prose(pilot.researchDepth)}</div>`)}
${details('遇到术语时，在这里补足背景', pilot.prerequisites.map(item => `<h3>${escape(item.title)}</h3><p>${escape(item.text)}</p>`).join(''))}
${details('继续往哪里深入', `<p>下面是后续内容的选题草案，本轮尚未写成学习单元：</p><ul>${pilot.later.map(text => `<li>${escape(text)}</li>`).join('')}</ul><p>需要解释训练机制时再展开算法推导；需要复现或改造方法时，再进入代码和原论文。无需先逐篇读完所有相关资料。</p>`)}
${details('来源与这份样稿的边界', pilot.sources.map(s => `<article class="source-record"><h3><a href="${escape(s.url)}" target="_blank" rel="noreferrer">${escape(s.title)}</a></h3><small>${escape(s.author)} · ${escape(s.extent)}</small><p>${escape(s.supports)}</p><p class="muted">${escape(s.limit)}</p></article>`).join('') + `<p>${escape(audit.evaluation.claim)}</p>`)}
<footer>这份内容提供判断依据；阅读完成不等于已经独立承担过 RL 研究或工程工作。</footer>
</main><script id="pilot-data" type="application/json">${data}</script><script>${script}</script></body></html>`;
await writeFile(join(output, 'preview.html'), html, 'utf8');

// A deliberately weak authored control, NOT an actual model output. It probes
// what the existing protocol can verify and does not label that protocol broken.
const genericJob = {
  contract: { title: '理解强化学习反馈', summary: '理解奖励并判断结果。', capacity: { branches: 1, nodesPerBranch: 2 },
    requirements: [{ id: 'R1', label: '理解反馈', outcome: '能够理解奖励与任务目标之间的关系。' }],
    assumptions: ['具有本科计算机基础'], excluded: ['机器人控制'], researchQueries: ['reinforcement learning reward'] },
  skeleton: { branches: [{ id: 'B1', title: '奖励与评估', purpose: '理解反馈并判断效果。', requirementIds: ['R1'], dependsOn: [] }] },
  branches: { B1: { branchId: 'B1', nodes: ['N1', 'N2'].map((id, i) => ({ id, parentId: null,
    kind: 'knowledge', title: i ? '评估模型表现' : '理解奖励设计', body: '学习相关原理，理解方法与任务目标之间的关系，再结合案例分析实际效果。',
    outcome: '能够解释方法选择与评价条件之间的关系。', requirementIds: ['R1'], dependsOn: [],
    priority: 'core', deliverable: '', feedback: '', queries: [], urls: [] })) } },
};
const structuralProbe = learningPathReport(genericJob);
if (structuralProbe.status !== 'checked' || structuralProbe.semanticQuality !== 'not_verified') throw new Error('Existing protocol probe changed; inspect before drawing conclusions.');
const files = ['server/ideal-tree/prompts.mjs', 'server/ideal-tree/runner.mjs', 'shared/ideal-tree.mjs', 'server/ideal-tree/research.mjs', 'src/components/IdealTree.tsx'];
const inspected = await Promise.all(files.map(async path => ({ path, sha256: createHash('sha256').update(await readFile(resolve(path))).digest('hex') })));
const report = { ...audit, date: pilot.date, origin: pilot.origin, sources: pilot.sources, inspected,
  structuralProbe: { origin: 'deliberately-weak-authored-control-not-real-model-output', ...structuralProbe },
  demo: pilot.scenarios.map(s => ({ id: s.id, ...scenarioResult(s) })),
  content: { visibleSections: 3, paidModelCalls: 0, learnerStudy: 'not_performed', liveGeneration: 'not_performed' } };
await writeFile(join(output, 'review.json'), JSON.stringify(report, null, 2) + '\n');
await writeFile(join(output, 'control.json'), JSON.stringify(genericJob, null, 2) + '\n');
const reviewHTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>理想学习树调整依据 · 烛光笔记</title><style>${css}</style></head><body><main><header class="page-top"><span class="brand">烛光笔记 · 设计复核</span><a href="preview.html">阅读内容样稿</a></header><h1>从学习安排到可直接学习的内容</h1><p class="lead">${escape(audit.evaluation.claim)}</p><h2>当前实现：已有能力与实际断点</h2>${audit.facts.map(f => `<article class="audit-record"><h3>${escape(f.symbol)}</h3><p>${escape(f.finding)}</p><code>${escape(f.file)}</code></article>`).join('')}<h2>协议边界的离线探针</h2><p>一份故意写得空泛的原创对照，通过了当前的编号、层级和覆盖校验；报告同时正确标记语义未验证。它不是实际模型输出，不说明所有现有树都空泛，但说明新增字段或结构断言不足以证明改进。</p><p>对照正文：<q>${escape(genericJob.branches.B1.nodes[0].body)}</q></p><h2>拟调整的执行顺序</h2><ol class="stages">${audit.proposedStages.map(s => `<li><h3>${escape(s.name)}</h3><p><strong>输入：</strong>${escape(s.input)}</p><p><strong>交付：</strong>${escape(s.output)}</p><p class="muted">${escape(s.checkpoint)}</p></li>`).join('')}</ol><h2>怎样判断值得接入产品</h2><p>${escape(audit.evaluation.nextComparison)}</p><h3>固定对照场景</h3><ul>${audit.evaluation.cases.map(t => `<li>${escape(t)}</li>`).join('')}</ul><h3>人工内容审阅</h3><ul>${audit.evaluation.humanCriteria.map(t => `<li>${escape(t)}</li>`).join('')}</ul><h3>实际记录</h3><ul>${audit.evaluation.measurements.map(t => `<li>${escape(t)}</li>`).join('')}</ul><p>${escape(audit.evaluation.learnerOutcome)}</p><footer>本轮为独立内容试作。未修改现有应用流程、资料、画像或安装版；未使用模型 API。来源与源码指纹见同目录 review.json。</footer></main></body></html>`;
const adoptionHTML = `<h2>首轮接入范围与成本约束</h2>${Object.values(audit.adoption).map(value => `<p>${escape(value)}</p>`).join('')}`;
await writeFile(join(output, 'review.html'), reviewHTML.replace('<h2>怎样判断值得接入产品</h2>', `${adoptionHTML}<h2>怎样判断值得接入产品</h2>`), 'utf8');
console.log(JSON.stringify({ output, structuralProbe: { status: structuralProbe.status, semanticQuality: structuralProbe.semanticQuality }, modelCalls: 0 }));
