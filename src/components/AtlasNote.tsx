import { useEffect, useRef, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/core'
import { MessageCircle, Sparkles, StickyNote, X } from 'lucide-react'
import { NoteEditor } from './NoteEditor'
import type { SourceFigure } from '../sourceFigures'
import { CourseSamplePreview } from './CourseSamplePreview'
import { atlasNote } from '../../shared/atlas-notes.mjs'
import { mathText } from '../../shared/math-syntax.mjs'
import type { SelectionContext } from '../types'

type SavedNote={revision:number;content:JSONContent;updatedAt?:number}
type Props={job:any;noteKey:string;call:(body:Record<string,unknown>)=>Promise<any>;configured:boolean;onSettings:()=>void;onSaved:(key:string,note:SavedNote,atlasRevision:number)=>void;register:(key:string,flush:((navigation?:boolean)=>Promise<void>)|null)=>void}
const empty:SelectionContext={from:0,to:0,text:'',anchorId:'',label:''}
export function AtlasNote({job,noteKey,call,configured,onSettings,onSaved,register,figures}:Props & {figures?:SourceFigure[]}){
  const storageKey=`candlelight.atlas-draft.${job.id}.${noteKey}`
  const initial=useRef<SavedNote>(atlasNote(job,noteKey))
  const [draft,setDraft]=useState<JSONContent|null>(()=>{try{return JSON.parse(localStorage.getItem(storageKey)||'null')?.content||null}catch{return null}})
  const [content,setContent]=useState<JSONContent>(initial.current.content),[status,setStatus]=useState(''),[error,setError]=useState('')
  const [context,setContext]=useState(empty),[composer,setComposer]=useState(false),[instruction,setInstruction]=useState(''),[mode,setMode]=useState<'question'|'rewrite'>('question')
  const [thinking,setThinking]=useState(false),[proposal,setProposal]=useState<any>(null)
  const editor=useRef<Editor|null>(null),mounted=useRef(true),latest=useRef(content),revision=useRef(initial.current.revision),saved=useRef(JSON.stringify(content))
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null),worker=useRef<Promise<void>|null>(null),pending=useRef<any>(null),callbacks=useRef({call,onSaved});callbacks.current={call,onSaved}
  const locked=job.status==='running'||!!draft||thinking||!!proposal
  const incoming=atlasNote(job,noteKey),incomingKey=JSON.stringify(incoming.content)
  useEffect(()=>{
    if(!draft&&!pending.current&&!worker.current&&JSON.stringify(latest.current)===saved.current&&incoming.revision>=revision.current){
      latest.current=incoming.content;saved.current=incomingKey;revision.current=incoming.revision;setContent(incoming.content)
    }
  },[incomingKey,incoming.revision])
  function draftCopy(){
    try{localStorage.setItem(storageKey,JSON.stringify({content:latest.current,revision:revision.current}));return true}
    catch{if(mounted.current)setError('本地草稿空间不足，请保持页面打开直到保存成功。');return false}
  }
  async function saveMutation(body:Record<string,unknown>){
    try{return await callbacks.current.call(body)}
    catch(e){
      if((e as {code?:string}).code!=='LOCAL_SERVICE_UNAVAILABLE')throw e
      // Only replay the exact idempotent note mutation. Never retry an AI edit.
      await new Promise(resolve=>setTimeout(resolve,350))
      return callbacks.current.call(body)
    }
  }
  function flush():Promise<void>{
    if(timer.current){clearTimeout(timer.current);timer.current=null}
    if(worker.current)return worker.current
    if(!pending.current&&JSON.stringify(latest.current)===saved.current)return Promise.resolve()
    worker.current=(async()=>{
      while(pending.current||JSON.stringify(latest.current)!==saved.current){
        const body=pending.current||{command:'note-save',id:job.id,key:noteKey,revision:revision.current,mutationId:crypto.randomUUID(),content:structuredClone(latest.current)}
        pending.current=body;if(mounted.current){setStatus('正在保存…');setError('')}
        const r=await saveMutation(body);revision.current=r.note.revision;saved.current=JSON.stringify(body.content);pending.current=null
        callbacks.current.onSaved(noteKey,r.note,r.atlasRevision)
      }
      try{localStorage.removeItem(storageKey)}catch{}
      if(mounted.current)setStatus('已保存')
    })().catch(e=>{draftCopy();if(mounted.current){setStatus('尚未保存');setError(e.message)}throw e}).finally(()=>{worker.current=null})
    return worker.current
  }
  async function finish(navigation=false){
    // A failed write has a pending mutation but no worker. Do not submit it
    // again on each node switch or during unmount. Only leave with a safe draft.
    if(navigation&&pending.current&&!worker.current&&draftCopy())return
    try{await flush()}catch(e){if(!navigation||!draftCopy())throw e}
  }
  function change(value:JSONContent){
    const key=JSON.stringify(value)
    if(key===JSON.stringify(latest.current))return
    latest.current=value;setContent(value)
    if(timer.current)clearTimeout(timer.current)
    if(key===saved.current&&!pending.current&&!worker.current){
      try{localStorage.removeItem(storageKey)}catch{}
      setStatus('');setError('');return
    }
    draftCopy();setStatus('正在保存…')
    timer.current=setTimeout(()=>void flush().catch(()=>{}),500)
  }
  useEffect(()=>{
    mounted.current=true
    register(noteKey,finish)
    const leave=(e:BeforeUnloadEvent)=>{if(JSON.stringify(latest.current)!==saved.current){draftCopy();e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',leave)
    return()=>{mounted.current=false;register(noteKey,null);window.removeEventListener('beforeunload',leave);if(timer.current)clearTimeout(timer.current);void finish(true).catch(()=>{})}
  },[])
  function anchorRange(selection:SelectionContext):{from:number;to:number}|null{
    const ed=editor.current;if(!ed||ed.isDestroyed)return null
    const target=selection.paragraphId||selection.anchorId
    const ranges:{from:number;to:number}[]=[]
    ed.state.doc.descendants((node,pos)=>{
      if(!target||node.attrs.id!==target)return
      if(selection.paragraphId && ed.state.doc.resolve(pos).node(1)?.attrs.id!==selection.anchorId)return
      ranges.push({from:pos,to:pos+node.nodeSize})
      return false
    })
    return ranges.length===1?ranges[0]:null
  }
  function addPaper(body?:JSONContent[],title='我的小纸条',selection=context){
    const ed=editor.current,range=anchorRange(selection);if(!ed)return false
    if(!range&&(body||selection.anchorId)){setError('原段落已变化，请重新选择。');return false}
    return ed.chain().focus().insertContentAt(range?.to??ed.state.doc.content.size,{type:'explanation',attrs:{id:crypto.randomUUID(),title,origin:body?'ai':'user'},content:body||[{type:'paragraph'}]}).run()
  }
  async function ask(){
    if(!configured){onSettings();return}if(!instruction.trim()||!context.anchorId||thinking)return
    const selection={...context}
    setThinking(true);setError('')
    try{
      await flush()
      const current=JSON.stringify(latest.current)
      const result=await callbacks.current.call({command:'note-edit',id:job.id,key:noteKey,revision:revision.current,mode,anchorId:selection.text?selection.anchorId:selection.paragraphId||selection.anchorId,selection:selection.text,instruction:instruction.trim()})
      if(mounted.current)setProposal({...result.proposal,selectionContext:selection,base:current})
    }catch(e){if(mounted.current)setError((e as Error).message)}finally{if(mounted.current)setThinking(false)}
  }
  function apply(){
    const ed=editor.current;if(!ed||!proposal)return
    if(JSON.stringify(latest.current)!==proposal.base){setError('正文已变化，建议未写入；请关闭预览后重新提问。');return}
    if(proposal.mode==='question'){
      if(!addPaper(proposal.content.content,proposal.title,proposal.selectionContext))return
    }
    else if(proposal.selectionContext.text){
      const {from,to,text}=proposal.selectionContext
      if(ed.state.doc.textBetween(from,to,'\n',mathText)!==text){setError('选区已变化，请重新选择。');return}
      ed.chain().focus().command(({tr})=>{const marks=tr.doc.resolve(from).marks().map(mark=>mark.toJSON());tr.replaceWith(from,to,proposal.content.content[0].content.map((node:JSONContent)=>ed.schema.nodeFromJSON(node.type==='text'?{...node,marks:[...marks.filter(mark=>!node.marks?.some(m=>m.type===mark.type)),...(node.marks||[])]}:node)));return true}).run()
    }else{const range=anchorRange(proposal.selectionContext);if(!range){setError('段落已变化，请重新选择。');return}const target=ed.state.doc.nodeAt(range.from)?.type.name==='explanation'?{from:range.from+1,to:range.to-1}:range;ed.chain().focus().insertContentAt(target,proposal.content.content).run()}
    setProposal(null);setComposer(false);setInstruction('');setContext(empty)
    ed.commands.setTextSelection(ed.state.selection.to)
    ed.commands.command(({tr,dispatch})=>{dispatch?.(tr.setMeta('reading-tree-clear-selection',true).setMeta('addToHistory',false));return true})
  }
  return <section className="atlas-note" data-note-key={noteKey}>
    {draft&&<div className="atlas-draft" role="status"><p>发现这段正文尚未保存的本机草稿。当前显示的是已保存版本。</p><button onClick={()=>{const value=draft;setDraft(null);change(value)}}>恢复草稿</button><button onClick={()=>{localStorage.removeItem(storageKey);setDraft(null)}}>使用已保存版本</button></div>}
    <NoteEditor content={content} figures={figures} identity={`${job.id}/${noteKey}`} onChange={change} onSelection={setContext} onReady={ed=>{editor.current=ed}} onAddNote={()=>addPaper()} readOnly={locked} toolbar={composer&&!locked} highlight={context.text?{from:context.from,to:context.to}:undefined}/>
    <div className="atlas-note-tools"><span role="status">{job.status==='running'?'暂停整理后可编辑':status||'正文可直接编辑'}</span><button disabled={job.status==='running'||!!draft} aria-expanded={composer} onClick={()=>{setComposer(!composer);if(!context.anchorId){const first=editor.current?.state.doc.firstChild;setContext({...empty,anchorId:first?.attrs.id||'',label:first?.textContent.slice(0,46)||''})}}}><MessageCircle size={13}/>提问 / 编辑</button></div>
    {composer&&<div className="atlas-note-compose">
      <div className="atlas-note-target"><span>{context.text?`已选中：${context.text}`:context.label?`当前段落：${context.label}`:'请把光标放到需要讨论的段落'}</span><button aria-label="关闭协作编辑" disabled={thinking} onClick={()=>{setComposer(false);setProposal(null)}}><X size={14}/></button></div>
      {!proposal?<><label>操作<select aria-label="知识笔记操作" value={mode} disabled={thinking} onChange={e=>setMode(e.target.value as typeof mode)}><option value="question">提问 / 讲解小纸条</option><option value="rewrite">改写选中内容</option></select></label><textarea aria-label="知识笔记要求" value={instruction} disabled={thinking} maxLength={4000} onChange={e=>setInstruction(e.target.value)} placeholder="哪里没明白，或者希望怎样修改？"/><div className="atlas-note-actions"><button disabled={thinking} onClick={()=>addPaper()}><StickyNote size={13}/>自己写纸条</button><button className="primary" disabled={thinking||!instruction.trim()||!context.anchorId} onClick={()=>void ask()}><Sparkles size={13}/>{thinking?'正在推敲…':configured?'发送请求':'连接模型'}</button></div></>:<div className="atlas-note-preview"><CourseSamplePreview paragraphs={proposal.paragraphs.map((text:string,i:number)=>({id:String(i),text}))}/><div className="atlas-note-actions"><button onClick={()=>setProposal(null)}>放弃建议</button><button className="primary" onClick={apply}>{proposal.mode==='question'?'贴入小纸条':'写入正文'}</button></div></div>}
    </div>}
    {error&&<div className="atlas-note-error" role="alert">{error}{status==='尚未保存'&&<button onClick={()=>void flush().catch(()=>{})}>重新保存</button>}</div>}
  </section>
}
