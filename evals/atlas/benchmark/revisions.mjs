import { readFile } from 'node:fs/promises';
import { applications,applicationRequest } from './application-cases.mjs';
import { inspectRules } from './rule-probes.mjs';
import { archive,evaluate } from './replay.mjs';
import { auditSession } from './audit-log.mjs';
import { edits } from './editorial.mjs';
import { score,stableChanges } from './score.mjs';
import { digest,suite,modes,groups,readerRequest } from './protocol.mjs';

export const conditions=['none','source','original','edited'];
export const revisionId=digest({suite,applications,edits,conditions,
  example:applicationRequest(applications[0],0,[]).messages});
export const revisionArchive=async()=>JSON.parse(await readFile(new URL('revision-replay.json',import.meta.url),'utf8'));

const valid=x=>x===null||Number.isSafeInteger(x);
const count=(list,fn)=>list.filter(fn).length;
export function scoreApplications(rows,arms=conditions,problems=applications){
  const topics=[...new Set(problems.map(t=>t.lesson))];
  if(!topics.length||!arms.length||new Set(arms).size!==arms.length||new Set(problems.map(t=>t.id)).size!==problems.length||
    topics.some(i=>problems.filter(t=>t.lesson===i).length!==2))throw new Error('应用题必须成组计分');
  const index=new Map();
  for(const {id,condition,form,values,evidence} of rows){
    const key=[id,condition,form].join('/');
    if(index.has(key)||!arms.includes(condition)||!problems.some(task=>task.id===id)||
        ![0,1].includes(form)||!Array.isArray(values)||values.length!==2||!valid(values[0])||!valid(values[1]))
      throw new Error('无效或重复的应用题记录 '+key);
    index.set(key,{values,evidence});
  }
  if(index.size!==arms.length*problems.length*2)throw new Error('应用题记录数量不符');
  return Object.fromEntries(arms.map(condition=>{
    const byTask=problems.map(({id,key,lesson})=>{
      const forms=[0,1].map(form=>{
        const row=index.get([id,condition,form].join('/'));
        if(!row)throw new Error('缺少应用题记录 '+id);
        const {values,evidence}=row;
        const first=values[0]===key[0],second=values[1]===key[1];
        return {values,evidence,first,second,pass:first&&second};
      });
      return {id,lesson,forms,all:forms.every(t=>t.pass),first:forms.every(t=>t.first),second:forms.every(t=>t.second),
        changed:forms[0].values.some((v,i)=>v!==forms[1].values[i])};
    });
    const totals=Object.fromEntries(['all','first','second','changed'].map(k=>[k,count(byTask,t=>t[k])]));
    // In each pair at least one correct value changes. A repeated prediction
    // in both phrasings can never solve both cases, even when it scores 1/2.
    const byLesson=topics.map(i=>{
      const [left,right]=byTask.filter(t=>t.lesson===i);
      const same=left.forms.every(({values},j)=>values.every((v,k)=>v===right.forms[j].values[k]));
      return {lesson:i,pair:left.all&&right.all,same};
    });
    return [condition,{byTask,byLesson,...totals,pairs:count(byLesson,r=>r.pair),same:count(byLesson,r=>r.same)}];
  }));
}

const changes=summary=>Object.fromEntries(conditions.slice(0,-1)
  .map(name=>[name,stableChanges(summary[name],summary.edited)]));

export async function evaluateRevisions({prior,live=false,checkpoint,signal}={}){
  // Recover every baseline answer through the original request and validator.
  // Only the edited condition needs additional calls on the original probes.
  const {report:base}=await evaluate({prior:await archive('current')});
  const texts={none:base.texts.none,source:base.texts.source,original:base.texts.generated,edited:edits};
  const {request,usage}=auditSession({revisionId},512,{prior,live,checkpoint,signal});
  const answers=base.answers.filter(r=>r.arm!=='generated');
  for(const mode of modes)for(const group of groups(mode)){
    const rows=await request(readerRequest(group,edits,mode));
    answers.push(...rows.map(r=>({...r,mode,arm:'generated'})));
  }
  const old=score(base),next=score({suite,answers});
  const choices={none:old.none,source:old.source,original:old.generated,edited:next.generated};
  async function apply(withEvidence){
    const observations=[];
    for(const task of applications)for(const form of [0,1])for(const condition of conditions){
      const answer=await request(applicationRequest(task,form,texts[condition][task.lesson],withEvidence));
      observations.push({id:task.id,condition,form,...answer});
    }
    return scoreApplications(observations);
  }
  const applied=await apply(false),evidenced=await apply(true);
  const rules=await inspectRules(texts,request);
  const records=Object.values(usage.trace.records);
  const report={revisionId,model:base.model,texts,choices,applied,evidenced,rules,
    choiceAnswers:[...base.answers,...answers.filter(r=>r.arm==='generated').map(r=>({...r,arm:'edited'}))]
      .map(({arm,...r})=>({...r,condition:arm==='generated'?'original':arm})),
    changes:{choices:changes(choices),applied:changes(applied),evidenced:changes(evidenced),
      format:Object.fromEntries(conditions.map(name=>[name,stableChanges(applied[name],evidenced[name])]))},
    usage:{calls:usage.calls,tokens:usage.tokens,records:records.length,recordedTokens:records.reduce((n,t)=>n+t.tokens,0)}};
  return {report,trace:usage.trace};
}
