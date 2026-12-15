import { z } from 'zod';
import { rationalDifference } from '../claim-arithmetic.mjs';

export const contrastSchema=z.array(z.object({
  label:z.string().trim().min(1).max(100),
  before:z.string().trim().min(1).max(32),after:z.string().trim().min(1).max(32),
}).strict()).max(8);

// The proposed pairing is a hypothesis, never a verified fact. Recompute only
// the change between literal, same-scale observations actually in the prose.
function literal(text){
  const match=/^([+-]?)(\d{1,6})(?:\.(\d{1,5}))?(%)?$/u.exec(text);
  if(!match)return;
  const [,sign,whole,decimals='',percent]=match;
  const numerator=Number(whole+decimals)*(sign==='-'?-1:1);
  if(Math.abs(numerator)>999999)return;
  return {value:numerator+'/'+10**decimals.length,percent:!!percent};
}
export function computeContrasts(paragraphs,pairs){
  // Presence of both numbers is insufficient. They might belong to different
  // groups, or the author may have described the later version first.
  const observations=new Set();
  for(const paragraph of paragraphs){
    const text=paragraph.replaceAll('，',' ').normalize('NFKC');
    const numbers=[...text.matchAll(/(?<![\d.+\-/])(?<!\d,)[-+]?\d+(?:\.\d+)?%?(?![\d.%/]|,\d)/gu)];
    for(let i=1;i<numbers.length;i++){
      const a=numbers[i-1],b=numbers[i];
      const link=text.slice(a.index+a[0].length,b.index).trim();
      if(/^(?:(?:上升|升|增加|提高|增长|增|降|下降|减少|降低|变|变为|调整)?(?:到|至|为)|→|->|to)$/iu.test(link))
        observations.add(a[0]+'→'+b[0]);
    }
  }
  const results=[];
  for(const pair of pairs){
    const before=pair.before.normalize('NFKC'),after=pair.after.normalize('NFKC');
    if(!observations.has(before+'→'+after))continue;
    const a=literal(before),b=literal(after);
    if(!a||!b||a.percent!==b.percent)continue;
    const delta=rationalDifference(b.value,a.value);
    results.push({label:pair.label,before,after,change:delta+(a.percent?' 个百分点':'')});
  }
  return results;
}

// A small grammar for explicit, unqualified comparisons of absolute changes.
// Ignore ambiguous names, reported hypotheticals and relative changes.
function explicitClaims(paragraphs,changes){
  const claims=[];
  const resolve=subject=>{
    const compact=s=>s.replace(/[\s的]/g,'');
    const matches=changes.filter(({label})=>compact(subject).endsWith(compact(label))||
      compact(subject).replace(/([上中])(?=.)/gu,'').endsWith(compact(label)));
    return matches.length===1?matches[0].label:null;
  };
  const pattern=/^(.+?)(变化幅度|下降幅度|上升幅度|增长幅度|降幅|增幅)(小于|大于|等于)(.+?)(?:的)?\2$/u;
  for(const text of paragraphs)for(const quote of text.split(/[。！？；，,;!?\n]/u)){
    const match=pattern.exec(quote.trim());
    if(!match||/相对|同比|环比|可能|假如|如果|是否|并非|未必|[“”「」]/u.test(quote))continue;
    const left=resolve(match[1]),right=resolve(match[4]);
    if(left&&right&&left!==right)claims.push({quote,left,right,relation:({'小于':'smaller','大于':'larger','等于':'equal'})[match[3]]});
  }
  return claims;
}

export function contrastConflicts(paragraphs,changes){
  const conflicts=[];
  const magnitude=change=>change.split(' ')[0].replace(/^-/,'').split('/').map(BigInt);
  for(const {quote,left,right,relation} of explicitClaims(paragraphs,changes)){
    const [a,b]=[left,right].map(label=>changes.filter(c=>c.label===label));
    if(a.length!==1||b.length!==1||a[0].before.endsWith('%')!==b[0].before.endsWith('%'))continue;
    const index=paragraphs.findIndex(p=>p.includes(quote));
    if(index<0)continue;
    const [n,d=1n]=magnitude(a[0].change),[m,e=1n]=magnitude(b[0].change);
    const truth=n*e===m*d?'equal':n*e<m*d?'smaller':'larger';
    if(relation===truth)continue;
    const finding=[a[0],b[0]].map(c=>c.label+'从 '+c.before+' 到 '+c.after+'，变化 '+c.change).join('。');
    const comparison=left+'的变化幅度'+{smaller:'小于',equal:'等于',larger:'大于'}[truth]+right+'的变化幅度';
    conflicts.push({anchor:'summary/'+index,problem:finding+'。'+comparison+'，原段归因与这项计算冲突。',
      repair:'先核对比较对象和单位。确认后直接改为“'+comparison+'”，写出两项差值，重新解释原因。'});
  }
  return conflicts;
}
