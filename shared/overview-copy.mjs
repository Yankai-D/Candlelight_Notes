import { parseMath } from './math-syntax.mjs';

const line = value => String(value || '').replace(/\s+/gu,' ').trim();
const key = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const idPattern = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z.\-]+\/\d{7})(?:v\d+)?$/i;

export function arxivLink(value) {
  const id = line(value).match(/^https?:\/\/(?:(?:export|www)\.)?arxiv\.org\/(?:abs|pdf|html)\/([^?#]+?)(?:\.pdf)?\/?(?:[?#].*)?$/iu)?.[1] || value;
  return typeof id === 'string' && idPattern.test(id) ? 'https://arxiv.org/abs/'+id.replace(/v\d+$/i,'') : '';
}

// Only the recorded import source and an isolated first-page identifier
// identify the paper. In-text citations and bibliography entries do not.
export function localArxivLink(document) {
  for (const value of [document.naming?.base?.subtitle,document.subtitle]) {
    const url = line(value).match(/(?:^|·\s*)(?:来源[：:]\s*)?(https?:\/\/\S+)$/iu)?.[1];
    if (url && arxivLink(url)) return arxivLink(url);
  }
  const first = document.pages?.[0]?.text || '';
  const ids = new Set();
  for (const row of first.split(/\r?\n/u)) {
    if (/^\s*(?:references|bibliography|参考文献)\s*$/iu.test(row)) break;
    const match = row.trim().match(/^arxiv\s*[:：]\s*(\S+)(?:\s+\[[^\]]+\])?(?:\s+\d{1,2}\s+[a-z]{3,9}\s+\d{4})?$/iu);
    const link = match ? arxivLink(match[1]) : /^https?:\/\//iu.test(row.trim()) && arxivLink(row.trim());
    if (link) ids.add(link);
  }
  if (ids.size===1) return [...ids][0];
  if (ids.size) return '';
  const filename = document.filename?.match(/^(?:arxiv[-_ ]?)?(\d{4}\.\d{4,5}(?:v\d+)?)\.pdf$/iu);
  return filename ? arxivLink(filename[1]) : '';
}

export function overviewByline(document, chapter) {
  const subtitle = line(document.subtitle).replace(/(?:^|\s*·\s*)(?:来源[：:]\s*)?https?:\/\/.*$/iu,'').trim();
  const full = line(document.naming?.originalTitle || chapter.overview?.title);
  if (!subtitle || /^(?:我的学习资料|研究论文|方法论文|综述|学习笔记|https?:\/\/.*)$/iu.test(subtitle)) return full;
  if (full && /^(?:[\w.-]+ \d{4})(?: (?:Spotlight|Oral|Poster))?$/iu.test(subtitle)) return subtitle+'：'+full;
  if (full && !key(subtitle).includes(key(full)) && !/[:：]/u.test(subtitle)) return full;
  return subtitle;
}

export function withoutPaperTitle(text, titles) {
  const known = titles.filter(Boolean).map(line);
  let result = text.trim();
  const bracket = result.match(/^《([^》]+)》/u);
  if (bracket && (/^(?:原题|论文原题|title)$/iu.test(bracket[1]) || known.some(t=>key(t)===key(bracket[1]))))
    result = result.slice(bracket[0].length);
  for (const t of known.sort((a,b)=>b.length-a.length)) {
    if (result.startsWith(t) && !/^[a-z0-9]/iu.test(result.slice(t.length))) result=result.slice(t.length);
  }
  if (result!==text.trim()) {
    result = result.replace(/^[\s:：，,。—-]+/u,'').replace(/^中[，,]\s*/u,'').trim();
    if (/^(?:提出|研究|比较|讨论|指出|考察|分析|检验|关注|回答|探讨|处理|试图|展示|发现|给出)/u.test(result)) result='这篇论文'+result;
  }
  return result;
}

export function copiedParagraph(row, titles) {
  const text = row.replace(/(?:来源|链接|原文|arxiv)?\s*[：:]?\s*https?:\/\/[^\s，。]+/giu,'')
    .replace(/^#{1,6}\s+/u,'').trim();
  if (/^(?:原文速览|速览|摘要|abstract|arxiv\s*[:：]\s*\S+)$/iu.test(text)) return '';
  let prose = withoutPaperTitle(text,titles);
  for (const title of titles) {
    prose = prose.replaceAll('《'+title+'》','该文');
    if (key(title).length>=12) prose = prose.replaceAll(title,'该文');
  }
  return overviewProse(prose,true);
}

// Powers of ten denoting measurements can be written exactly as decimals.
export function decimalPower(s) {
  const normalized = s.replace(/10([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/gu,(_,exp)=>'10^'+exp.normalize('NFKC'));
  return normalized.replace(/(?<![\w.])10\^(?:\{([+−-]?\d+)\}|([+−-]?\d+))(?!\d)/gu,(raw,a,b)=>{
    const n=Number((a||b).replace('−','-'));
    if (Math.abs(n)>12) return raw;
    return n<0 ? '0.'+'0'.repeat(-n-1)+'1' : '1'+'0'.repeat(n);
  });
}

const mathSyntax = /[◊∑∏∫√∇∞≈≠≤≥∝±∂∥=＝<>]|\\(?:[a-z]+|[()[\]])|[a-zA-Z\d}][_^][{\w+-]|(?:\b[a-zA-Z]|\d+|\))\s*[+*/×÷]\s*(?:[a-zA-Z]\b|\d+|\()|[α-ω₀-₉]|\$\$|\$[^$\n]+\$|[\dA-Za-z]⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]|(?:\bO|log|sin|cos|exp|sqrt)\s*\([^)]*\)/u;
// Reuse prose already present around a notation, never invent a meaning for
// an unknown symbol. An essential equation needs a real prose explanation.
export function overviewProse(raw, legacy = false) {
  const text = parseMath(raw).map(node=>{
    if (node.type!=='math') return node.text || '';
    const latex = decimalPower(node.attrs.latex.trim().replace(/\\%/gu,'%').replace(/\\[,!;]/gu,''));
    if (/^[+−-]?\d+(?:\.\d+)?\s*%?$/u.test(latex)) return latex;
    if (/^(?:O|\\mathcal\{O\})\s*\(1\)$/u.test(latex)) return '常数量级的';
    if (/^(?:[A-Za-z]|\\[a-zA-Z]+|\\sqrt\{\w\})(?:_(?:\{[\w+-]+\}|\w))?$/u.test(latex)) return '◇';
    return '◊';
  }).join('');
  const clean = decimalPower(text)
    .replace(/(?:以|用|记)\s*◇(?:\s*[、和与及]\s*◇)*\s*(?:分别)?表示[^，。；\n]{1,36}，/gu,'')
    .replace(/设[^，。；\n]{1,18}为\s*◊\s*，(?=[^，。；\n]{1,20}(?:定义为|指的是))/gu,'')
    .replace(/(尺度|动量|梯度|参数|变量|矩阵|向量|学习率|阈值|权重|损失|系数|函数|概率|样本|分布)\s*◇\s*/gu,'$1')
    .replaceAll('◇','◊')
    .replace(/(定义为|指的是|可以写成|表示为)\s*◊\s*[，,]\s*(?:即|也就是|也就是说)\s*/gu,'$1')
    .replace(/[，,]\s*(?:即|写作|记作|表示为)\s*◊(?=\s*[。；，,]|$)/gu,'')
    .replace(/(?<![为是即取])[(（]\s*◊\s*[)）]/gu,'')
    .replace(/常数量级的\s*的/gu,'常数量级的')
    .replace(/([\p{Script=Han}])\s+([，。；])/gu,'$1$2').trim();
  if (!mathSyntax.test(clean)) return clean;
  if (!legacy) return;
  return clean.split(/(?<=[。！？；])|\n/u).filter(s=>!mathSyntax.test(s)).join('').trim();
}
