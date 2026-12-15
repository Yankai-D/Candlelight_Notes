import { z } from 'zod';
import { atlasTopicSchema,parseAtlas } from '../../shared/knowledge-atlas.mjs';

function paragraphs(topic){
  return [
    ...topic.summary.map((b,i)=>({anchor:'summary/'+i,block:b})),
    ...topic.details.flatMap((d,i)=>d.blocks.map((b,j)=>({anchor:'details/'+i+'/blocks/'+j,block:b}))),
  ];
}

export function revisionTargets(current,issues){
  const entries=paragraphs(current),byAnchor=new Map();
  for(const issue of issues){
    const target=entries.find(p=>p.block.text.includes(issue.quote));
    if(!target)throw new Error('修订意见已经无法定位到当前主题');
    if(!byAnchor.has(target.anchor))byAnchor.set(target.anchor,{anchor:target.anchor,original:target.block.text,requests:[]});
    byAnchor.get(target.anchor).requests.push({problem:issue.problem,repair:issue.repair});
  }
  return [...byAnchor.values()];
}

export function patchSchema(targets,sources){
  const refs=sources?.filter(s=>s.excerpts.length);
  let replacement=atlasTopicSchema.shape.summary;
  if(refs){
    const block=replacement.element;
    if(!refs.length)replacement=z.array(block.omit({evidence:true}).extend({basis:z.enum(['synthesis','illustration'])})).min(1).max(16);
    else{
      const choices=refs.map(s=>z.object({sourceId:z.literal(s.id),excerptId:z.enum(s.excerpts.map(e=>e.id))}).strict());
      replacement=z.array(block.extend({evidence:z.array(choices.length===1?choices[0]:z.union(choices)).max(8)})).min(1).max(16);
    }
  }
  return z.object({edits:z.array(z.object({
    anchor:z.enum(targets.map(t=>t.anchor)),replacement,
  }).strict()).max(targets.length)}).strict();
}

export function applyAtlasRevision(current,issues,raw,sources){
  const {edits}=parseAtlas(patchSchema(revisionTargets(current,issues),sources),raw);
  const replacements=new Map(edits.map(e=>[e.anchor,e.replacement.map(b=>({...b,evidence:b.evidence||[]}))]));
  if(replacements.size!==edits.length)throw new Error('每个原段落只允许修订一次');
  // Apply all positions against the same input even when a paragraph splits.
  const compact=text=>text.replace(/\s+/gu,'');
  const replace=(blocks,prefix)=>blocks.flatMap((b,i)=>{
    const edited=replacements.get(prefix+i);
    if(!edited)return [b];
    const proposed=compact(edited.map(part=>part.text).join(''));
    const original=compact(b.text);
    // Relabelling a paragraph, or echoing its unedited neighbour verbatim,
    // does not fix a content issue. Preserve genuine citation changes.
    if(proposed===original&&JSON.stringify(edited.flatMap(part=>part.evidence))===JSON.stringify(b.evidence))return [b];
    if(i>0&&!replacements.has(prefix+(i-1))&&proposed===compact(blocks[i-1].text)+original)return [b];
    if(i+1<blocks.length&&!replacements.has(prefix+(i+1))&&proposed===original+compact(blocks[i+1].text))return [b];
    return edited;
  });
  return {...current,summary:replace(current.summary,'summary/'),
    details:current.details.map((d,i)=>({...d,blocks:replace(d.blocks,'details/'+i+'/blocks/')}))};
}
