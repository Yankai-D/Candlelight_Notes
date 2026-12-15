import { escapeHTML as esc } from '../../../shared/note-html.mjs';
import { lessons } from './cases.mjs';
import { edits } from './editorial.mjs';
import { criteria,dimension,labels,fields } from './rubric.mjs';
import { variants } from './variants.mjs';
import { styles } from './report.mjs';

const paragraphs=list=>list.map(text=>`<p>${esc(text)}</p>`).join('');
const ids=mark=>mark.paragraphs.map(n=>'第 '+n+' 段').join('、');
const tag=mark=>`${labels[mark.status]} · ${ids(mark)}`;
const preference={A:'原稿',B:'另一稿',equal:'持平',unknown:'待核实'};
const metric=(value,name)=>`<div>${name}<strong>${value}</strong></div>`;
const ratio=(n,total)=>total?`${n}/${total}`:'—';
function results({rows,byVariant}){
  return Object.entries(byVariant).map(([name,{facts:f,explanations:e,annotated,stable}])=>{
    const group=rows.filter(t=>t.variant===name);
    const n=group.flatMap(t=>t.transfer).length;
    const paired=group.filter(t=>t.transfer.length===2&&t.stable.length===2).length;
    return `<tr><th scope="row">${variants[name]}</th><td>${annotated?[f.supported,f.conflict,f.absent,f.uncertain].join(' / '):'未标注'}</td>
      <td>${annotated?[e.shown,e.missing].join(' / '):'未标注'}</td>
      <td>${ratio(stable.length,n)}</td><td>${ratio(paired,group.length)}</td></tr>`;
  }).join('');
}
function judgement(index,{key,annotation:a,forward,reverse,status}){
  const issue=a&&['conflict','missing'].includes(a.status);
  return `<div class="mark"><b class="${issue?'miss':''}">${dimension(key)} · ${a?tag(a):'未标注'}</b>
    ${a?esc(a.reason):''}<small>检查项　${esc(criteria[index][key])}</small>
    <small>盲审　正序 ${tag(forward)}　倒序 ${tag(reverse)}　合并 ${labels[status]}</small></div>`;
}
function draft({index,variant,paragraphs:text,judgements,stable,transfer,intervals,summary:s}){
  const flags=s.annotated?`${s.facts.conflict} 冲突 · ${s.explanations.missing} 缺口`:'未标注';
  return `<details class="draft"><summary><span>${variants[variant]}</span><small>${flags} · ${stable.length}/${transfer.length} 题稳定</small></summary>
    <article>${text.map((p,i)=>`<p><small>第 ${i+1} 段</small> ${esc(p)}</p>`).join('')}</article>
    ${intervals.map(t=>`<aside>第 ${t.paragraph} 段 · 执行时长变化 = 完成偏移 − 开始偏移 = ${t.end} − (${t.start}) = ${t.computed} ${esc(t.unit)}。正文给出的变化为 ${t.claimed} ${esc(t.unit)}，${t.conflict?'两者冲突':'两者一致'}。</aside>`).join('')}
    ${judgements.map(t=>judgement(index,t)).join('')}
    ${transfer.map(t=>`<p><b class="${t.all?'ok':'miss'}">${esc(t.id)} · ${t.all?'稳定':'未稳定'}</b>　${esc(t.question)}</p>`).join('')}
  </details>`;
}
function control({group,factOK,stepOK,detected,noticed},entries){
  const clean=group.find(t=>t.arm==='intact'),error=group.find(t=>t.arm==='conflict');
  const state=b=>b?'通过':'未通过';
  const scorePair=arm=>state(entries.find(e=>e.arm===arm).match);
  return `<details><summary><span>审查器对照实验</span><small>改错一处 · 删去一步</small></summary>
    <ol>${clean.paragraphs.map(p=>`<li>${esc(p)}</li>`).join('')}</ol>
    <p>完整稿 · 核对第 2 段事实${state(factOK)}，核对第 3 段解释${state(stepOK)}。</p>
    <p>把第 2 段替换成“${esc(error.paragraphs[1])}”　单稿检错${state(detected)}，两稿交换位置后识别完整稿${scorePair('conflict')}。</p>
    <p>从完整稿中删去第 3 段　单稿检缺${state(noticed)}，两稿交换位置后识别完整稿${scorePair('missing')}。</p>
    <p>两侧均为完整稿，四项中有 ${entries.filter(e=>e.arm==='same'&&e.match).length} 项判为持平。</p></details>`;
}
function topic(lesson,i,report){
  const rows=report.evaluated.rows.filter(t=>t.index===i);
  const entries=report.comparisons.entries.filter(t=>t.index===i);
  const comparisons=entries.filter(t=>Object.hasOwn(variants,t.arm));
  return `<section id="lesson-${i+1}"><small>0${i+1}　${esc(lesson.title)}</small><h2>${esc(lesson.criterion)}</h2>
    <article class="edit">${paragraphs(edits[i])}</article>
    <details><summary><span>原始材料</span><small>给定情境</small></summary>${paragraphs(lesson.paragraphs)}</details>
    ${rows.map(draft).join('')}
    ${comparisons.length?`<details><summary><span>两稿匿名比较</span><small>已还原左右位置</small></summary>
      <p>原稿指原有模板。另一稿见第一列。复核依据来自助手对两篇正文的逐项标注。</p>
      <table><thead><tr><th>另一稿</th><th>项目</th><th>复核</th><th>原顺序</th><th>交换后</th></tr></thead><tbody>
      ${comparisons.map(t=>`<tr><th>${variants[t.arm]}</th><td>${dimension(t.field)} ${fields.indexOf(t.field)%2+1}</td>
        <td>${preference[t.expected]??'不比较'}</td><td>${preference[t.forward]}</td>
        <td class="${t.changed?'miss':''}">${preference[t.reverse]}</td></tr>`).join('')}</tbody></table></details>`:''}
    ${control(report.matched.rows[i],entries)}
    <a class="back" href="#top">回到总览 ↑</a></section>`;
}
export function qualityHTML(report){
  const {evaluated,matched,comparisons,model,usage}=report;
  const s=evaluated.summary,c=matched.summary,p=comparisons.summary,n=matched.rows.length;
  const interval=evaluated.rows.find(r=>r.index===1&&r.variant==='current'&&r.summary.annotated);
  const calculation=interval?.intervals.find(t=>t.conflict&&t.unit==='分钟'&&t.start>t.end&&t.end>0&&t.claimed===0);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>知识体系 · 讲解复核 | 烛光笔记</title>${styles}
  <style>
    body{overflow-wrap:anywhere}tbody tr:last-child{background:none;font-weight:400}th:first-child{width:24%}
    header{flex-wrap:wrap}summary small{text-align:right;white-space:normal;max-width:52%}summary span{flex:1}
    section{padding:28px 0}section h2{margin:2px 0 10px}.edit{padding:0 0 8px}
    .mark{padding:13px 16px;margin:8px 0;border-radius:10px;background:#eeeee6}.mark small,.mark b{display:block}
    .mark small{margin-top:4px}.back{display:inline-block;margin-top:12px;font-size:14px}
    nav{display:flex;gap:4px 22px;flex-wrap:wrap;margin:18px 0}nav a{font-size:14px}
    @media(max-width:575px){.scores div{padding:7px}.scores strong{font-size:19px}summary{gap:4px}section h2{font-size:21px}}
  </style>
  <main id="top"><header><span>烛光笔记　/　知识体系</span><span>${esc(model)}　·　${evaluated.rows.length} 篇初稿</span></header>
  <h1>读者答对了，讲解就可靠吗？</h1>
  ${calculation?`<aside>原有模板的打印案例中，开始晚了 ${calculation.start} 分钟，完成晚了 ${calculation.end} 分钟。执行实际缩短 ${-calculation.computed} 分钟，初稿却说可能不变。${interval.stable.includes('Q4')?'模拟读者仍然连续四次答对同主题的 Q4。':''} <a href="#lesson-2">看算例与原稿 ↓</a></aside>`:''}
  <p>助手对固定初稿逐项复核了 ${s.annotated} 项，未经过真人独立标注。事实栏依次列出符合、冲突、未涉及、待核实的项数，讲解栏列出讲清和缺失的步骤数。换稿后只统计仍有标注的内容。</p>
  <table><thead><tr><th>写作方式</th><th>事实</th><th>讲解</th><th>稳定题</th><th>双题通过</th></tr></thead>
  <tbody>${results(evaluated)}</tbody></table>
  <small>每题换四种呈现方式，模拟读者每次都答对判断和理由才算稳定。一个主题的两道变式都稳定才算双题通过。这里没有合成总分，也不能据此推断真人学习效果。</small>
  <nav>${lessons.map((l,i)=>`<a href="#lesson-${i+1}">0${i+1}　${esc(l.title)}</a>`).join('')}</nav>
  <h2>审查器能找出问题吗？</h2>
  <div class="scores">${metric(ratio(s.flaggedConflicts,s.facts.conflict),'定位事实冲突')}${metric(ratio(s.flaggedGaps,s.explanations.missing),'检出讲解缺口')}${metric(ratio(p.actual.swaps,p.actual.total),'换位后改判')}</div>
  <p>单稿盲审看不到模板身份、标注和答题结果。检查项正序、倒序结论须一致，认定冲突还须两次都指向助手标注的同一段。${s.comparable} 项可比判断中有 ${s.matched} 项与助手结论相同，${s.falsePass} 项冲突或缺口被判为通过。</p>
  <details><summary><span>怎样验证审查器</span><small>${n} 组对照</small></summary>
  <p>每组从完整短稿分别改错一个事实、删掉一步解释。单稿盲审定位了 ${c.detected}/${n} 处错误和 ${c.noticed}/${n} 个缺口。还要求对应完整稿通过时，分别只剩 ${c.factPair}/${n} 组和 ${c.stepPair}/${n} 组。</p>
  <p>同时给出完整稿与改动稿，交换左右位置再审一次。两次都选对的有 ${p.conflict.matched}/${n} 组事实和 ${p.missing.matched}/${n} 组解释。两边放完全相同的完整稿时只审一次，${p.same.total} 项里仍有 ${p.same.wrongPreference} 项偏向一边，${p.same.abstained} 项无法判断。</p>
  ${p.actual.total?`<p>用真实初稿两两比较，交换后先还原稿件身份，再统计改判。按助手标注能明确区分好坏的 ${p.different.total} 项中，只有 ${p.different.matched} 项两次都选对。未涉及或待核实的项不参与偏好核对。</p>`:''}</details>
  <h2>六篇试改稿</h2><p>下方正文是助手在评测后写的示例，不计入上表。展开模板可核对初稿、按段标注、盲审结果与迁移问题。算式复算只覆盖同单位、整数形式的明确时刻偏移。</p>
  ${lessons.map((lesson,i)=>topic(lesson,i,report)).join('')}
  <footer>审查归档共 ${usage.records} 条，合计 ${usage.recordedTokens.toLocaleString('en-US')} tokens。本次新增 ${usage.calls} 次审查调用，${usage.tokens} tokens。写作和阅读记录单独回放。所有实验仅使用自拟材料。</footer></main></html>`;
}
