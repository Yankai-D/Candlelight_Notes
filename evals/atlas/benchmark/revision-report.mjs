import { escapeHTML as esc } from '../../../shared/note-html.mjs';
import { lessons,probes } from './cases.mjs';
import { tasks,modes } from './protocol.mjs';
import { applications } from './application-cases.mjs';
import { conditions } from './revisions.mjs';
import { styles } from './report.mjs';

const names={none:'无笔记',source:'原始材料',original:'原稿',edited:'试改稿',partial:'规则不全'};
const formats={choices:'旧题 · 选项',applied:'新题 · 直答',evidenced:'新题 · 先列依据'};
const modeName={normal:'原标签',swapped:'交换标签',missing:'缺一条',blank:'无材料'};
const value=n=>n===null?'未知':esc(n);
const pair=list=>list.map(value).join('，');
const links=ids=>ids.map(id=>`<a href="#${id}">${id}</a>`).join('、')||'无';
const status=ok=>ok?'ok':'miss';
const text=paragraphs=>paragraphs.map(p=>`<p>${esc(p)}</p>`).join('');

function overview(report){
  const rows=conditions.map(name=>`<tr><th scope="row">${names[name]}</th>
    ${Object.keys(formats).map(k=>`<td>${report[k][name].all} / 12</td>`).join('')}</tr>`).join('');
  const changes=Object.entries(formats).map(([k,label])=>{
    const {gained,lost}=report.changes[k].original;
    return `<p><b>${label}</b>　新增稳定答对 ${links(gained)}，失去稳定性 ${links(lost)}。</p>`;
  }).join('');
  return `<table><thead><tr><th>阅读条件</th>${Object.values(formats).map(t=>`<th>${t}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <small>每列统计稳定答对的题数。旧题要求四次都答对判断和理由。新题要求两种表述下的两个数都对。后两列使用同一组题，分数不相加。列出的依据只供检查，不计入分数。</small>
    <details><summary><span>试改稿与原稿逐题对比</span></summary>${changes}
      <table><thead><tr><th>作答方式</th><th>原稿双题通过</th><th>试改稿双题通过</th></tr></thead>
      <tbody>${Object.entries(formats).map(([k,label])=>`<tr><th>${label}</th><td>${report[k].original.pairs} / 6</td>
        <td>${report[k].edited.pairs} / 6</td></tr>`).join('')}</tbody></table>
      <p>同主题两个条件都稳定，才记为双题通过。直接填写数字时，试改稿有 ${report.applied.edited.same} 组在条件改变后仍对两题给出完全相同的答案。先列依据时有 ${report.evidenced.edited.same} 组。</p>
    </details>`;
}

function question(task,report){
  const {id,questions,key}=task;
  const cells=row=>row.forms.map(f=>`<td class="${status(f.pass)}">${pair(f.values)}${f.pass?' ✓':''}</td>`).join('');
  const answer=(k,c)=>report[k][c].byTask.find(t=>t.id===id);
  return `<section id="${id}"><b>${id}</b>　${esc(questions[0])}
    <details class="alt"><summary><span>另一种表述</span></summary>${esc(questions[1])}</details>
    <aside>两问答案　<b>${pair(key)}</b></aside>
    <table><thead><tr><th>条件</th><th colspan="2">直接填数</th><th colspan="2">先列依据再填数</th></tr>
      <tr><th></th><th>原问</th><th>改问</th><th>原问</th><th>改问</th></tr></thead>
      <tbody>${conditions.map(c=>`<tr><th>${names[c]}</th>${cells(answer('applied',c))}${cells(answer('evidenced',c))}</tr>`).join('')}</tbody></table>
    <details><summary><span>模型列出的依据</span><small>可能有误</small></summary>
    ${conditions.map(c=>`<h4>${names[c]}</h4>${answer('evidenced',c).forms.map((r,i)=>
      `<p>${i?'改问':'原问'}　${esc(r.evidence)} <b class="${status(r.pass)}">填答 ${pair(r.values)}</b></p>`).join('')}`).join('')}</details>
    </section>`;
}

function choice(task,report){
  const {id,question,lesson,index}=task,p=probes[lesson],[d,r]=p.keys[index];
  const cell=(c,m)=>{
    const a=report.choiceAnswers.find(t=>t.id===id&&t.condition===c&&t.mode===m);
    const ok=a.decision===d&&a.reason===r;
    return `<td class="${status(ok)}">${ok?'通过':a.decision===d?'理由错':'判断错'}</td>`;
  };
  return `<section id="${id}"><b>${id}</b>　${esc(question)}
    <aside>${esc(p.decisions[d])}。${esc(p.reasons[r])}。</aside>
    <table><thead><tr><th>条件</th><th>单题</th><th>混批</th><th>换序一</th><th>换序二</th></tr></thead>
    <tbody>${conditions.map(c=>`<tr><th>${names[c]}</th>${modes.map(m=>cell(c,m)).join('')}</tr>`).join('')}</tbody></table></section>`;
}

function topic(i,report){
  const current=report.applied.edited.byTask.filter(t=>t.lesson===i&&t.all);
  return `<details class="topic" id="topic-${i+1}"><summary><span>0${i+1}　${esc(lessons[i].title)}</span><small>新题直答 ${current.length} / 2</small></summary>
    <article>${text(report.texts.edited[i])}</article>
    <div class="notes">${['original','source'].map(c=>`<details><summary>${names[c]}<small>对照</small></summary>
      <article>${text(report.texts[c][i])}</article></details>`).join('')}</div>
    <h3>新题</h3>${applications.filter(t=>t.lesson===i).map(t=>question(t,report)).join('')}
    <h3>旧题</h3>${tasks.filter(t=>t.lesson===i).map(t=>choice(t,report)).join('')}
    <a href="#top">回到总览 ↑</a></details>`;
}

function ruleTable(rows,lesson){
  const cases=rows.filter(t=>t.lesson===lesson),title=cases[0].names.join('、');
  return `<details><summary><span>检查模型读出的规则</span><small>${cases.filter(t=>t.pass).length} / ${cases.length} 组符合</small></summary>
    <p>数值按${title}的顺序排列，表示${lesson===4?'后继估值的系数':'五单中的搬运单数'}。交换标签时只替换正文里的两个名称。缺一条时仅给足第一项信息。</p>
    <table><thead><tr><th>材料</th><th>条件</th><th>给定规则</th><th>模型提取</th></tr></thead>
      <tbody>${cases.map(t=>`<tr><th>${names[t.condition]}</th><td>${modeName[t.mode]}</td><td>${pair(t.expected)}</td>
        <td class="${status(t.pass)}">${pair(t.observed)}${t.pass?' ✓':''}</td></tr>`).join('')}</tbody></table>
    </details>`;
}

function examples(report){
  const toggle=(name,a,b)=>`<div class="toggle"><label><input type="radio" name="${name}" value="0" checked><span>${a}</span></label>
    <label><input type="radio" name="${name}" value="1"><span>${b}</span></label></div>`;
  return `<h2>把规则和算式分开看</h2>
    <p>下面两张小纸条按自拟平台的给定规则在本地计算。切换条件就能看出哪一项变了。展开表格可以对照模型只读材料、不看应用题时提取的参数。</p>
    <div class="demo" id="return"><small>01　·　一步回报</small><h3>文件结束了，游戏也结束了吗？</h3>
      ${toggle('tag','蓝签 · 游戏结束','橙签 · 切换文件')}
      <p>这一步扣了 2 分。移动滑块，观察后继估值对目标的影响。</p>
      <label class="range">后继估值 <input type="range" min="0" max="24" value="14" step="2" id="estimate"><b id="estimate-value">14</b></label>
      <output id="target" for="estimate" aria-live="polite"></output>
      <p><a href="#N9">N9</a> 和 <a href="#N10">N10</a> 使用相同的分数。蓝签截去后续价值，橙签保留一半。直接沿用讲解中的 1 分和 6 分会把旧例的数值带进新题。</p>
      ${ruleTable(report.rules,4)}</div>
    <div class="demo" id="deployment"><small>02　·　部署评估</small><h3>只换地点，哪个策略领先？</h3>
      ${toggle('place','云港','石桥')}
      <p>甲搬运每单 2 分、分拣 9 分。乙搬运每单 7 分、分拣 4 分。两个策略在同一地点各接五单。</p>
      <output id="difference" aria-live="polite"></output>
      <p><a href="#N11">N11</a> 和 <a href="#N12">N12</a> 只换了任务比例。先看模型能否从正文中读对比例，再核对它有没有用这组比例算对分差。</p>
      ${ruleTable(report.rules,5)}</div>`;
}

const script=`<script>
  function refresh(){
    const toggle=name=>Number(document.querySelector('input[name="'+name+'"]:checked').value);
    const v=Number(document.getElementById('estimate').value),c=toggle('tag')/2;
    document.getElementById('estimate-value').textContent=v;
    document.getElementById('target').textContent='目标 = −2 + '+v+' × '+c+' = '+(-2+v*c)+' 分';
    const m=toggle('place')?1:4,s=5-m,a=2*m+9*s,b=7*m+4*s;
    document.getElementById('difference').textContent='搬运 '+m+' 单，分拣 '+s+' 单\\n甲 = '+m+' × 2 + '+s+' × 9 = '+a+' 分\\n乙 = '+m+' × 7 + '+s+' × 4 = '+b+' 分\\n甲 − 乙 = '+(a-b)+' 分，'+(a>b?'甲':'乙')+'领先';
  }
  function reveal(){
    const el=document.getElementById(location.hash.slice(1));
    if(el?.tagName==='SECTION'){el.closest('.topic').open=true;el.scrollIntoView()}
  }
  document.addEventListener('input',refresh);window.addEventListener('hashchange',reveal);refresh();reveal();
</script>`;

export function revisionHTML(report){
  const {usage,model}=report;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>试改稿与迁移 · 烛光笔记</title>${styles}
    <style>
      body{overflow-wrap:anywhere}header{flex-wrap:wrap}h3{font-family:serif;font-size:21px;margin:6px 0 14px}
      .demo{background:#f1efe6;border:1px solid #e4e1d3;border-radius:16px;padding:clamp(14px,3vw,26px);margin:22px 0}
      .demo summary{padding-bottom:0}.demo p{margin:14px 0}.demo output{display:block;background:#e0e9dc;color:#184634;border-radius:10px;padding:12px 16px;white-space:pre-line;font-variant-numeric:tabular-nums;font-weight:550}
      .toggle{display:flex;gap:4px;max-width:380px;padding:4px;background:#e6e4d9;border-radius:12px}
      .toggle label{position:relative;flex:1;text-align:center;cursor:pointer}.toggle input{position:absolute;opacity:0}
      .toggle span{display:block;border-radius:8px;padding:6px;font-size:14px}.toggle input:checked+span{background:#315c47;color:white}
      .toggle input:focus-visible+span{outline:2px solid #bf7545;outline-offset:1px}.range{display:flex;gap:12px;align-items:center;margin-bottom:16px}
      .range input{flex:1;min-width:0;accent-color:#315c47}.range b{min-width:2ch}
      section tbody tr:last-child,.demo tbody tr:last-child{font-weight:400;background:transparent}
      .topic{padding-bottom:12px}.topic>article{border-left:3px solid #a0b49c;padding-left:16px}
      .alt{border:0;color:#536759;font-size:14px}summary small{white-space:normal}.alt summary{padding:6px 0}
      @media(max-width:520px){.toggle span{font-size:13px;padding:5px 0}summary small{max-width:34%;text-align:right}.demo{font-size:14px}h3{font-size:19px}}
    </style>
    <main id="top"><header><span>烛光笔记　/　知识体系</span><span>本地模拟读者　·　${esc(model)}</span></header>
    <h1>换个问题，笔记还能帮上忙吗？</h1>
    <p>六篇试改稿由助手在看过旧题后编写。固定稿件后，另写十二道无选项的应用题。每个主题只改一项条件，再把每道题换一种说法。</p>
    ${overview(report)}
    ${examples(report)}
    <h2>六篇试改稿与逐题记录</h2>
    <p>展开后先读试改稿，再核对原稿、原始材料和四种阅读条件下的答案。表格中的 ✓ 表示两问都答对，未知表示信息不足。</p>
    ${lessons.map((_,i)=>topic(i,report)).join('')}
    <footer>成绩只反映这一个本地模型在自拟任务上的表现。新题由同一助手编写，未做独立命题或真人试验。列依据和提取规则是观察首轮结果后追加的诊断。演示中的算式由程序给定，不能据此推断模型能独立完成计算。<p>旧题的三个对照组来自原基准归档。增量实验归档 ${usage.records} 次，${usage.recordedTokens.toLocaleString('en-US')} tokens。本次新调用 ${usage.calls} 次，${usage.tokens} tokens。</p></footer>
    </main>${script}</html>`;
}
