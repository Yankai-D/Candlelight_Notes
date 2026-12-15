import { arms,modes,tasks,suite } from './protocol.mjs';
import { lessons,probes } from './cases.mjs';

function check(row,probe,index){
  for(const field of ['decision','reason']){
    if(!Number.isInteger(row[field])||row[field]<0||row[field]>2)throw new Error('选项越界 '+row.id);
  }
  const [decision,reason]=probe.keys[index];
  const choiceCorrect=row.decision===decision,reasonCorrect=row.reason===reason;
  return {...row,choiceCorrect,reasonCorrect,pass:choiceCorrect&&reasonCorrect};
}
const changed=(a,b)=>a.decision!==b.decision||a.reason!==b.reason;
const count=(items,test)=>items.filter(test).length;
export function score(run){
  if(run.suite!==suite)throw new Error('题库或读者协议版本不同。');
  const rows=new Map();
  for(const row of run.answers){
    const key=[row.arm,row.mode,row.id].join('/');
    if(rows.has(key))throw new Error('重复作答 '+key);
    rows.set(key,row);
  }
  if(rows.size!==tasks.length*arms.length*modes.length)throw new Error('评测记录不完整。');
  return Object.fromEntries(arms.map(arm=>{
    const byTask=tasks.map(({id,lesson,index})=>{
      const answers=modes.map(mode=>{
        const row=rows.get([arm,mode,id].join('/'));
        if(!row)throw new Error('缺少作答 '+id);
        return check(row,probes[lesson],index);
      });
      const [solo,batch,...rotated]=answers;
      return {id,lesson,solo:solo.pass,batch:batch.pass,all:answers.every(a=>a.pass),
        fragile:answers.some(a=>a.pass)&&answers.some(a=>!a.pass),
        batchChange:changed(solo,batch),orderChange:rotated.some(a=>changed(a,batch)),
        weakReason:answers.some(a=>a.choiceCorrect&&!a.reasonCorrect)};
    });
    const pairs=lessons.map((lesson,i)=>byTask.filter(t=>t.lesson===i).every(t=>t.all));
    const totals=Object.fromEntries(['solo','batch','all','fragile','batchChange','orderChange','weakReason']
      .map(metric=>[metric,count(byTask,t=>t[metric])]));
    return [arm,{...totals,pairs:count(pairs,Boolean),byTask}];
  }));
}

export function stableChanges(before,after){
  const gained=[],lost=[];
  for(const a of before.byTask){
    const b=after.byTask.find(t=>t.id===a.id);
    if(a.all!==b.all)(b.all?gained:lost).push(a.id);
  }
  return {gained,lost};
}
export function delta(before,after){
  return {...stableChanges(before,after),batchChange:after.batchChange-before.batchChange,orderChange:after.orderChange-before.orderChange};
}
export function compare(before,after){
  if(before.model!==after.model)throw new Error('对照需要使用相同的模型。');
  const a=score(before),b=score(after);
  return Object.fromEntries(arms.map(arm=>[arm,delta(a[arm],b[arm])]));
}
