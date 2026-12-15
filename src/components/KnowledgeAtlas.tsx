import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Check, Download, ExternalLink, GitBranch, LoaderCircle, Pause, Play, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import type { Knowledge } from '../types'
import { Modal } from './Modal'
import { CourseSamplePreview } from './CourseSamplePreview'
import { AtlasNote } from './AtlasNote'
import { sourceFigures,useSourceFigures } from '../sourceFigures'
import { exportAtlasPDF } from '../storage'
import { readVisualTheme } from '../theme'
import '../knowledge-atlas.css'

type Block={text:string;basis:string;evidence:{sourceId:string;excerptId:string}[]}
type Topic={id:string;title:string;question:string;gain:string}
type Area={id:string;title:string;question:string;contribution:string;topics:Topic[]}
type Content={id:string;summary:Block[];details:{title:string;question:string;blocks:Block[]}[]}
type Source={id:string;title:string;url?:string;level:string;extent:string;importable?:boolean;attribution?:string}
type Relation={from:string;to:string;kind:string;explanation:string}
type Atlas={id:string;revision:number;goal:string;status:string;stage:string;error?:string;edition:number;
  notes?:Record<string,any>;
  plan?:{title:string;scope:string;excluded:string[];areas:Area[]};areas:Record<string,{areaId:string;lead:Block[];topics:Content[]}>;
  map?:{overview:Block[];relations:Relation[]};sources:Source[];evidence:(Source&{excerpts:{id:string;quote:string}[]})[];
  review?:{summary:string;issues:{problem:string;repair:string;severity:string}[]};
  metrics:{modelCalls:number;completionTokens:number;toolCalls:number;repairs:number}}
type Saved={id:string;title:string;status:string;stage:string;edition:number}
type Props={knowledge:Knowledge;configured:boolean;onSettings:()=>void;api:(body:Record<string,unknown>)=>Promise<any>;
  onOpen:(id:string)=>void;onImport:(resource:{filename:string;data:string;url:string;title:string;sourceId:string;intent:string})=>Promise<string>}
const labels:Record<string,string>={complete:'已保存',running:'正在整理',paused:'已暂停',failed:'等待继续'}
const relations:Record<string,string>={prerequisite:'前置理解',alternative:'不同解法',complement:'相互补充',extends:'延伸与改进'}

