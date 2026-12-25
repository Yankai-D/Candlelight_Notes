import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, FileText, LoaderCircle, LocateFixed, Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist'
import type { LearningDocument, SourcePosition } from '../types'
import { readFile, saveFile } from '../storage'
import { createSourceFollower } from '../../shared/source-follow.mjs'

const levels = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300]
const fit = levels.indexOf(100)
type ZoomAnchor = { layer: HTMLElement; x: number; y: number; left: number; top: number }

// Identify the page actually under the cursor, including when the user has
// scrolled away from the page linked to the note. Captions have a fixed height.
function zoomAnchor(root: HTMLElement, pointer?: WheelEvent): ZoomAnchor | undefined {
  const bounds=root.getBoundingClientRect()
  const x=pointer?.clientX ?? bounds.left+root.clientWidth/2
  const y=pointer?.clientY ?? bounds.top+root.clientHeight/2
  const pageAt=(y:number)=>root.ownerDocument.elementFromPoint(bounds.left+root.clientWidth/2,y)?.closest<HTMLElement>('[data-source-page]')
  const slot=pageAt(y)||pageAt(y-16)||pageAt(y+16)
  const layer=slot?.querySelector<HTMLElement>('.pdf-context-canvas,.source-flow-text')
  if(!layer||!root.contains(layer))return
  const rect=layer.getBoundingClientRect()
  return {layer,x:(x-rect.left)/rect.width,y:(y-rect.top)/rect.height,left:x-bounds.left,top:y-bounds.top}
}

