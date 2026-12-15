import { readFile } from 'node:fs/promises';
import { writeDraft } from './protocol.mjs';
import { applications,applicationRequest } from './application-cases.mjs';
import { evaluateRevisions,revisionArchive,scoreApplications } from './revisions.mjs';
import { deepseekSession } from './deepseek-session.mjs';
import { auditRequest,blindAudit } from './audit.mjs';
import { auditArchive } from './quality.mjs';
import { evaluateFields } from './audit-score.mjs';
import { referenceFor } from './annotations.mjs';

export const deepseekArchive=async()=>JSON.parse(await readFile(new URL('deepseek-replay.json',import.meta.url),'utf8'));
export const topics=[4,5];
export const problems=applications.filter(t=>topics.includes(t.lesson));
export const arms=['source','original','edited','fresh'];

export async function studyDeepSeek(options={}){
  const {request,trace,usage}=deepseekSession(options);
  const {report:baseline}=await evaluateRevisions({prior:await revisionArchive()});
  const texts={},review=[],responses=[],local=[];
  const {single}=await auditArchive();
  for(const index of topics){
    const fresh=await writeDraft(index,'current',(key,req)=>request('write',req,key.endsWith('-correction')));
    const {source,original,edited}=baseline.texts;
    texts[index]={source:source[index],original:original[index],edited:edited[index],fresh};
  }
  options.progress?.('writing',usage());
  // The exact same fixed drafts are graded by both readers. The new draft
  // gets no synthetic local score and cannot borrow an old annotation.
  for(const task of problems){
    for(const form of [0,1]){
      for(const condition of arms){
        const paragraphs=texts[task.lesson][condition];
        const answer=await request('apply',applicationRequest(task,form,paragraphs));
        responses.push({id:task.id,form,condition,...answer});
        if(condition!=='fresh'){
          const row=baseline.applied[condition].byTask.find(t=>t.id===task.id);
          local.push({id:task.id,form,condition,values:row.forms[form].values});
        }
      }
    }
    options.progress?.(task.id,usage());
  }
  for(const index of topics){
    const paragraphs=texts[index].original;
    const forward=await request('audit',auditRequest(index,paragraphs,'forward'));
    const reverse=await request('audit',auditRequest(index,paragraphs,'reverse'));
    const {outputs}=await blindAudit([{index,paragraphs}],{prior:single});
    const reference=referenceFor(index,paragraphs);
    if(!reference)throw new Error('原稿已变化，不能复用标注。');
    const judgements=evaluateFields({paragraphs},{forward,reverse},reference);
    review.push({index,judgements,local:evaluateFields({paragraphs},outputs[0],reference)});
  }
  const report={model:trace.model,localModel:baseline.model,texts,review,
    applied:scoreApplications(responses,arms,problems),
    local:scoreApplications(local,arms.slice(0,3),problems),usage:usage()};
  options.progress?.('complete',report.usage);
  return {report,trace};
}
