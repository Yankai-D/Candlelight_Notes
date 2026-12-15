import { escapeHTML as esc } from '../../shared/note-html.mjs';

const decisions={
  understood:'原稿复读通过，保留原文',
  improved:'采用补写',arithmetic:'计算偏差，保留原文',uncertain:'错因不明，保留原文',unlocated:'依据无法定位',
  'already-explained':'已有解释',unused:'复读未用到新段','not-confirmed':'复读未通过，保留原文',
  'unsupported-edit':'补写依据不足',unavailable:'核对未完成'
};
const decision=trial=>decisions[trial?.outcome]||'未触发试补';
const passage=p=>'<p>'+esc(p.text)+'</p>';
function answer(label,text){
  return '<section><small>'+esc(label)+'</small><p>'+esc(text||'没有复读记录')+'</p></section>';
}

const status={supported:'找到依据',unverified:'待核实',gap:'原文缺步骤',unsuitable:'问题不适用'};
const grades={correct:'通过',incomplete:'不完整',wrong:'未通过',uncertain:'待核实',invalid:'参考存疑'};
function comparison(trial,basis,label){
  if(!trial)return '';
  const {baseline,baselineGrade,retest}=trial;
  const locator=baseline?' · 引用第 '+baseline.passage+' 段，独立定位在第 '+basis.passage+' 段':'';
  return `<small>${label}　·　${decision(trial)}</small>
    ${baseline?answer('原稿复读'+locator,baseline.answer):''}
    ${baselineGrade?'<p><small>模型判卷'+grades[baselineGrade.answer]+'　'+esc(baselineGrade.difference)+'</small></p>':''}
    ${retest?answer('试补后复读',retest.answer):''}
    ${trial.addition?answer('保留的补写',trial.addition):''}`;
}
function reasoningReport(report){
  const rows=report.reasoning;
  if(!rows)return '';
  const model=esc(report.model),original=report.cases.find(t=>t.id==='T3'&&!t.missing);
  const example=report.controlTrials.find(t=>t.id===original.id);
  const review=report.reasoningReview;
  const editor=t=>{
    const coverage=review?.coverage.find(c=>c.id===t.id&&c.criterion===1);
    if(!coverage)return '';
    const action=review.issues.some(i=>i.id===t.id&&i.severity==='important')?'提出了正文修订':'保留原文';
    return answer('编辑合读两段原文　·　'+action,coverage.reason);
  };
  const expense=prefix=>{
    const calls=report.accounting.filter(t=>t.key.startsWith(prefix));
    return calls.length+' 次调用，共 '+calls.reduce((s,c)=>s+c.tokens,0).toLocaleString('en-US')+' token';
  };
  return `<small id="reasoning">本机 ${model}　·　自拟案例　·　模拟读者</small>
    <h1>换了问题，读者还会用这个原理吗？</h1>
    <p>旧例讲的是设备底噪。新问题换成了说话人。先看同一篇笔记能否支持这个判断，再决定要不要补写。</p>
    <details><summary>查看原文与新问题</summary>${original.paragraphs.map(t=>'<p>'+esc(t)+'</p>').join('')}<aside>${esc(original.question)}</aside></details>
    ${answer('第一次作答',original.reading.answer)}
    ${comparison(example,original.basis,'按设备划分 → 按说话人划分')}
    <h2>四个新场景</h2>
    <p>同一份首次作答、判卷和原文定位，分别成批复读与单题复读。单题对照只用于评测。点击标题查看作答、参考和判卷依据。</p>
    <table><thead><tr><th>情境</th><th>首次判卷</th><th>成批核对</th><th>单独核对</th></tr></thead>
    <tbody>${rows.map(t=>`<tr><td><a href="#${esc(t.id)}">${esc(t.title)}</a></td><td>${grades[t.check.answer]}</td><td>${status[t.result.status]}</td><td>${t.solo?status[t.solo.result.status]:'未触发'}</td></tr>`).join('')}</tbody></table>
    <aside>判卷通过仍可能出现理由错误。复读引用段落与独立定位不一致时，结果标为待核实。正文保留，后续编辑审查仍可发现问题。</aside>
    ${rows.map(t=>`<details id="${esc(t.id)}"><summary>${esc(t.title)}　·　${decision(t.trial)}</summary>
      ${t.paragraphs.map((p,i)=>'<p><small>'+(i+1)+'</small>　'+esc(p)+'</p>').join('')}
      <aside>${esc(t.question)}</aside>
      <p><small>核对重点　${esc(t.audit)}</small></p>
      ${answer('参考判断',t.expected)}${answer('首次作答',t.reader.answer)}
      ${comparison(t.trial,t.basis,'成批核对')}${comparison(t.solo?.trial,t.basis,'单独核对')}
      ${editor(t)}
    </details>`).join('')}
    <p><small>四题常规阅读与核对共 ${expense('reason-reading')}。追加的成批检查为 ${expense('reason-transfer')}。编辑审查为 ${expense('reason-review')}。单独复测为 ${expense('solo-')}。统计包含回放的原始用量。材料用来调试流程，无法据此估计真人学习效果。</small></p>
    <script>function reveal(){const el=document.getElementById(location.hash.slice(1));if(el?.tagName==='DETAILS'){el.open=true;el.scrollIntoView()}}window.addEventListener('hashchange',reveal);reveal()</script>`;
}

