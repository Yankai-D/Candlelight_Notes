import { textOf } from './document.mjs';
import { atlasNoteBlocks,atlasOriginalNodes } from './atlas-notes.mjs';
import { atlasBook } from './atlas-book.mjs';

// The writer selects a visual by referring to its real number in prose.
// Only source-bound locators leave this planner. No model-supplied URLs,
// coordinates, document identifiers or image payloads are accepted.
const marker=/(?:\bfig(?:ure)?\.?|图)\s*([a-z]?\d+(?:[.-]\d+)*)(?![\da-z])/giu;
export function figureNumbers(text){
  return [...new Set([...String(text||'').normalize('NFKC').matchAll(marker)].map(m=>m[1].toLowerCase()))];
}
export const figureInstruction='仅当看图能帮助读者分辨文字难以交代的空间结构、过程或趋势时才引用原图。先讲清结论，再在该段自然写出原文的准确图号，交代读者要比较什么、这如何影响判断。正文即使没有图也要独立可读。使用图注或明确给出该图号的来源定位。不推测未读到的图像细节，不输出链接、坐标、图片或占位符。纯装饰或重复文字的图略过。';

function atlasAnchors(job,key){
  const map=new Map();
  atlasOriginalNodes(atlasNoteBlocks(job,key)||[],key,(id,evidence)=>map.set(id,evidence));
  return map;
}

export function figurePlan(document,atlas=false){
  if(!document||atlas&&document.status!=='complete')return [];
  const book=atlas?atlasBook(document):document;
  const pages=new Map(book.pages.map(p=>[p.number,p])),seen=new Set(),jobs=[];
  for(const chapter of book.chapters){
    const anchors=atlas?atlasAnchors(document,chapter.id):null;
    for(const [after,n] of (chapter.content?.content||[]).entries()){
      if(!['paragraph','blockquote','bulletList','orderedList'].includes(n.type))continue;
      const anchor=n.attrs?.id||'',text=textOf(n),explicit=figureNumbers(text);
      const refs=anchors?.get(anchor)||[];
      const excerpts=refs.flatMap(e=>(document.evidence||[]).filter(s=>s.id===e.sourceId)
        .flatMap(s=>s.excerpts.filter(x=>x.id===e.excerptId).map(x=>({id:s.id,quote:x.quote}))));
      const implicit=figureNumbers(atlas?excerpts.map(x=>x.quote).join(' '):n.attrs?.sourceQuote);
      const numbers=explicit.length?explicit:implicit.length===1&&/如图|图中|图示|示意图|架构图|流程图|曲线|热力图/.test(text)?implicit:[];
      for(const number of numbers){
        let candidates=[];
        if(atlas){
          for(const e of excerpts){
            const source=document.sources.find(s=>s.id===e.id);
            if(source?.importable&&source.pdf&&source.level==='body'&&figureNumbers(e.quote).includes(number))
              candidates.push({id:e.id,source:source.title,digest:source.digest||'',pages:[]});
          }
        }else{
          const ids=n.attrs?.sourcePages?.length?n.attrs.sourcePages:chapter.sourcePages||[];
          for(const id of ids){
            const p=pages.get(id);
            if(!p||!figureNumbers(p.text).includes(number))continue;
            candidates.push({id:p.sourceId||book.id,source:p.sourceTitle||book.title,pages:[p.sourcePage||p.number]});
          }
        }
        const ids=new Set(candidates.map(c=>c.id));
        if(ids.size!==1)continue;
        const [source]=candidates,identity=source.id+'/'+number;
        if(seen.has(identity))continue;
        seen.add(identity);
        jobs.push({...source,number,pages:[...new Set(candidates.flatMap(c=>c.pages))],chapter:chapter.id,anchor,after});
      }
    }
  }
  return jobs;
}
