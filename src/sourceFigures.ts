import { useEffect, useState } from 'react'
import { figurePlan } from '../shared/source-figures.mjs'
import { extractPageFigure } from '../shared/pdf-figures.mjs'
import { researchPDFPages } from '../shared/pdf-sample.mjs'
import { readFile } from './storage'

export type SourceFigure={chapter:string;anchor:string;after:number;caption:string;source:string;page:number;image:string}
type SourceCall=(command:Record<string,unknown>)=>Promise<any>
type Plan={id:string;number:string;source:string;pages:number[];digest?:string;chapter:string;anchor:string;after:number}
type Crop=Pick<SourceFigure,'caption'|'page'|'image'>
const cache=new Map<string,{pending:Promise<Crop|null>;expires:number}>()
const canvas=(width:number,height:number)=>Object.assign(document.createElement('canvas'),{width,height})

async function load(owner:any,item:Plan,call?:SourceCall){
  if(call){
    const asset=await call({command:'resource',id:owner.id,sourceId:item.id})
    if(!asset?.filename?.toLowerCase().endsWith('.pdf'))return
    const bytes=Uint8Array.from(atob(asset.data),c=>c.charCodeAt(0))
    if(item.digest){
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')
      if(hash!==item.digest)return
    }
    return bytes
  }
  let file=await readFile(item.id)
  if(!file&&owner.library&&owner.id===item.id){
    const res=await fetch('/api/library/'+encodeURIComponent(owner.library.id)+'/source')
    if(res.ok&&res.headers.get('content-type')?.includes('application/pdf'))file=await res.blob()
  }
  if(file)return new Uint8Array(await file.arrayBuffer())
}

async function resolveSource(owner:any,items:Plan[],call?:SourceCall){
  const bytes=await load(owner,items[0],call)
  if(!bytes||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')return []
  const {pdfjs}=await import('./pdf')
  const task=pdfjs.getDocument({data:bytes})
  try{
    const pdf=await task.promise,found=new Map<string,Crop>()
    // Atlas research reads these exact pages. Do not expand access beyond
    // the PDF sample that supplied the cited excerpts.
    const sample=researchPDFPages(pdf.numPages)
    for(const item of items){
      for(const pageNumber of call?sample:item.pages){
        if(pageNumber<1||pageNumber>pdf.numPages)continue
        const page=await pdf.getPage(pageNumber).catch(()=>null)
        if(!page)continue
        try{
          const crop=await extractPageFigure(page,item.number,canvas)
          if(crop&&crop.image.length<=1600000){
            found.set(item.number,{...crop,page:pageNumber})
            break
          }
        }catch{/* A damaged figure does not block the text or later pages. */}
        finally{page.cleanup()}
      }
    }
    return items.map(item=>found.get(item.number)||null)
  }finally{await task.destroy()}
}

export async function sourceFigures(owner:any,call?:SourceCall):Promise<SourceFigure[]>{
  if(!owner||owner.demo||!call&&owner.kind!=='pdf'&&owner.entryType!=='note')return []
  let plan:Plan[]
  try{plan=figurePlan(owner,!!call) as Plan[]}catch{return []}
  const results:SourceFigure[]=[]
  let length=0
  for(const id of new Set(plan.map(item=>item.id))){
    const items=plan.filter(item=>item.id===id)
    const key=(item:Plan)=>JSON.stringify([owner.id,owner.createdAt,owner.edition,item.id,item.digest,item.number,item.pages])
    const missing=items.filter(t=>(cache.get(key(t))?.expires??0)<=Date.now())
    if(missing.length){
      const run=resolveSource(owner,missing,call).catch(()=>[])
      missing.forEach((item,i)=>{
        const k=key(item),pending=run.then(rows=>rows[i]||null)
        const entry={pending,expires:Infinity}
        cache.set(k,entry)
        // A caption without a usable crop shouldn't cause a full PDF scan
        // for every edit. Missing files may become available again sooner.
        void run.then(rows=>{if(!rows[i])entry.expires=Date.now()+(rows.length?60000:3000)})
      })
    }
    for(const item of items){
      const crop=await cache.get(key(item))?.pending
      if(!crop||length+crop.image.length>12*1024*1024||results.length>=120)continue
      length+=crop.image.length
      results.push({...crop,chapter:item.chapter,after:item.after,anchor:item.anchor,source:(item.source||'原始资料').slice(0,450)})
    }
    while(cache.size>40)cache.delete(cache.keys().next().value!)
  }
  return results
}

export function useSourceFigures(owner:any,call?:SourceCall){
  const [state,setState]=useState<{id:string;items:SourceFigure[]}>()
  const identity=owner?JSON.stringify([owner.id,owner.activeNotebookId,owner.edition,owner.createdAt]):''
  useEffect(()=>{
    let active=true
    if(!owner||call&&owner.status!=='complete')return
    const timer=setTimeout(()=>void sourceFigures(owner,call).then(items=>{
      if(active)setState({id:identity,items})
    }).catch(()=>{if(active)setState(undefined)}),240)
    return()=>{active=false;clearTimeout(timer)}
  // Navigation replaces the document wrapper and active notebook snapshot
  // but does not change the immutable source pages or edited chapters.
  },[identity,owner?.status,owner?.revision,owner?.title,owner?.kind,owner?.pages,owner?.chapters,owner?.notes,owner?.sources])
  return state&&state.id===identity?state.items:[]
}
