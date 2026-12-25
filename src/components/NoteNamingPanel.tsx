import { useEffect, useRef, useState } from 'react'
import { ArrowRight, LoaderCircle, Sparkles } from 'lucide-react'
import type { LearningDocument } from '../types'
import { canNameWithoutModel, namingStatus } from '../../shared/note-naming.mjs'

export type NamingOptions = {
  documents: LearningDocument[]
  automatic: boolean
  saveAutomatic: (value: boolean) => Promise<void>
  run: (items: LearningDocument[], controller: AbortController, report: (id: string, title: string, error?: string) => void) => Promise<void>
}
type Result = { id: string; from: string; to: string; error?: string }

export function NoteNamingPanel({ options, configured, lock }: {
  options: NamingOptions; configured: boolean; lock: (active: boolean) => void
}) {
  const [includeManual, setIncludeManual] = useState(false)
  const [refresh, setRefresh] = useState(false)
  const [results, setResults] = useState<Result[]>([])
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [total, setTotal] = useState(0)
  const [saving, setSaving] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const indexed = options.documents.map(doc => ({ doc, status: namingStatus(doc) }))
  const manual = indexed.filter(i => i.status === 'manual').length
  const auto = indexed.filter(i => i.status === 'auto').length
  const selected = indexed.filter(i => i.status === 'new' || (includeManual && i.status === 'manual') ||
    (refresh && i.status === 'auto')).map(i => i.doc)
  const targets = configured ? selected : selected.filter(canNameWithoutModel)

  async function toggle() {
    lock(true); setSaving(true); setError('')
    try { await options.saveAutomatic(!options.automatic) }
    catch (e) { setError((e as Error).message) }
    finally { setSaving(false); lock(false) }
  }
  async function run() {
    if (controller.current || !targets.length) return
    const task = new AbortController()
    controller.current = task
    const names = new Map(targets.map(item => [item.id, item.library?.label || item.title]))
    lock(true); setResults([]); setSummary(''); setError(''); setTotal(targets.length)
    let done = 0, failed = 0
    try {
      await options.run(targets, task, (id, title, error) => {
        if (error) failed++
        else done++
        setResults(previous => [...previous, { id, from: names.get(id) || '', to: title, error }])
      })
      setSummary([task.signal.aborted && '已停止', `已命名 ${done} 份`, failed && `${failed} 份保留原名`].filter(Boolean).join(' · '))
      setIncludeManual(false); setRefresh(false)
    } catch (e) { setError((e as Error).message) }
    finally { controller.current = null; setTotal(0); lock(false) }
  }
  return <div className="note-naming">
    <label className={`startup-option ${options.automatic ? 'selected' : ''}`}>
      <input type="checkbox" checked={options.automatic} disabled={!!total || saving} onChange={() => void toggle()} />
      <span><strong>生成笔记后自动命名</strong><span>有专名的论文用简称配一句中文论点，经典工作可只留简称。没有专名时，标题会说明研究对象与方法。</span></span>
    </label>
    <div className="naming-example"><b>BatchNorm</b><span>ICML 2015：Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift</span></div>
    <p className="field-help">原题和作者匹配内置经典论文时，直接采用通用简称。其他资料最多调用一次模型，读取原文开头和笔记摘录。论文可用原题查询 OpenReview 和 Crossref，核对专名与发表信息。</p>
    <div className="naming-batch">
      <strong>整理已有笔记</strong>
      <p className="field-help">只处理已完整生成的笔记。不同阅读方式共用一个名称，可在资料的「···」中恢复原名。</p>
      {!!manual && <label><input type="checkbox" checked={includeManual} disabled={!!total} onChange={e => setIncludeManual(e.target.checked)} />包含自定名称与独立笔记（{manual}）</label>}
      {!!auto && <label><input type="checkbox" checked={refresh} disabled={!!total} onChange={e => setRefresh(e.target.checked)} />重新核对已自动命名的资料（{auto}）</label>}
      <div className="modal-actions">
        {total ? <><span role="status"><LoaderCircle size={14} className="spin" /> 正在命名 {results.length + 1 > total ? total : results.length + 1} / {total}</span><button className="secondary" onClick={() => controller.current?.abort()}>停止</button></> :
          <><span>{configured ? `待命名 ${targets.length} 份` : targets.length ? `可免模型命名 ${targets.length} 份` : '请先连接模型'}</span>
          <button className="primary" disabled={!targets.length || saving} onClick={() => void run()}><Sparkles size={14}/>对已生成笔记一键重命名</button></>}
      </div>
    </div>
    {!!summary && <p role="status">{summary}</p>}
    {!!error && <p role="alert" className="inline-error">{error}</p>}
    {!!results.length && <ul className="naming-results">{results.map(item => <li key={item.id}>
      <span title={item.from}>{item.from}</span><ArrowRight size={12}/><span title={item.error || item.to}>{item.error || item.to}</span>
    </li>)}</ul>}
  </div>
}