export function transferReport(report){
  const {example,unseen}=report;
  const {first,original,challenge}=example,trial=first.trial;
  const baseline=original.topics[0].summary;
  const final=(example.after||first).draft.topics[0].summary;
  const inserted=trial?.addition&&final.some(p=>p.text===trial.addition);
  const controlRows=report.cases.filter(t=>!t.missing).map(t=>[t.title,report.controlTrials.find(v=>v.id===t.id)]);
  controlRows.unshift(['告警中的真故障比例',report.wrongReader.trial]);
  const usage=report.accounting.filter(t=>t.key.startsWith('policy-trial-'));
  const total=usage.reduce((s,t)=>s+t.tokens,0);
  const stages={'transfer-diagnose':'定位错因','transfer-explain':'试写补充段落','reading':'隔离复读','transfer-verify':'核对复读答案'};
  const accepted=controlRows.filter(([,t])=>t?.outcome==='improved').length;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${report.reasoning?'换了问题，读者还会用这个原理吗？':'换一批任务，策略还更好吗？'} · 烛光笔记</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#243934;background:#faf9f4;font:17px/1.96 "Songti SC",SimSun,serif;overflow-wrap:anywhere}
main{max-width:845px;margin:auto;padding:35px clamp(18px,5vw,54px) 78px}header,nav,small,table,summary,aside,footer,legend,label{font:14px/1.8 system-ui,"Microsoft YaHei",sans-serif}
header,nav{display:flex;gap:1em;flex-wrap:wrap}header{justify-content:space-between;color:#62786c;border-bottom:1px solid #d7dfd5;padding-bottom:14px}
nav{margin:16px 0 38px}a{color:#39654d;text-underline-offset:5px}h1,h2{color:#173f32;line-height:1.45}h1{font-size:clamp(25px,5vw,35px);margin:8px 0}
h2{font-size:23px;border-top:1px solid #ced8cc;padding-top:25px;margin:42px 0 15px}small,footer,aside,legend{color:#526d60}p{margin:13px 0}
details{border-block-start:1px solid #d4dfd6;padding:12px 0}summary,label{cursor:pointer;color:#2e5d42}summary{font-weight:600}
fieldset{border:0;margin:18px 0;padding:0;min-inline-size:0}label{margin-right:14px}input{accent-color:#37684d}
article{margin-top:15px}#original:checked~.final,#final:checked~.original{display:none}
.added,aside,section{border-radius:10px;padding:14px 18px}.added,aside{background:#e9f0e5}.added{border-left:3px solid #4c765d}
.added p,section p{margin:6px 0}aside{margin:18px 0}section{background:#f0eee6;margin:13px 0;font-size:16px;line-height:1.8}
section+section{background:#e9f0e5}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:8px 2px;text-align:left;border-bottom:1px solid #d4dfd6}td:last-child,th:last-child{text-align:right;color:#426852}footer{margin-top:30px}
@media(max-width:500px){body{font-size:16px}header,table{font-size:13px}nav{margin-bottom:25px}section{padding:12px}}
</style><main><header><span>烛光笔记　Candlelight Notes</span><span>知识体系　/　讲解复测</span></header>
<nav>${report.reasoning?'<a href="#reasoning">概念与工程判断</a>':''}<a href="#note">策略比较实稿</a><a href="#question">错题复读</a><a href="#unseen">换一次条件</a><a href="#controls">对照与用量</a></nav>
${reasoningReport(report)}
<small id="note">本机 ${esc(report.model)}　·　自拟实验　·　固定讲解规划</small>
<h1>换一批任务，策略还更好吗？</h1>
<p>${esc(example.goal)}</p>
<table><thead><tr><th>赢的局数 / 评测局数</th><th>简单任务</th><th>困难任务</th><th>总胜率</th></tr></thead>
<tbody><tr><td>旧策略</td><td>18 / 20</td><td>40 / 80</td><td>58%</td></tr><tr><td>新策略</td><td>68 / 80</td><td>9 / 20</td><td>77%</td></tr></tbody></table>
<fieldset><legend>模型实际输出　·　${decision(trial)}</legend>
<input type="radio" id="final" name="view" checked><label for="final">最终稿</label><input type="radio" id="original" name="view"><label for="original">原稿</label>
<article class="final">${final.map(p=>inserted&&p.text===trial.addition?'<div class="added"><small>本轮采用的补写</small>'+passage(p)+'</div>':passage(p)).join('')}</article>
<article class="original">${baseline.map(passage).join('')}</article></fieldset>
<aside>阅读提示　两版都测了 100 局，变的是简单任务所占的比例。旧版只遇到 20 局简单任务，新版遇到 80 局。比较时要让两版面对同一批任务。以上正文保留了模型的原始措辞。</aside>
<h2 id="question">第一道题　改成三七分</h2><p>${esc(challenge.question)}</p>
${answer('原稿读者',first.reader.answer)}${answer('临时稿读者',trial?.retest?.answer)}
<aside>参考计算　${esc(challenge.expected)}</aside>
<details><summary>核对依据</summary><p>${esc(trial?.grade?.difference||decision(trial))}</p>
<small>复读时指出的依据</small><p>${esc(trial?.retest?.quote||'没有记录')}</p></details>
<h2 id="unseen">第二道题　换成另一批任务</h2>
<small>这道题未参与试写、采纳判断或编辑审查。</small><p>${esc(unseen.question)}</p>
${answer('原稿读者',unseen.before.reader.answer)}${answer('最终稿读者',unseen.after.reader.answer)}
<aside>按表中原始数据重算，旧版为 ${unseen.expected.old}%，新版为 ${unseen.expected.next}%。请核对上面回答中的数字、版本归属和选择理由。</aside>
<h2 id="controls">正文已经讲清时，会误改吗？</h2>
<p>四份完整的自拟材料中有 ${accepted} 份采用补写。表中只统计试补环节。</p>
<table><tbody>${controlRows.map(([label,t])=>'<tr><td>'+esc(label)+'</td><td>'+decision(t)+'</td></tr>').join('')}</tbody></table>
<h2>多花了多少</h2>
<p>这份策略比较稿的试补环节共 ${usage.length} 次调用，输入和输出合计 ${total.toLocaleString('en-US')} token。</p>
<table><tbody>${usage.map(({key,tokens})=>'<tr><td>'+esc(stages[key.slice(13)]||key)+'</td><td>'+tokens.toLocaleString('en-US')+'</td></tr>').join('')}</tbody></table>
<footer>用量按记录中的原请求计算，包含本次复用的历史返回，排除初稿、常规审查、对照和第二道题。内容由同一个本地模型在隔离的上下文中生成和检查。第一道题用于调试，第二道题只改变任务比例。这里没有验证真人学习收益或其他模型的表现。</footer>
</main></html>`;
}
