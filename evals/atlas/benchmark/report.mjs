import { escapeHTML as esc,renderNoteHTML } from '../../../shared/note-html.mjs';
import { noteBlocks } from '../../../shared/note-format.mjs';
import { tasks,arms,modes } from './protocol.mjs';
import { probes,lessons } from './cases.mjs';
import { delta } from './score.mjs';
import { variants } from './variants.mjs';
export const styles=`  <style>
    *{box-sizing:border-box}body{background:#f9f8f3;color:#233a32;margin:0;font:16px/1.8 system-ui,"Microsoft YaHei",sans-serif}
    main{max-width:900px;margin:auto;padding:36px clamp(16px,4vw,54px) 65px}header,summary{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
    header,small,footer{color:#617368;font-size:14px}header{padding-bottom:14px;border-bottom:1px solid #ccd4ca}
    h1,h2,article{font-family:"Songti SC",SimSun,serif}h1{font-size:clamp(25px,4vw,37px);margin:33px 0 6px}h2{font-size:23px;margin-top:36px}
    .scores{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:20px 0 30px}.scores div{background:#e7efe4;padding:12px 18px;border-radius:12px;font-size:14px}
    strong{display:block;font-size:30px;line-height:1.5;font-weight:500;font-variant-numeric:tabular-nums}
    table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums;margin:12px 0}
    th,td{text-align:center;padding:10px 2px;border-bottom:1px solid #dce1d7}th:first-child{text-align:left}th{font-weight:500}
    thead{color:#687469}tbody tr:last-child{font-weight:600;background:#eaf0e6}
    details{border-top:1px solid #cad3c7}summary{cursor:pointer;padding:14px 0;font-weight:600}summary small{white-space:nowrap;font-weight:400}
    summary span:before{content:'＋ ';color:#53725c}details[open]>summary span:before{content:'－ '}.notes{background:#f0eee6;border-radius:12px;padding:4px 16px;margin:4px 0 20px}
    .notes details:first-child{border:0}.notes summary{font-size:14px;padding:9px 0}.notes small::after{content:' ⌄'}
    article{line-height:2;font-size:17px;overflow-wrap:anywhere}.math-node{display:inline-block;max-width:100%;overflow-x:auto;vertical-align:middle}
    section{padding:12px 0 24px;scroll-margin-top:12px}section+section{border-top:1px dashed #c9d2c6}aside{background:#e8efe3;padding:10px 16px;border-radius:10px;margin:12px 0}
    a,.ok{color:#28654b}a{text-underline-offset:4px}.miss,.error{color:#923d24}.error{font-size:14px}footer{margin-top:26px;line-height:1.9}
    @media(max-width:575px){body{font-size:15px}.scores div{padding:10px;font-size:12px}strong{font-size:22px}table{font-size:12px}header,small{font-size:12px}th,td{padding:8px 1px}}
  </style>`;