export function KnowledgeAtlas({knowledge,configured,onSettings,api,onOpen,onImport}:Props){
  const [saved,setSaved]=useState<Saved[]>([]),[job,setJob]=useState<Atlas|null>(null),[loading,setLoading]=useState(true)
  const [selected,setSelected]=useState('overview'),[query,setQuery]=useState(''),[mapOpen,setMapOpen]=useState(false)
  const [form,setForm]=useState<'create'|'rebuild'|null>(null),[goal,setGoal]=useState(''),[feedback,setFeedback]=useState(''),[deleting,setDeleting]=useState<Saved|null>(null)
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[links,setLinks]=useState<Record<string,string>>({})
  const apiRef=useRef(api);apiRef.current=api
  const generation=useRef(0),alive=useRef(true),request=useRef({key:'',id:''}),locked=useRef(false)
  const noteSaves=useRef(new Map<string,(navigation?:boolean)=>Promise<void>>())
  const registerSave=(key:string,flush:((navigation?:boolean)=>Promise<void>)|null)=>{if(flush)noteSaves.current.set(key,flush);else noteSaves.current.delete(key)}
  const flushNotes=(navigation:boolean)=>Promise.all([...noteSaves.current.values()].map(flush=>flush(navigation)))
  const call=async(body:Record<string,unknown>)=>(await apiRef.current({action:'knowledge-atlas',...body})).result
  const figures=useSourceFigures(job,call)
  async function exportBook(){
    if(!job)return
    const {artifact}=await call({command:'export',id:job.id})
    const pdf=await exportAtlasPDF({atlasId:job.id,revision:artifact.revision,theme:readVisualTheme(),
      figures:await sourceFigures(artifact,call),articleWidth:920,viewportWidth:1440,fontSize:17})
    if(!(pdf instanceof Blob)||pdf.type!=='application/pdf')throw new Error('导出未返回有效 PDF。')
    const url=URL.createObjectURL(pdf),a=document.createElement('a')
    a.href=url;a.download=(artifact.plan?.title||'知识体系').replace(/[<>:"/\\|?*]/g,'_')+'.pdf'
    a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
  }
  useEffect(()=>{alive.current=true;let active=true;call({command:'list'}).then(r=>{if(active)setSaved(r.atlases)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false;alive.current=false;generation.current++}},[])
  useEffect(()=>{
    if(job?.status!=='running')return
    let active=true,timer:ReturnType<typeof setTimeout>
    const poll=async()=>{try{const r=await call({command:'get',id:job.id});if(active){setJob(r.atlas);setError('')}}catch(e){if(active)setError((e as Error).message)}finally{if(active)timer=setTimeout(poll,1800)}}
    timer=setTimeout(poll,1000);return()=>{active=false;clearTimeout(timer)}
  },[job?.id,job?.status])
  async function act(label:string,operation:()=>Promise<void>){if(locked.current)return;locked.current=true;setBusy(label);setError('');try{await flushNotes(label==='切换'||label==='返回');await operation()}catch(e){if(alive.current)setError((e as Error).message)}finally{locked.current=false;if(alive.current)setBusy('')}}
  async function open(id:string){const ticket=++generation.current;await act('打开',async()=>{const r=await call({command:'get',id});if(alive.current&&ticket===generation.current){setJob(r.atlas);setSelected('overview');setMapOpen(false);setQuery('')}})}
  async function submit(){
    if(!configured){onSettings();return}
    const body=form==='create'?{command:'create',input:{goal:goal.trim(),profile:{background:knowledge.background,foundations:knowledge.foundations}}}:{command:'rebuild',id:job!.id,revision:job!.revision,feedback:feedback.trim()}
    const key=JSON.stringify(body);if(request.current.key!==key)request.current={key,id:crypto.randomUUID()}
    await act('开始整理',async()=>{if(body.command==='rebuild')body.revision=(await call({command:'get',id:body.id})).atlas.revision;const r=await call({...body,requestId:request.current.id});if(!alive.current)return;setJob(r.atlas);setSelected('overview');setForm(null);setGoal('');request.current={key:'',id:''};setSaved((await call({command:'list'})).atlases)})
  }
  const areas=job?.plan?.areas||[],area=areas.find(a=>a.id===selected||a.topics.some(t=>t.id===selected)),topic=area?.topics.find(t=>t.id===selected)
  const content=topic?job?.areas[area!.id]?.topics.find(t=>t.id===topic.id):undefined
  const blocks=selected==='overview'?job?.map?.overview:topic?content?.summary:job?.areas[selected]?.lead
  const title=(id:string)=>areas.find(a=>a.id===id)?.title||areas.flatMap(a=>a.topics).find(t=>t.id===id)?.title||job?.plan?.title||'知识全景'
  function select(id:string){void act('切换',async()=>{setSelected(id);setMapOpen(false)})}
  const related=job?.map?.relations.filter(r=>selected==='overview'||r.from===selected||r.to===selected)||[]
  const evidence=[...(blocks||[]),...(content?.details.flatMap(d=>d.blocks)||[])].flatMap(b=>b.evidence)
  const sourceIds=[...new Set(evidence.map(e=>e.sourceId))]
  const navigate=(id:string)=><button onClick={()=>select(id)}>{title(id)}<ArrowUpRight size={12}/></button>
  const prose=(key:string)=><AtlasNote key={`${job!.id}/${key}`} job={job} noteKey={key} figures={figures.filter(f=>f.chapter===key)} call={call} register={registerSave} configured={configured} onSettings={onSettings} onSaved={(noteKey,note,revision)=>{if(alive.current)setJob(current=>current?.id===job!.id?{...current,revision:Math.max(current.revision,revision),notes:{...current.notes,[noteKey]:note}}:current)}}/>
  return <section className="knowledge-atlas" aria-label="知识体系阅读">
    <header className="atlas-heading"><div><span className="collection-eyebrow">UNDERSTAND THE CONNECTIONS</span><h1>知识体系<span>读懂全貌，沿问题深入。</span></h1></div><button className="primary" onClick={()=>{setForm('create');setError('')}}><Plus size={15}/>新的方向</button></header>
    {error&&!form&&!deleting&&<p role="alert" className="inline-error">{error}</p>}
    {!job?<div className="atlas-library">{loading?<p role="status">正在打开已保存的知识体系…</p>:saved.length?saved.map(s=><article key={s.id}><button className="atlas-saved-open" disabled={!!busy} onClick={()=>void open(s.id)}><GitBranch size={22}/><span><strong>{s.title}</strong><small>{labels[s.status]} · 第 {s.edition} 版</small></span><ArrowUpRight size={16}/></button><button className="icon-button" aria-label={`删除 ${s.title}`} onClick={()=>setDeleting(s)}><Trash2 size={14}/></button></article>):<div className="atlas-empty"><GitBranch size={48} strokeWidth={1}/><h2>从一个方向，获得一幅完整认识</h2><p>理解关键问题、方法之间的联系与取舍。每个节点都有可以直接阅读的解释。</p><button className="secondary" onClick={()=>setForm('create')}><Plus size={14}/>建立知识体系</button></div>}</div>:<>
      <div className="atlas-toolbar"><button onClick={()=>void act('返回',async()=>{generation.current++;setJob(null);setSaved((await call({command:'list'})).atlases)})}><ArrowLeft size={14}/>已保存的方向</button><span role="status">{job.status==='running'&&<LoaderCircle size={12} className="spin"/>}{job.stage}</span><div>
        {job.status==='running'?<button disabled={!!busy} onClick={()=>void act('暂停',async()=>{setJob((await call({command:'pause',id:job.id})).atlas)})}><Pause size={13}/>暂停</button>:job.status!=='complete'?<button disabled={!!busy} onClick={()=>{if(!configured){onSettings();return}void act('继续',async()=>{setJob((await call({command:'resume',id:job.id})).atlas)})}}><Play size={13}/>继续整理</button>:<button onClick={()=>{setFeedback('');setForm('rebuild')}}><RotateCcw size={13}/>重新整理</button>}
        <button disabled={!!busy||job.status!=='complete'} title={job.status==='complete'?'按阅读顺序展开全部内容':'整理完成后可导出'} aria-label="导出知识体系" onClick={()=>void act('导出',exportBook)}>{busy==='导出'?<LoaderCircle size={14} className="spin"/>:<Download size={14}/>}长 PDF</button>
        <button aria-label="删除当前知识体系" onClick={()=>setDeleting({id:job.id,title:job.plan?.title||job.goal,status:job.status,stage:job.stage,edition:job.edition})}><Trash2 size={14}/></button>
      </div></div>
      {job.error&&<p className="ideal-notice" role="status">{job.error}</p>}
      <button className="atlas-mobile-map secondary" aria-expanded={mapOpen} onClick={()=>setMapOpen(!mapOpen)}><GitBranch size={14}/>{mapOpen?'收起知识地图':'知识地图 · 直接选择问题'}</button>
      <div className="atlas-workspace">
        <aside className={`atlas-map ${mapOpen?'open':''}`} aria-label="知识地图"><div className="atlas-map-top"><button className={selected==='overview'?'selected':''} onClick={()=>select('overview')}><span className="atlas-root-mark"><GitBranch size={20}/></span><strong>{job.plan?.title||'正在梳理问题'}</strong><small>知识全景</small></button></div>
          <label className="atlas-search"><Search size={13}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="直接寻找问题" aria-label="搜索知识问题"/>{query&&<button aria-label="清除搜索" onClick={()=>setQuery('')}><X size={12}/></button>}</label>
          <nav className="atlas-branches">{areas.map((a,index)=>{const matches=a.topics.filter(t=>!query||(t.title+t.question+t.gain).toLowerCase().includes(query.toLowerCase()));return (!query||matches.length>0)?<section key={a.id} className={a.id===area?.id?'active':''}>
            <button className={`atlas-branch ${selected===a.id?'selected':''}`} onClick={()=>select(a.id)}><span>{String(index+1).padStart(2,'0')}</span><strong>{a.title}</strong><ArrowUpRight size={12}/></button>
            <div className="atlas-leaves">{matches.map(t=><button key={t.id} className={selected===t.id?'selected':''} onClick={()=>select(t.id)}><i/>{t.title}{job.areas[a.id]?.topics.some(n=>n.id===t.id)&&<Check size={10}/>}</button>)}</div>
          </section>:null})}{query&&!areas.some(a=>a.topics.some(t=>(t.title+t.question+t.gain).toLowerCase().includes(query.toLowerCase())))&&<p>没有匹配的问题</p>}</nav>
        </aside>
        <article className="atlas-reading" key={`${job.id}/${selected}`} aria-label="知识正文"><div className="atlas-article-top"><span>{selected==='overview'?'全局认识':topic?'关键认识': '领域导读'}</span><small>第 {job.edition} 版</small></div>
          <h2>{selected==='overview'?job.plan?.title||job.goal:title(selected)}</h2>
          {(topic?.question||area?.question)&&<p className="atlas-question">{topic?.question||area?.question}</p>}
          {blocks?prose(selected==='overview'?'overview':`${topic?'topic':'area'}/${selected}`):<div className="atlas-wait"><LoaderCircle size={20} className={job.status==='running'?'spin':''}/><p>{job.status==='running'?'正在综合资料，已完成的节点可以从左侧直接阅读。':'这部分尚未完成，可以继续整理。'}</p></div>}
          {!!content?.details.length&&<section className="atlas-details" aria-label="原地深入"><h3>再往里看</h3>{content.details.map((d,i)=><details key={i}><summary><span>{d.title}</span><Plus size={14}/></summary><p className="atlas-detail-question">{d.question}</p>{prose(`topic/${selected}/detail/${i}`)}</details>)}</section>}
          {!topic&&<nav className="atlas-read-next" aria-label="接着理解">{(area?area.topics:areas).map(n=><button key={n.id} onClick={()=>select(n.id)}><span><strong>{n.question}</strong><small>{n.title}</small></span><ArrowUpRight size={16}/></button>)}</nav>}
          {!!related.length&&<section className="atlas-relations" aria-label="相关认识"><h3>把认识联系起来</h3>{related.map((r,i)=><div key={i}><span>{relations[r.kind]}</span><div className="atlas-relation-links">{navigate(r.from)}<span>→</span>{navigate(r.to)}</div>{prose(`relation/${job.map!.relations.indexOf(r)}`)}</div>)}</section>}
          {!!blocks&&<details className="atlas-evidence"><summary><BookOpen size={13}/>依据与继续阅读 · {sourceIds.length} 份资料</summary><p>正文综合了有限来源摘录与模型推断。引用支持对应片段，不能代替对全文及具体结论的核查。</p>{sourceIds.length?sourceIds.map(id=>{const s=job.sources.find(s=>s.id===id);if(!s)return null;const quotes=[...new Map(evidence.filter(e=>e.sourceId===id).map(e=>[e.excerptId,job.evidence.find(p=>p.id===id&&p.excerpts.some(x=>x.id===e.excerptId))?.excerpts.find(x=>x.id===e.excerptId)?.quote])).values()].filter(Boolean) as string[];return <div key={id}><h4>{s.title}</h4><small>{s.level==='abstract'?'摘要范围':'有限正文范围'} · {s.extent}</small><div className="atlas-source-actions">{s.url?.startsWith('https://')&&<a href={s.url} target="_blank" rel="noreferrer">原始来源<ExternalLink size={12}/></a>}{s.importable&&<button disabled={!!busy} onClick={()=>void act('导入',async()=>{if(links[id]){onOpen(links[id]);return}const data=await call({command:'resource',id:job.id,sourceId:id});const documentId=await onImport({...data,title:s.title,sourceId:id,intent:topic?.question||area?.question||job.goal});if(alive.current)setLinks(p=>({...p,[id]:documentId}))})}>{links[id]?'打开笔记':'导入原文学习'}<ArrowUpRight size={12}/></button>}</div><details><summary>查看所用摘录</summary>{quotes.map((q,i)=><CourseSamplePreview key={i} source paragraphs={[{id:String(i),text:q}]}/>)}</details>{s.attribution&&<small>{s.attribution}</small>}</div>}):<p>本段没有可展示的来源引用，属于模型综合解释，具体结论仍需核实。</p>}</details>}
          {selected==='overview'&&job.review&&<details className="atlas-record"><summary>整理记录与待核对内容</summary><p>{job.review.summary}</p><p>{job.metrics.modelCalls} 次模型请求 · {job.metrics.toolCalls} 次资料工具调用</p>{job.review.issues.map((i,n)=><p key={n}>{i.problem}<br/>{i.repair}</p>)}{job.plan?.excluded.map((s,i)=><p key={i}>{s}</p>)}</details>}
        </article>
      </div>
    </>}
    {form&&<Modal title={form==='create'?'你想理解哪个方向？':'重新整理知识体系'} subtitle={form==='create'?'描述你想理解的领域、希望作出的判断或想获得的能力。':'写下希望改变的内容，新版本完成前保留原版本。'} onClose={()=>{if(!busy)setForm(null)}}><form className="atlas-form" onSubmit={e=>{e.preventDefault();void submit()}}><label>{form==='create'?'想理解什么':'调整要求'}<textarea aria-label={form==='create'?'知识体系目标':'知识体系调整要求'} value={form==='create'?goal:feedback} maxLength={form==='create'?12000:6000} onChange={e=>form==='create'?setGoal(e.target.value):setFeedback(e.target.value)}/></label>{error&&<p className="inline-error" role="alert">{error}</p>}<div><button type="button" className="secondary" disabled={!!busy} onClick={()=>setForm(null)}>取消</button><button className="primary" disabled={!!busy||configured&&form==='create'&&goal.trim().length<4}>{busy||(!configured?'连接模型':form==='create'?'开始整理':'生成新版本')}</button></div></form></Modal>}
    {deleting&&<Modal title="删除这份知识体系？" subtitle={deleting.title} onClose={()=>{if(!busy)setDeleting(null)}}><div className="atlas-form"><p>删除保存的解释与构建记录。已导入资料库的原文和笔记仍保留。</p>{error&&<p role="alert">{error}</p>}<div><button className="secondary" disabled={!!busy} onClick={()=>setDeleting(null)}>取消</button><button className="primary" disabled={!!busy} onClick={()=>void act('删除',async()=>{await call({command:'delete',id:deleting.id,confirm:true});if(!alive.current)return;if(job?.id===deleting.id)setJob(null);setSaved(p=>p.filter(s=>s.id!==deleting.id));setDeleting(null)})}>确认删除</button></div></div></Modal>}
  </section>
}
