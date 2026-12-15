import { atlasNote,atlasNoteBlocks } from './atlas-notes.mjs';

// Use the plan's order, not object insertion order or the current search filter.
// A cross-link is printed once, after both of its endpoints have appeared.
export function atlasBook(job){
  const plan=job.plan,chapters=[],titles=new Map(),visited=new Set(),printed=new Set();
  if(!plan||job.status!=='complete')throw new Error('请等待知识体系整理完成再导出。');
  const add=(id,title,subtitle='')=>{
    if(!atlasNoteBlocks(job,id)?.length&&!job.notes?.[id])throw new Error('知识体系缺少已保存的正文，请重新打开后核对。');
    chapters.push({id,title,subtitle:subtitle===title?'':subtitle,sourcePages:[],content:atlasNote(job,id).content});
  };
  function visit(id){
    visited.add(id);
    for(const [i,r] of (job.map?.relations||[]).entries()){
      if(printed.has(i)||!visited.has(r.from)||!visited.has(r.to))continue;
      add('relation/'+i,titles.get(r.from)+' → '+titles.get(r.to),'知识关联');
      printed.add(i);
    }
  }
  add('overview','知识全景');
  for(const a of plan.areas){
    titles.set(a.id,a.title);
    add('area/'+a.id,a.title,a.question);
    visit(a.id);
    for(const t of a.topics){
      const key='topic/'+t.id;
      titles.set(t.id,t.title);
      add(key,t.title,t.question);
      const topic=job.areas[a.id].topics.find(c=>c.id===t.id);
      for(const [i,d] of (topic?.details||[]).entries())add(key+'/detail/'+i,d.title,d.question);
      visit(t.id);
    }
  }
  const used=new Set(chapters.flatMap(c=>(atlasNoteBlocks(job,c.id)||[]).flatMap(b=>(b.evidence||[]).map(e=>e.sourceId))));
  const sources=[...used].map(id=>job.sources?.find(s=>s.id===id)).filter(Boolean);
  if(sources.length)chapters.push({id:'references',title:'资料来源',sourcePages:[],content:{type:'doc',
    content:sources.map(s=>({type:'paragraph',content:[
      {type:'text',text:s.title,marks:[{type:'bold'}]},
      ...(/^https?:\/\//i.test(s.url||'')?[{type:'hardBreak'},{type:'text',text:s.url,marks:[{type:'link',attrs:{href:s.url}}]}]:[]),
      ...(s.attribution?[{type:'hardBreak'},{type:'text',text:s.attribution}]:[])
    ]}))}});
  return {entryType:'atlas',title:plan.title,subtitle:job.goal||job.input?.goal||'',intent:'知识体系',pages:[],chapters};
}
