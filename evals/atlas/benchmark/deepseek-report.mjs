import { escapeHTML as esc,renderNoteHTML } from '../../../shared/note-html.mjs';
import { noteBlocks } from '../../../shared/note-format.mjs';
import { styles } from './report.mjs';
import { arms,topics,problems } from './deepseek.mjs';
import { criteria,labels } from './rubric.mjs';
import { lessons } from './cases.mjs';

const names={source:'原始材料',original:'Qwen 原稿',edited:'助手试改稿',fresh:'DeepSeek 新稿'};
const number=n=>n.toLocaleString('en-US');
const values=a=>a.map(n=>n===null?'未知':esc(n)).join('，');
const matchCount=(review,key)=>review.flatMap(t=>t[key]).filter(j=>j.match).length;
const prose=lines=>lines.flatMap(t=>noteBlocks(t)).map(b=>renderNoteHTML(b)).join('');
const calculations={
  N9:'蓝签表示游戏结束。后续贡献为 0，目标为 −2 + 0 = −2。',
  N10:'橙签只切换记录文件。后续贡献为 14 × 0.5 = 7，目标为 −2 + 7 = 5。',
  N11:'云港有四单搬运、一单分拣。甲得 4 × 2 + 9 = 17 分，乙得 4 × 7 + 4 = 32 分。甲减乙为 −15 分。',
  N12:'石桥有一单搬运、四单分拣。甲得 2 + 4 × 9 = 38 分，乙得 7 + 4 × 4 = 23 分。甲减乙为 15 分。'
};

function overview({review,applied,local}){
  const checked=review.flatMap(t=>t.judgements).length;
  return `<h1>换读者，还是换写法？</h1>
    <p>同一份 Qwen 原稿交给两个模拟读者，先看它们能否处理没见过的数字。再固定 DeepSeek 作为读者，比较四种写法。每个问题换一种表述重问，两次都答对两问才算稳定。</p>
    <div class="scores">
      <div>Qwen 读原稿<strong>${local.original.all} / 4</strong></div>
      <div>DeepSeek 读原稿<strong>${applied.original.all} / 4</strong></div>
      <div>DeepSeek 读新稿<strong>${applied.fresh.all} / 4</strong></div>
    </div>
    <table><thead><tr><th>正文</th><th>Qwen 稳定</th><th>DeepSeek 稳定</th><th>第一问稳</th><th>第二问稳</th></tr></thead>
    <tbody>${arms.map(c=>`<tr><th>${names[c]}</th><td>${local[c]?local[c].all+' / 4':'未测'}</td>
      <td>${applied[c].all} / 4</td><td>${applied[c].first} / 4</td><td>${applied[c].second} / 4</td></tr>`).join('')}</tbody></table>
    <small>末两列只看 DeepSeek。第一问要求找出本题所用的量，第二问要求算出训练目标或两策略的分差。各列使用相同四道题，不能相加。</small>
    <aside>用已有标注检查盲审。DeepSeek 与助手的逐项结论有 ${matchCount(review,'judgements')}/${checked} 项一致，Qwen 有 ${matchCount(review,'local')}/${checked} 项一致。检查项正序和倒序各问一次，分歧记为待核实。这里衡量的是标注一致性。</aside>
    <nav><a href="#return">一步回报</a><a href="#deploy">策略部署</a><a href="#method">评测记录</a></nav>`;
}
function item(task,report){
  const row=(data,c,label)=>{
    const answers=data[c].byTask.find(t=>t.id===task.id).forms;
    return `<tr><th>${label}</th>${answers.map(a=>`<td class="${a.pass?'ok':'miss'}">${values(a.values)}${a.pass?' ✓':' ×'}</td>`).join('')}</tr>`;
  };
  return `<section id="${task.id}"><p><b>${task.id}</b>　${esc(task.questions[0])}</p>
    <details><summary><span>查看第二种问法</span></summary>${esc(task.questions[1])}</details>
    <aside>${calculations[task.id]}<br><b>参考答案　${values(task.key)}</b></aside>
    <table><thead><tr><th>DeepSeek 阅读</th><th>第一次</th><th>改问后</th></tr></thead>
    <tbody>${arms.map(c=>row(report.applied,c,names[c])).join('')}</tbody></table>
    <details><summary><span>对照本地模型的答题记录</span></summary>
      <table><thead><tr><th>Qwen 阅读</th><th>第一次</th><th>改问后</th></tr></thead>
      <tbody>${arms.filter(c=>report.local[c]).map(c=>row(report.local,c,names[c])).join('')}</tbody></table></details></section>`;
}
function topic(index,report){
  const {judgements,local}=report.review.find(t=>t.index===index);
  return `<div class="topic" id="${index===4?'return':'deploy'}">
    <h2>${index===4?'01':'02'}　${esc(lessons[index].title)}</h2>
    <small>${esc(lessons[index].criterion)}</small>
    <article>${prose(report.texts[index].fresh)}</article>
    <div class="notes">${['source','original','edited'].map(c=>`<details><summary>${names[c]}<small>对照</small></summary>
      <article>${prose(report.texts[index][c])}</article></details>`).join('')}</div>
    <details class="review"><summary><span>两位审查者如何评价 Qwen 原稿</span></summary>
      <p>盲审只看到材料、原稿和检查要求。下方段落编号对应 Qwen 原稿。</p>
      ${judgements.map((j,i)=>`<div class="mark"><b>${esc(criteria[index][j.key])}</b>
        <p>助手标注 · ${labels[j.annotation.status]}　${esc(j.annotation.reason)}（第 ${j.annotation.paragraphs.join('、')} 段）</p>
        <small>DeepSeek · ${labels[j.status]}　正序 ${labels[j.forward.status]} / 倒序 ${labels[j.reverse.status]}<br>Qwen · ${labels[local[i].status]}　正序 ${labels[local[i].forward.status]} / 倒序 ${labels[local[i].reverse.status]}</small>
      </div>`).join('')}</details>
    ${problems.filter(t=>t.lesson===index).map(t=>item(t,report)).join('')}
    <a href="#top">回到总览 ↑</a></div>`;
}