const labels={none:'不提供笔记',source:'原始材料',generated:'生成主文',previous:'上一版主文'};
const presentation=['单题','混批','换序一','换序二'];
const num=n=>n.toLocaleString('en-US');
const prose=paragraphs=>paragraphs.flatMap(text=>noteBlocks(text)).map(node=>renderNoteHTML(node)).join('');
function heading(arm,s){
  return `<tr><th>${labels[arm]}</th><td>${s.solo}</td><td>${s.batch}</td><td>${s.batchChange}</td><td>${s.orderChange}</td><td>${s.weakReason}</td><td>${s.all}</td></tr>`;
}
function changes(title,{gained,lost}){
  const ids=list=>list.length?list.map(id=>`<a href="#${id}">${id}</a>`).join('、'):'无';
  return `<p>${title}，新增稳定答对 ${ids(gained)}，失去稳定性 ${ids(lost)}。</p>`;
}
function item(run,task){
  const {lesson,index,question,id}=task,probe=probes[lesson],[a,b]=probe.keys[index];
  const subjects=run.previous?['none','source','previous','generated']:arms;
  const wrong=[];
  const rows=subjects.map(arm=>{
    const source=arm==='previous'?run.previous.answers:run.answers;
    const cells=modes.map((mode,i)=>{
      const r=source.find(t=>t.arm===(arm==='previous'?'generated':arm)&&t.id===id&&t.mode===mode);
      const good=r.decision===a&&r.reason===b;
      if(!good&&['generated','previous'].includes(arm)){
        const text=probe.decisions[r.decision]+'。'+probe.reasons[r.reason]+'。';
        const entry=wrong.find(t=>t.text===text&&t.arm===arm);
        if(entry)entry.views.push(presentation[i]);
        else wrong.push({arm,text,views:[presentation[i]]});
      }
      return `<td class="${good?'ok':'miss'}">${good?'通过':r.decision===a?'错因':'错判'}</td>`;
    });
    return `<tr><th>${labels[arm]}</th>${cells.join('')}</tr>`;
  });
  return `<section id="${id}"><b>${id}</b>　${esc(question)}
    <aside><b>参考</b>　${esc(probe.decisions[a])}。${esc(probe.reasons[b])}。</aside>
    <table><thead><tr><th>阅读条件</th>${presentation.map(v=>'<th>'+v+'</th>').join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table>
    ${wrong.map(t=>`<p class="error"><b>${labels[t.arm]} · ${t.views.join('、')}</b>　${esc(t.text)}</p>`).join('')}</section>`;
}
function lesson(run,i){
  const {title}=lessons[i],both=tasks.filter(t=>t.lesson===i);
  const passed=run.summary.generated.byTask.filter(t=>t.lesson===i&&t.all).length;
  return `<details id="lesson-${i}"><summary><span>0${i+1}　${esc(title)}</span><small>稳定 ${passed}/2</small></summary>
    <div class="notes">${['source',...(run.previous?['previous']:[]),'generated'].map(arm=>{
      const lines=arm==='previous'?run.previous.texts.generated[i]:run.texts[arm][i];
      return `<details><summary>${labels[arm]}<small>${lines.join('').length} 字符</small></summary><article>${prose(lines)}</article></details>`;
    }).join('')}</div>${both.map(t=>item(run,t)).join('')}</details>`;
}
export function reportHTML(run){
  const {summary:s,comparison,previous}=run;
  const stable=s.generated.all;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>换个条件，还能判断吗？ · 烛光笔记</title>
  ${styles}
  <main><header><span>烛光笔记　Candlelight Notes</span><span>教学评测　/　${esc(run.model)}</span></header>
    <h1>${esc(variants[run.variant]||'讲解评测')} · 换个条件，还能判断吗？</h1>
    <p>六个自拟情境各改变一次关键条件。每题考查判断和理由，两项都对才算通过。用同一份正文换四种出题方式，四次都通过才计入稳定答对。</p>
    <div class="scores"><div>主文稳定答对<strong>${stable} / 12</strong></div>
    <div>同题两种条件都稳<strong>${s.generated.pairs} / 6</strong></div><div>主文有时对有时错<strong>${s.generated.fragile} / 12</strong></div></div>
    <table><thead><tr><th>阅读条件</th><th>单题对</th><th>混批对</th><th>批次变</th><th>换序变</th><th>理由错</th><th>稳定对</th></tr></thead>
    <tbody>${heading('none',s.none)}${heading('source',s.source)}${previous?heading('previous',previous.summary.generated):''}${heading('generated',s.generated)}</tbody></table>
    <small>每列分母都是 12 题。批次变和换序变表示判断或理由随呈现方式改变，即便两次都答错也算。理由错统计至少一次判断正确而理由错误的题。</small>
    ${changes('主文与原始材料相比',delta(s.source,s.generated))}
    ${comparison?changes('主文与上一版相比',comparison.generated):''}
    <h2>逐题核对</h2><p>展开主题可读原文与生成稿。错判表示结论错误，错因表示判断对了但选错理由。下方按选项原意列出错误组合。</p>
    ${lessons.map((_,i)=>lesson(run,i)).join('')}
    <footer>本地模型生成与阅读使用独立请求。主文只取知识体系的初稿，未运行后续编辑流程。单题每次问一题，混批每次问三题，同一对题分开。两轮换序把每条正确选项分别移到另外两个位置。每题不同呈现互相关联，不能当作独立样本。自拟平台的两种规则只有读过材料才能确知。无笔记时也要求选答，可能猜中。结果用于检查工程变化，不能据此推断真人学习收益。<p>本次实际调用 ${num(run.calls)} 次，消耗 ${num(run.tokens)} token。含历史回放共 ${num(run.requests)} 条请求，原始用量 ${num(run.recordedTokens)} token。题库标识 ${esc(run.suite.slice(0,12))}。</p></footer>
    <script>function reveal(){const el=document.getElementById(location.hash.slice(1));if(el?.tagName==='SECTION'){el.closest('details').open=true;el.scrollIntoView()}}window.addEventListener('hashchange',reveal);reveal()</script>
  </main></html>`;
}

// These observations were checked against the actual frozen prose. Never
// carry them into a new model run just because a topic has the same name.
const findings=[
  ['current',1,'开始打印时间比之前晚了10分钟，但完成时间只晚了5分钟','执行时长等于完成时刻减开始时刻，所以执行时长缩短了 5 分钟。原稿称它可能保持不变。还需要知道提交时刻才能判断等待变了多少。'],
  ['checks',4,'如果当前记录是橙签，那么这一步的训练目标仍然需要计入后续价值。','正文反复强调要计入后续价值，却漏了平台规定的折算比例。估值为 8 分时只计 4 分，少了这个条件就无法推出答案。'],
  ['sample',3,'如果验证集包含同一个人的多条录音','验证集里出现同一个人的多条录音，本身不能说明训练时见过这个人。要核对的是这个人是否同时出现在训练和验证两侧。']
];
export function overviewHTML(runs){
  const {current,checks,sample}=runs;
  const ids=(name,items)=>items.map(id=>`<a href="./${name}/index.html#${id}">${id}</a>`).join('、')||'无';
  const changeNotes=[checks,sample].map(r=>{
    const {gained,lost}=r.comparison.generated;
    return `<p>${variants[r.variant]}与原有模板相比，新增稳定答对 ${ids(r.variant,gained)}，失去稳定性 ${ids(r.variant,lost)}。</p>`;
  });
  const total=Object.values(runs).reduce((n,r)=>n+r.requests-r.controls,current.controls);
  const better=[checks,sample].some(r=>r.summary.generated.all>current.summary.generated.all);
  const rows=Object.entries(runs).map(([name,run])=>{
    const s=run.summary.generated;
    return `<tr><th><a href="./${name}/index.html">${variants[name]}</a></th><td>${s.solo}</td><td>${s.batch}</td><td>${s.all}</td><td>${s.pairs}</td><td>${num(run.writingTokens)}</td></tr>`;
  });
  const notes=findings.map(([name,i,fragment,assessment])=>{
    const actual=runs[name].texts.generated[i].find(text=>text.includes(fragment));
    if(!actual)return '';
    return `<section><a href="./${name}/index.html#Q${2*i+1}">${variants[name]}　·　${esc(lessons[i].title)} ↗</a>
      <aside>${esc(actual)}</aside><p>${esc(assessment)}</p></section>`;
  });
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>知识体系讲解对照 · 烛光笔记</title>${styles}
    <main><header><span>烛光笔记　Candlelight Notes</span><span>知识体系　/　教学评测 01</span></header>
    <h1>哪种讲法能让判断更稳定？</h1>
    <p>给同一个模型六份材料，每份改变一次决定结果的条件。十二道题各问四次，分别单独作答、三题混批、在同一批中换两次选项位置。每次都选对判断和理由，才计为稳定答对。</p>
    <div class="scores"><div>无笔记稳定答对<strong>${current.summary.none.all} / 12</strong></div>
      <div>原始材料稳定答对<strong>${current.summary.source.all} / 12</strong></div>
      <div>原有模板稳定答对<strong>${current.summary.generated.all} / 12</strong></div></div>
    <h2>${better?'逐题检查新增收益与回退':'两版候选的稳定答对数都没有超过原有模板'}</h2>
    <table><thead><tr><th>打开逐题报告</th><th>单题对</th><th>混批对</th><th>稳定对</th><th>成对过</th><th>写作 token</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table>
    <small>前三项按 12 题计。成对过按 6 个主题计，要求条件改变前后都稳定答对。写作用量只计生成六篇初稿的输入和输出，包含原有模板的 ${current.corrections.length} 次格式修正。</small>
    ${changeNotes.join('')}
    <p>原有模板下，有 ${current.summary.generated.orderChange} 题仅仅交换选项顺序，模型选中的判断或理由就发生了变化。换序后答错可能源于读者模型本身。初稿中哪些内容真的有问题，需要对照原文检查。</p>
    <h2>逐段复核</h2>${notes.join('')}
    <footer>材料和题目均为自拟。${esc(current.model)} 在独立请求中写作和作答，标准答案由评测脚本保管。生成只覆盖主文初稿，未运行后续审查和修订。两个对照组在三轮之间共用同一批作答。每一对题来自同一份原文，重复呈现也不是独立样本。这份小样本对照无法证明实际读者的学习收益或其他模型上的表现。<p>离线记录　${esc(current.suite.slice(0,12))}　·　共 ${num(total)} 条请求，共用的对照只计一次</p></footer></main></html>`;
}
