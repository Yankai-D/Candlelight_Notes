import { z } from 'zod';

export const positionsKey='reading-positions-v1';
const id=z.string().min(1).max(320);
export const positionSchema=z.object({
  id,notebook:id,createdAt:z.number(),revision:z.number().int().nonnegative(),
  currentChapter:id,currentPage:z.number().int().positive(),
  readingAnchor:z.object({chapterId:id,blockId:z.string().max(320),fraction:z.number().min(0).max(1)}).strict().optional(),
}).strict();

export function readingPosition(doc){
  const {id,createdAt,revision,currentChapter,currentPage,readingAnchor}=doc;
  return {id,createdAt,revision,notebook:doc.activeNotebookId,currentChapter,currentPage,readingAnchor};
}
export function forgetPositions(records,id){
  return Array.isArray(records)?records.filter(p=>p?.id!==id):[];
}
export function rememberPosition(records,input){
  const point=positionSchema.parse(input);
  return [...(Array.isArray(records)?records:[]).filter(p=>p&&(p.id!==point.id||p.notebook!==point.notebook)),point];
}
export function restorePositions(documents,records){
  if(!Array.isArray(records)||!records.length)return documents;
  const lookup=new Map();
  for(const value of records){
    const result=positionSchema.safeParse(value);
    if(result.success){
      const p=result.data;
      if(!lookup.has(p.id))lookup.set(p.id,[]);
      lookup.get(p.id).push(p);
    }
  }
  return documents.map(original=>{
    if(original.storageIssue||!original.notebooks)return original;
    let doc=original;
    for(const p of lookup.get(doc.id)||[]){
      const note=doc.notebooks[p.notebook];
      if(!note||doc.createdAt!==p.createdAt||note.revision!==p.revision)continue;
      const chapter=note.chapters.find(c=>c.id===p.currentChapter);
      if(!chapter||!doc.pages.some(page=>page.number===p.currentPage))continue;
      if(p.readingAnchor&&p.readingAnchor.chapterId!==chapter.id)continue;
      const position={currentPage:p.currentPage,currentChapter:p.currentChapter,readingAnchor:p.readingAnchor};
      doc={...doc,...(doc.activeNotebookId===p.notebook?position:{}),notebooks:{...doc.notebooks,[p.notebook]:{...note,...position}}};
    }
    return doc;
  });
}
