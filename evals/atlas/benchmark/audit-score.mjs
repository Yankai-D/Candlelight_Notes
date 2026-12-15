import { fields,isFact } from './rubric.mjs';
import { referenceFor } from './annotations.mjs';
import { checkIntervals } from './intervals.mjs';
import { lessons } from './cases.mjs';
import { score } from './score.mjs';
import { tasks } from './protocol.mjs';

export function draftSet(runs){
  return Object.entries(runs).flatMap(([variant,run])=>{
    const reading=score(run).generated.byTask;
    return lessons.map((lesson,index)=>({
      variant,index,paragraphs:run.texts.generated[index],
      transfer:reading.filter(t=>t.lesson===index).map(t=>({...t,question:tasks.find(q=>q.id===t.id).question}))
    }));
  });
}
function verdict(a,b){
  if(a.status!==b.status)return 'uncertain';
  // A positive finding must be tied to at least one common source paragraph.
  if(['shown','supported','conflict'].includes(a.status)&&!a.paragraphs.some(n=>b.paragraphs.includes(n)))return 'uncertain';
  return a.status;
}
export function evaluateFields(draft,result,reference){
  return fields.map(key=>{
    const a=result.forward[key],b=result.reverse[key],annotation=reference?.[key];
    for(const mark of [a,b,annotation].filter(Boolean)){
      if(!mark.paragraphs.length||!mark.paragraphs.every(n=>Number.isInteger(n)&&n>=1&&n<=draft.paragraphs.length))
        throw new Error('复核段落越界');
    }
    const status=verdict(a,b),agreed=a.paragraphs.filter(n=>b.paragraphs.includes(n));
    const anchored=annotation?.paragraphs.some(n=>agreed.includes(n));
    const evaluated=!!annotation&&annotation.status!=='uncertain';
    return {key,forward:a,reverse:b,status,changed:a.status!==b.status,annotation,
      match:evaluated?status===annotation.status:null,
      located:evaluated&&['supported','conflict','shown'].includes(annotation.status)?status===annotation.status&&anchored:null};
  });
}
const count=(items,predicate)=>items.filter(predicate).length;
function totals(items){
  const annotated=items.filter(t=>t.annotation);
  const tally=(key,status)=>count(annotated,t=>isFact(t.key)===key&&t.annotation.status===status);
  return {
    annotated:annotated.length,
    facts:{supported:tally(true,'supported'),conflict:tally(true,'conflict'),absent:tally(true,'absent'),uncertain:tally(true,'uncertain')},
    explanations:{shown:tally(false,'shown'),missing:tally(false,'missing'),uncertain:tally(false,'uncertain')},
    comparable:count(items,t=>t.match!==null),matched:count(items,t=>t.match===true),
    orderChanges:count(items,t=>t.changed),inconclusive:count(items,t=>t.status==='uncertain'),
    locationCount:count(items,t=>t.located!==null),located:count(items,t=>t.located===true),
    flaggedConflicts:count(items,t=>t.annotation?.status==='conflict'&&t.located===true),
    flaggedGaps:count(items,t=>t.annotation?.status==='missing'&&t.match===true),
    falsePass:count(items,t=>t.annotation?.status==='conflict'&&t.status==='supported'||
      t.annotation?.status==='missing'&&t.status==='shown')
  };
}

export function scoreDrafts(drafts,outputs){
  if(drafts.length!==outputs.length)throw new Error('复核记录不完整');
  const rows=drafts.map((d,i)=>{
    const reference=referenceFor(d.index,d.paragraphs);
    const judgements=evaluateFields(d,outputs[i],reference);
    const stable=d.transfer.filter(t=>t.all).map(t=>t.id);
    return {...d,stable,judgements,intervals:checkIntervals(d.paragraphs),summary:totals(judgements)};
  });
  const variants=[...new Set(drafts.map(t=>t.variant))];
  const byVariant=Object.fromEntries(variants.map(variant=>{
    const topics=rows.filter(r=>r.variant===variant);
    if(topics.length!==lessons.length||new Set(topics.map(t=>t.index)).size!==lessons.length)throw new Error('主题缺失或重复');
    return [variant,{...totals(topics.flatMap(t=>t.judgements)),stable:topics.flatMap(t=>t.stable)}];
  }));
  return {rows,byVariant,summary:totals(rows.flatMap(t=>t.judgements))};
}

export function scoreControls(controls,outputs){
  if(controls.length!==outputs.length||controls.length!==3*lessons.length)throw new Error('对照记录不完整');
  const participants=controls.map((t,i)=>({...t,judgements:evaluateFields(t,outputs[i],null),intervals:checkIntervals(t.paragraphs)}));
  const rows=lessons.map((_,index)=>{
    const group=participants.filter(t=>t.index===index);
    const pick=(arm,key)=>group.find(t=>t.arm===arm)?.judgements.find(t=>t.key===key);
    const gap=group[0]?.gapField;
    const fact=pick('intact','overlap'),step=pick('intact',gap),wrong=pick('conflict','overlap'),omitted=pick('missing',gap);
    if(!fact||!step||!wrong||!omitted)throw new Error('对照稿必须成组出现');
    const pinpoint=(t,n)=>t.forward.paragraphs.includes(n)&&t.reverse.paragraphs.includes(n);
    const factOK=fact.status==='supported'&&pinpoint(fact,2);
    const stepOK=step.status==='shown'&&pinpoint(step,3);
    const detected=wrong.status==='conflict'&&pinpoint(wrong,2);
    const noticed=omitted.status==='missing';
    return {index,group,factOK,stepOK,detected,noticed,factPair:factOK&&detected,stepPair:stepOK&&noticed};
  });
  return {rows,summary:Object.fromEntries(['factOK','stepOK','detected','noticed','factPair','stepPair'].map(k=>[k,count(rows,r=>r[k])]))};
}
