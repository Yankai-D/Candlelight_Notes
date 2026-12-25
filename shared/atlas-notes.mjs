import { z } from 'zod';
import { noteBlocks } from './note-format.mjs';
import { textOf } from './document.mjs';

export const atlasNoteKey = z.string().regex(/^(overview|area\/[A-Za-z][\w-]*|topic\/[A-Za-z][\w-]*(\/detail\/\d+)?|relation\/\d+)$/).max(160);
const attrs=z.object({id:z.string().max(240).nullable().optional(),level:z.number().int().min(2).max(3).optional(),start:z.number().int().positive().optional(),
  latex:z.string().max(16000).optional(),display:z.boolean().optional(),title:z.string().max(120).optional(),origin:z.enum(['user','ai']).optional(),
  sourcePages:z.array(z.number().int().positive()).max(100).optional(),sourceQuote:z.string().max(12000).optional()});
const node=z.lazy(()=>z.object({type:z.enum(['doc','paragraph','heading','text','math','hardBreak','horizontalRule','bulletList','orderedList','listItem','blockquote','explanation']),
  text:z.string().max(80000).optional(),attrs:attrs.optional(),content:z.array(node).max(2000).optional(),
  marks:z.array(z.object({type:z.enum(['bold','italic','strike','code','link']),attrs:z.object({href:z.string().max(2000).refine(s=>/^(https?:\/\/|mailto:)/i.test(s)),target:z.string().optional(),rel:z.string().optional(),class:z.string().nullable().optional()}).optional()})).max(8).optional(),
}).strict());
export const atlasNoteContent=z.unknown().transform((value,ctx)=>{
  const queue=[[value,0]];let count=0;
  while(queue.length){const [n,depth]=queue.pop();if(++count>5000||depth>16){ctx.addIssue({code:'custom',message:'笔记结构过深或过大'});return z.NEVER;}if(n&&Array.isArray(n.content))for(const c of n.content)queue.push([c,depth+1]);}
  if(JSON.stringify(value)?.length>240000){ctx.addIssue({code:'custom',message:'单个文段内容过大'});return z.NEVER;}
  return value;
}).pipe(node).superRefine((value,ctx)=>{
  const inline=new Set(['text','math','hardBreak']);
  const visit=(n,parent)=>{
    const allowed=parent==='doc'||parent==='blockquote'||parent==='explanation'?['paragraph','heading','bulletList','orderedList','blockquote','explanation','horizontalRule']:parent==='bulletList'||parent==='orderedList'?['listItem']:parent==='listItem'?['paragraph','heading','bulletList','orderedList','blockquote','explanation']:parent==='paragraph'||parent==='heading'?['text','math','hardBreak']:[];
    if(parent&&!allowed.includes(n.type))ctx.addIssue({code:'custom',message:'不兼容的笔记节点层次'});
    if((n.type==='text'&&!n.text)||(n.type==='math'&&!n.attrs?.latex))ctx.addIssue({code:'custom',message:'文字或公式内容为空'});
    if(!inline.has(n.type)&&n.type!=='horizontalRule'&&n.type!=='paragraph'&&!n.content?.length)ctx.addIssue({code:'custom',message:'笔记容器不能为空'});
    for(const child of n.content||[])visit(child,n.type);
  };
  if(value.type!=='doc')ctx.addIssue({code:'custom',message:'笔记根节点必须是 doc'});visit(value,null);
});
export function atlasNoteBlocks(job,key){
  if(key==='overview')return job.map?.overview;
  const [kind,id,,detail]=key.split('/');
  if(kind==='area')return job.areas[id]?.lead;
  if(kind==='relation'){const r=job.map?.relations[Number(id)];return r?[{text:r.explanation}]:undefined;}
  const topic=Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===id);
  return detail===undefined?topic?.summary:topic?.details[Number(detail)]?.blocks;
}
export function atlasNote(job,key){
  const blocks=atlasNoteBlocks(job,key);if(!blocks)throw new Error('这段知识正文尚未生成或不存在');
  if(job.notes?.[key])return job.notes[key];
  return {revision:0,content:{type:'doc',content:atlasOriginalNodes(blocks,key)}};
}
// The original IDs are the stable connection between a note the user can
// rearrange and the actual evidence the writing workflow supplied.
export function atlasOriginalNodes(blocks,key,onAnchor){
  let index=0;
  return blocks.flatMap(block=>{
    function identify(node){
      const n={...node};
      if(['paragraph','heading','bulletList','orderedList','blockquote'].includes(n.type)){
        n.attrs={...n.attrs,id:`${key}:${index++}`};
        onAnchor?.(n.attrs.id,block.evidence||[]);
      }
      if(n.content)n.content=n.content.map(identify);
      return n;
    }
    return noteBlocks(block.text).map(identify);
  });
}
export function atlasNoteAnchor(content,id){
  const find=n=>n.attrs?.id===id?n:(n.content||[]).map(find).find(Boolean);
  const anchor=find(content);if(!anchor)throw new Error('当前段落已变化，请重新选择');return anchor;
}
export function atlasNoteContext(job,key,anchorId,selection){
  const note=atlasNote(job,key),anchor=atlasNoteAnchor(note.content,anchorId),text=textOf(anchor);
  if(selection&&!text.includes(selection))throw new Error('选中文字已变化，请重新选择');
  const ids=new Set((atlasNoteBlocks(job,key)||[]).flatMap(b=>(b.evidence||[]).map(e=>`${e.sourceId}/${e.excerptId}`)));
  const [,id]=key.split('/'),area=job.plan?.areas.find(a=>a.id===id||a.topics.some(t=>t.id===id)),topic=area?.topics.find(t=>t.id===id);
  return {goal:job.input.goal,profile:job.input.profile,title:job.plan?.title,section:key,
    focus:topic?{title:topic.title,question:topic.question,gain:topic.gain}:area?{title:area.title,question:area.question,contribution:area.contribution}:undefined,paragraph:text,selection,
    surrounding:textOf(note.content).slice(0,24000),sources:Object.values(job.research||{}).flatMap(r=>r.sources).flatMap(s=>s.excerpts.filter(e=>ids.has(`${s.id}/${e.id}`)).map(e=>({sourceId:s.id,title:s.title,extent:s.extent,quote:e.quote}))).slice(0,24)};
}