type Props = { document: LearningDocument; position: SourcePosition; expanded?: boolean; onExpand?: () => void; chapterTitle?: string; documents?: LearningDocument[] }
export function SourceReader(props: Props) {
  const [chosen, setChosen] = useState('')
  const mapped = props.document.pages.find(page => page.number === props.position.page)
  useEffect(() => setChosen(''), [props.document.id, props.position.page, props.position.fraction])
  if (props.document.entryType !== 'note' || !props.document.sourceContext) return <SingleSourceReader {...props} />
  const sources = props.document.sourceContext.sources
  const source = sources.find(source => source.id === (chosen || mapped?.sourceId)) || sources[0]
  const original = props.documents?.find(document => document.id === source.id)
  const document: LearningDocument = { ...props.document, id: source.id, title: source.title, pages: source.pages,
    kind: original?.kind || 'text', filename: original?.filename || source.title, sourceWarnings: original?.sourceWarnings, library: original?.library, demo: original?.demo, entryType: undefined }
  const position = !chosen || chosen === mapped?.sourceId ? { ...props.position, page: mapped?.sourcePage || 1 } : { page: 1, fraction: 0, quote: '', approximate: false }
  return <div className="bundle-source-reader"><label>参考资料<select aria-label="选择参考原文" value={source.id} onChange={event => setChosen(event.target.value)}>{sources.map(source => <option key={source.id} value={source.id}>{source.title}</option>)}</select></label><SingleSourceReader {...props} key={source.id} document={document} position={position} /></div>
}
function SingleSourceReader({ document, position, expanded = false, onExpand, chapterTitle }: Props) {
  const viewport = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(expanded ? 660 : 270)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [manualPage, setManualPage] = useState<number | null>(null)
  const [hoverPage, setHoverPage] = useState<number | null>(null)
  const [renderEpoch, setRenderEpoch] = useState(0)
  const [quoteAnchor, setQuoteAnchor] = useState<{ page: number; quote: string; fraction: number } | null>(null)
  const follower = useRef<ReturnType<typeof createSourceFollower> | null>(null)
  const [level,setLevel]=useState(fit)
  const zoom=levels[level]
  const pdfMode=document.kind==='pdf'&&!error
  const pageWidth=expanded&&pdfMode?Math.floor(width*zoom/100):width
  const canPan=expanded&&pdfMode&&zoom>100
  const drag=useRef<{x:number;y:number;id:number}|null>(null)
  const focus=useRef<ZoomAnchor|undefined>(undefined)
  const freeScroll=useRef(false)
  const changeZoom=useCallback((step:number,pointer?:WheelEvent)=>{
    const root=viewport.current
    if(!root)return
    const next=step===0?fit:Math.max(0,Math.min(levels.length-1,level+step))
    if(next===level)return
    follower.current?.cancel()
    freeScroll.current=true
    focus.current=zoomAnchor(root,pointer)
    setLevel(next)
  },[level])
  useLayoutEffect(()=>{
    const root=viewport.current,anchor=focus.current
    focus.current=undefined
    if(!root||!anchor||!root.contains(anchor.layer))return
    const bounds=root.getBoundingClientRect(),area=anchor.layer.getBoundingClientRect()
    root.scrollTop+=area.top+area.height*anchor.y-bounds.top-anchor.top
    root.scrollLeft+=area.left+area.width*anchor.x-bounds.left-anchor.left
  },[level])
  useEffect(()=>{
    const root=viewport.current
    if(!expanded||!root)return
    const wheel=(event:WheelEvent)=>{
      if(!(event.ctrlKey||event.metaKey)||!event.deltaY)return
      event.preventDefault()
      changeZoom(event.deltaY<0?1:-1,event)
    }
    const keyboard=(event:KeyboardEvent)=>{
      if(!(event.ctrlKey||event.metaKey)||!['+','=','-','0'].includes(event.key))return
      event.preventDefault()
      changeZoom(event.key==='0'?0:event.key==='-'?-1:1)
    }
    root.addEventListener('wheel',wheel,{passive:false})
    window.addEventListener('keydown',keyboard)
    return()=>{root.removeEventListener('wheel',wheel);window.removeEventListener('keydown',keyboard)}
  },[expanded,changeZoom])
  const opened = useRef('')
  const [settledPage, setSettledPage] = useState(position.page)
  const [visible,setVisible]=useState<Set<number>>(()=>new Set())
  useEffect(()=>{
    const root=viewport.current
    if(!expanded||!pdfMode||!root)return
    const observer=new IntersectionObserver(entries=>{
      setVisible(previous=>{
        const next=new Set(previous)
        for(const entry of entries){
          const n=Number((entry.target as HTMLElement).dataset.sourcePage)
          if(entry.isIntersecting)next.add(n)
          else next.delete(n)
        }
        return next
      })
    },{root,rootMargin:'160px 0px'})
    root.querySelectorAll('[data-source-page]').forEach(el=>observer.observe(el))
    return()=>observer.disconnect()
  },[expanded,pdfMode,document.id,document.pages.length])
  const page = manualPage ?? position.page
  const fraction = manualPage === null ? quoteAnchor?.page === page && quoteAnchor.quote === position.quote ? quoteAnchor.fraction : position.fraction : 0
  const onRendered = useCallback(() => setRenderEpoch(n => n + 1), [])
  const onQuote = useCallback((page: number, quote: string, fraction: number) => setQuoteAnchor(current => current?.page === page && current.quote === quote && current.fraction === fraction ? current : { page, quote, fraction }), [])
  useEffect(() => { setManualPage(null) }, [document.id, position.page, position.fraction, position.quote])
  useEffect(() => {
    const timer = setTimeout(() => setSettledPage(page), 90)
    return () => clearTimeout(timer)
  }, [page])
  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const control = createSourceFollower(root, { reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches })
    follower.current = control
    const cancel = () => { control.cancel(); if(expanded)freeScroll.current=true }
    root.addEventListener('wheel', cancel, { passive: true }); root.addEventListener('touchstart', cancel, { passive: true })
    return () => { control.cancel(); root.removeEventListener('wheel', cancel); root.removeEventListener('touchstart', cancel) }
  }, [expanded])
  useEffect(() => {
    let cancelled = false
    let task: PDFDocumentLoadingTask | undefined
    setPdf(null); setError('')
    if (document.kind !== 'pdf') return
    void (async () => {
      try {
        const { pdfjs } = await import('../pdf')
        let file = document.demo ? null : await readFile(document.id)
        if (!file && document.library) {
          const response = await fetch(`/api/library/${encodeURIComponent(document.library.id)}/source`)
          if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) throw new Error('本机书单原文暂时无法读取，正在显示已保存的原文文字。')
          file = await response.blob()
          // A full browser cache should not prevent reading the local original.
          await saveFile(document.id, file).catch(() => {})
        }
        if (!file && !document.demo) throw new Error('找不到原始 PDF，正在显示已保存的原文文字。')
        const data = file ? new Uint8Array(await file.arrayBuffer()) : null
        if (cancelled) return
        task = pdfjs.getDocument(data ? { data } : { url: '/attention-field-notes.pdf' })
        const loaded = await task.promise
        if (!cancelled) setPdf(loaded)
      } catch (e) { if (!cancelled) setError((e as Error).message) }
    })()
    return () => { cancelled = true; void task?.destroy() }
  }, [document.id, document.kind, document.demo])
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(entries => {
      setWidth(Math.max(100, entries[0].contentRect.width))
      setViewportHeight(entries[0].contentRect.height)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(()=>{ freeScroll.current=false },[document.id,page,manualPage,position.page,position.fraction,position.quote])
  useEffect(() => {
    const root = viewport.current
    const target = root?.querySelector<HTMLElement>(`[data-source-page="${page}"]`)
    if (!root || !target || freeScroll.current) return
    const first = opened.current !== document.id
    opened.current = document.id
    follower.current?.to(() => {
      const pageTop = target.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop
      const height = target.getBoundingClientRect().height
      if (pdfMode && manualPage === null && position.readingOffset !== undefined && !position.quote) {
        const margin = root.clientHeight * 0.24
        const next = target.nextElementSibling
        const nextTop = next ? pageTop + next.getBoundingClientRect().top - target.getBoundingClientRect().top : pageTop + height
        const from = Math.max(0, pageTop-margin)
        const to = Math.min(root.scrollHeight-root.clientHeight, nextTop-margin)
        return from + (to-from)*fraction
      }
      const withinPage = height * fraction
      const context = Math.min(withinPage, root.clientHeight * 0.24)
      return pageTop + withinPage - context
    }, first, { readingOffset: manualPage === null ? position.readingOffset : undefined })
  }, [document.id, page, fraction, position.readingOffset, position.quote, pdfMode, manualPage, width, viewportHeight, renderEpoch, expanded])
  // Stable page slots prevent removal of the preceding page from shifting the
  // scroll origin at every page boundary. Only nearby PDF canvases are painted.
  const pages = document.pages
  return <div className={`source-reader following-source ${expanded ? 'expanded' : ''}`}>
    <div className="source-heading"><span><FileText size={14} /> 原文对照</span>{!expanded && <button title="展开当前原文上下文" aria-label="展开原文" onClick={onExpand}><Maximize2 size={14} /></button>}</div>
    <div className="source-follow-label"><span title={chapterTitle}><span className="tiny-dot" /> {manualPage === null ? '跟随笔记' : '自由查看'}{chapterTitle && ` · ${chapterTitle}`}</span>{manualPage !== null && <button onClick={() => setManualPage(null)} title="回到笔记对应原文"><LocateFixed size={13} /></button>}
      {expanded&&<div className="source-zoom" role="group" aria-label="原文缩放">
        <button aria-label="缩小原文" title="缩小 (Ctrl −)" disabled={level===0} onClick={()=>changeZoom(-1)}><Minus size={15}/></button>
        <button className="source-scale" aria-label="重置原文缩放" title="恢复默认比例 (Ctrl 0)" onClick={()=>changeZoom(0)}>{zoom}%</button>
        <button aria-label="放大原文" title="放大 (Ctrl +)" disabled={level===levels.length-1} onClick={()=>changeZoom(1)}><Plus size={15}/></button>
      </div>}
    </div>
    <div className="source-context-viewport" ref={viewport} aria-label="原文上下文" data-follow-page={page} data-follow-fraction={fraction.toFixed(3)}
      data-pan={canPan||undefined}
      onPointerDown={event=>{
        if(!canPan||event.pointerType!=='mouse'||event.button!==0||!(event.target as Element).closest('.pdf-context-canvas'))return
        const root=event.currentTarget
        follower.current?.cancel();freeScroll.current=true
        drag.current={id:event.pointerId,x:root.scrollLeft+event.clientX,y:root.scrollTop+event.clientY}
        root.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={event=>{
        const start=drag.current
        if(!start||start.id!==event.pointerId||!event.currentTarget.hasPointerCapture(start.id))return
        event.currentTarget.scrollLeft=start.x-event.clientX
        event.currentTarget.scrollTop=start.y-event.clientY
      }}
      onLostPointerCapture={()=>{drag.current=null}}>
      {error && <p className="inline-error">{error}</p>}
      {pages.map(p => <div className={`source-context-page ${p.number === page ? 'current-source-page' : ''}`} data-source-page={p.number} key={`${document.id}:${p.number}`} style={expanded&&pdfMode?{width:pageWidth,marginInline:'auto'}:undefined}>
        <div className="source-page-caption" title={p.sourceTitle}>{p.sourceTitle || (p.number < page ? '前文' : p.number > page ? '后文' : '当前位置')} <span>p.{p.sourcePage || p.number}</span></div>
        {pdfMode ? <PdfCanvas pdf={pdf} active={expanded?visible.has(p.number)||p.number===settledPage:Math.abs(p.number-settledPage)<=2} page={p.number} width={pageWidth} quote={p.number === page && manualPage === null ? position.quote : ''} onRendered={onRendered} onQuote={onQuote} /> : <pre className="source-flow-text" style={expanded?{fontSize:16*zoom/100}:undefined}>{p.text}</pre>}
      </div>)}
    </div>
    <div className="page-scrubber" onMouseLeave={() => setHoverPage(null)}><div className="page-ticks" style={{ gap: document.pages.length > 40 ? 0 : undefined }}>{document.pages.map(p => <button key={p.number} className={p.number === page ? 'active' : ''} aria-label={`跳到第 ${p.number} 页`} onMouseEnter={() => setHoverPage(p.number)} onClick={() => setManualPage(p.number)} />)}</div>{hoverPage !== null && <div className="page-hover"><b>第 {hoverPage} 页</b><span>{document.pages[hoverPage - 1]?.text.slice(0, 110)}</span></div>}</div>
    <div className="page-controls"><button aria-label="上一页" disabled={page <= 1} onClick={() => setManualPage(page - 1)}><ChevronLeft size={16} /></button><label>原文 <input aria-label="原文页码" type="number" min={1} max={document.pages.length} value={page} onChange={e => { const n = Number(e.target.value); if (n >= 1 && n <= document.pages.length) setManualPage(n) }} /> <span>/ {document.pages.length}</span></label><button aria-label="下一页" disabled={page >= document.pages.length} onClick={() => setManualPage(page + 1)}><ChevronRight size={16} /></button></div>
    {expanded && !!document.sourceWarnings?.length && <details className="extracted-text"><summary>资料读取说明</summary>{document.sourceWarnings.map(message => <p key={message}>{message}</p>)}</details>}
    {expanded && document.kind === 'pdf' && <details className="extracted-text"><summary>查看可复制的当前页原文</summary><pre>{document.pages[page - 1]?.text}</pre></details>}
  </div>
}

const PdfCanvas = memo(function PdfCanvas({ pdf, active, page, width, quote, onRendered, onQuote }: { pdf: PDFDocumentProxy | null; active: boolean; page: number; width: number; quote: string; onRendered: () => void; onQuote: (page: number, quote: string, fraction: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const displayed = useRef<{ pdf: PDFDocumentProxy; page: number; width: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [ratio, setRatio] = useState(1.414)
  useLayoutEffect(() => {
    const target = canvas.current
    if (!pdf || !target || !active) {
      displayed.current = null
      setLoading(true)
      setError('')
      return
    }
    const last = displayed.current
    const resizing = last?.pdf === pdf && last.page === page
    setError('')
    if (resizing && last.width === width) return
    if (!resizing) setLoading(true)
    let cancelled = false
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined
    const paint = async () => {
      // The visible canvas scales with its page slot. PDF.js clears a canvas
      // before rendering, so it must only receive a detached back buffer.
      const buffer = target.ownerDocument.createElement('canvas')
      try {
        const p = await pdf.getPage(page)
        if (cancelled || canvas.current !== target) return
        const view = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width })
        setRatio(view.height / view.width)
        const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(7000000/(view.width*view.height)),8192/Math.max(view.width,view.height))
        buffer.width = Math.max(1, Math.floor(view.width * ratio))
        buffer.height = Math.max(1, Math.floor(view.height * ratio))
        renderTask = p.render({ canvas: buffer, viewport: view, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined })
        await renderTask.promise
        if (cancelled || canvas.current !== target) return
        const context = target.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        // Size and copy in the same synchronous task, never across frames.
        target.width = buffer.width
        target.height = buffer.height
        context.drawImage(buffer, 0, 0)
        displayed.current = { pdf, page, width }
        setLoading(false)
        onRendered()
      } catch (e) {
        if (!cancelled && (e as Error).name !== 'RenderingCancelledException') {
          setLoading(false)
          setError(resizing ? '高清重绘失败，仍显示上一幅原图。' : '页面渲染失败，请查看提取的原文文字。')
        }
      } finally {
        buffer.width = buffer.height = 0
      }
    }
    const timer = resizing ? window.setTimeout(paint, 140) : undefined
    if (!resizing) void paint()
    return () => { cancelled = true; window.clearTimeout(timer); renderTask?.cancel() }
  }, [pdf, active, page, width, onRendered])
  useEffect(() => {
    if (!pdf || !quote) return
    let cancelled = false
    void (async () => {
      try {
        const p = await pdf.getPage(page)
        const text = await p.getTextContent()
        const items = text.items.filter((item): item is Extract<typeof item, { str: string }> => 'str' in item)
        const normalized = (value: string) => value.replace(/\s+/g, '').toLowerCase()
        const all = items.map(item => normalized(item.str)).join('')
        const index = all.indexOf(normalized(quote))
        if (index < 0 || cancelled) return
        let count = 0
        const item = items.find(item => { count += normalized(item.str).length; return count > index })
        if (!item) return
        const { pdfjs } = await import('../pdf')
        const view = p.getViewport({ scale: 1 })
        const transform = pdfjs.Util.transform(view.transform, item.transform)
        if (!cancelled) onQuote(page, quote, Math.max(0, Math.min(1, transform[5] / view.height)))
      } catch { /* Source-page fallback remains available if a quote is absent. */ }
    })()
    return () => { cancelled = true }
  }, [pdf, page, quote, onQuote])
  return <div className="pdf-context-canvas" style={{ height: width * ratio }}>{active && <canvas ref={canvas} style={{ width: '100%', height: '100%' }} />}{active && loading && <span className="source-loading"><LoaderCircle className="spin" size={18} /></span>}{error && <p className="inline-error">{error}</p>}</div>
})