export function deepseekHTML(report){
  const u=report.usage;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>DeepSeek 实测 · 烛光笔记</title>${styles}
    <style>
      body{overflow-wrap:anywhere}header{flex-wrap:wrap}nav{display:flex;gap:20px;flex-wrap:wrap;padding:14px 0}
      article strong{display:inline;font-size:inherit;font-weight:700}article{padding:0 0 0 16px;border-left:3px solid #b5c8b0}
      .math-inline{vertical-align:middle}.math-render svg{max-width:100%}.math-display{display:block;text-align:center}
      .topic{margin-top:22px;padding:24px 0;border-top:1px solid #c8d4c4}.topic h2{margin:0 0 6px}.review{border-bottom:1px solid #cad3c7}
      .mark{padding:14px;background:#f1efe7;border-radius:10px;margin:0 0 12px}.mark p{margin:6px 0}
      section summary{padding:8px 0;font-size:14px}section tbody tr:last-child{background:none;font-weight:400}
      @media(max-width:520px){.scores div{padding:7px}.scores strong{font-size:20px}.scores div{font-size:11px}article{font-size:16px}table{font-size:11px}}
    </style>
    <main id="top"><header><span>烛光笔记　/　知识体系</span><span>${esc(report.model)}　·　${esc(report.localModel)}</span></header>
    ${overview(report)}
    <p>下方先展示 DeepSeek 按现行写作模板生成的两篇初稿。展开可看原始材料、其他稿件与盲审，表内的数字依次对应两问。</p>
    ${topics.map(i=>topic(i,report)).join('')}
    <footer id="method"><h2>评测记录</h2>
      <p>两个主题选自上轮发现问题的自拟案例，样本小且有针对性。四题各用两种措辞，无选择项。Qwen 使用原有归档，DeepSeek 使用同一套题和计分规则。两者的推理服务和输出约束不同。试改稿由助手在看到旧选择题后、编写新应用题前写成。盲审参照助手的标注，未做真人学习试验。</p>
      <p>DeepSeek 采用项目设置的官方连接，关闭思考，温度参数为 0。只测知识体系的正文初稿，未运行检索或整树生成。写作和阅读用独立请求。两篇初稿的公式中有 ${u.formulaEscapes} 处定界符组合需要修复 JSON 转义，修复后按原格式校验。</p>
      <p>归档 ${u.requests} 次，输入 ${number(u.prompt)} tokens，输出 ${number(u.completion)} tokens，合计 ${number(u.tokens)} tokens。当前运行新增 ${u.calls} 次。${u.missingUsage?'部分请求缺少用量。':''}</p>
    </footer></main></html>`;
}
