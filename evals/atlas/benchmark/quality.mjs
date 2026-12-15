import { readFile } from 'node:fs/promises';
import { blindAudit,rubricId } from './audit.mjs';
import { pairAudit,pairsFor,scorePairs } from './pair-audit.mjs';
import { draftSet,scoreDrafts,scoreControls } from './audit-score.mjs';
import { controls } from './controls.mjs';
import { archive,evaluate } from './replay.mjs';
import { variants } from './variants.mjs';

export const auditArchive=async()=>JSON.parse(await readFile(new URL('audit-replay.json',import.meta.url),'utf8'));

export async function evaluateQuality({input,variant='current',prior,live=false,signal,checkpoint}={}){
  const runs={};
  if(!Object.hasOwn(variants,variant))throw new Error('未知写作模板');
  for(const name of input?[variant]:Object.keys(variants)){
    // Revalidate every writer and reader request. This path never invokes
    // the writer, even during a live run of the separate audit.
    const {report}=await evaluate({variant:name,prior:input??await archive(name)});
    runs[name]=report;
  }
  const drafts=draftSet(runs);
  const single=await blindAudit([...drafts,...controls],{prior:prior?.single,live,signal,
    checkpoint:trace=>checkpoint?.({single:trace})});
  const evaluated=scoreDrafts(drafts,single.outputs.slice(0,drafts.length));
  const matched=scoreControls(controls,single.outputs.slice(drafts.length));
  const paired=await pairAudit(pairsFor(drafts,controls),{prior:prior?.paired,live,signal,
    checkpoint:trace=>checkpoint?.({single:single.trace,paired:trace})});
  const comparisons=scorePairs(paired.rows,evaluated.rows);
  const records=[...Object.values(single.trace.records),...Object.values(paired.trace.records)];
  const report={rubricId,model:single.trace.model,evaluated,matched,comparisons,
    usage:{calls:single.calls+paired.calls,tokens:single.tokens+paired.tokens,records:records.length,
      recordedTokens:records.reduce((sum,r)=>sum+r.tokens,0)}};
  return {report,trace:{single:single.trace,paired:paired.trace}};
}
