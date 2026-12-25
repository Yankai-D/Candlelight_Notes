import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { Modal } from './Modal'
import { maintainWorkspace } from '../storage'
import { generationRunExport, groupGenerationRuns } from '../../shared/generation-usage.mjs'
import { generationStageLabels } from '../../shared/generation-progress.mjs'

const actions: Record<string, string> = { generate: '章节整理', explain: '讲解纸条', rewrite: '局部改写', style: '风格调整', 'bundle-plan': '整理规划', 'select-template': '选择模板', 'note-name': '笔记命名', 'paper-overview': '原文速览' }
const stages: Record<string, string> = { ...actions, ...generationStageLabels, 'unclassified-legacy': '未分类' }
const states: Record<string, string> = { accepted: '校验通过', success: '成功', failed: '失败', cancelled: '已取消', running: '未记录结束' }
const count = (n: number) => n.toLocaleString('zh-CN')
const date = (time: number) => new Date(time).toLocaleString('zh-CN', { hour12: false })
type Run = ReturnType<typeof groupGenerationRuns>[number]

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function RecordDetail({ record }: { record: any }) {
  const { request, events } = record
  const indexes = events.filter((event: any) => event.phase === 'source-knowledge-cache')
  const sum = (key: string) => indexes.reduce((n: number, item: any) => n + (item[key] || 0), 0)
  return <div className="record-detail">
    <dl>
      <dt>模型</dt><dd>{record.model}</dd>
      <dt>学习目标</dt><dd>{request.document?.intent || request.intent || '未记录'}</dd>
      <dt>模板</dt><dd>{request.learning?.writingTemplate?.name || request.learning?.template || request.learning?.mode || '—'}</dd>
      <dt>生成前修订</dt><dd>{request.revision ?? '—'}</dd>
      <dt>结果</dt><dd>{states[record.status]} {record.errorCode}</dd>
      {indexes.length > 0 && <><dt>原文索引</dt><dd>复用 {sum('reused')} 个片段，新建 {sum('created')} 个</dd></>}
    </dl>
    <details><summary>当时的画像</summary><pre>{request.learning?.mode === 'translation' ? '纯翻译未使用学习画像。' : JSON.stringify(request.knowledge || {}, null, 2)}</pre></details>
    <details><summary>模板与样稿快照</summary><pre>{JSON.stringify(request.learning || {}, null, 2)}</pre></details>
    {request.workflow && <details><summary>任务进度与审查状态</summary><pre>{JSON.stringify(request.workflow, null, 2)}</pre></details>}
    <details><summary>调用、审查与修复记录</summary><pre>{JSON.stringify(events, null, 2)}</pre></details>
    <button className="secondary" onClick={() => download(new Blob([JSON.stringify(record)], { type: 'application/json' }), `generation-${record.id}.json`)}>仅导出这一步</button>
  </div>
}

export function GenerationRecordsModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [runs, setRuns] = useState<Run[]>([])
  const [active, setActive] = useState('')
  const [detail, setDetail] = useState<any>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState('')
  const version = useRef(0)
  const run = runs.find(value => value.runId === active) || runs[0]
  const busy = loading || !!progress
  const read = (recordId: string) => maintainWorkspace({ action: 'record-read', id, recordId })

  useEffect(() => {
    const token = ++version.current
    setLoading(true); setDetail(null); setError('')
    void maintainWorkspace({ action: 'records-list', id }).then(items => {
      if (token === version.current) setRuns(groupGenerationRuns(items))
    }).catch(e => { if (token === version.current) setError(e.message) })
      .finally(() => { if (token === version.current) setLoading(false) })
    return () => { version.current++ }
  }, [id, refresh])

  async function inspect(recordId: string) {
    const token = ++version.current
    setError(''); setDetail(null)
    try {
      const record = await read(recordId)
      if (token === version.current) setDetail(record)
    } catch (e) { if (token === version.current) setError((e as Error).message) }
  }
  async function exportRun() {
    const token = ++version.current
    setError(''); setProgress('读取记录…')
    try {
      // Take a fresh membership snapshot so a long-open dialog includes later chapters.
      const latest = groupGenerationRuns(await maintainWorkspace({ action: 'records-list', id }))
      if (token !== version.current) return
      const selected = latest.find(value => value.runId === run.runId)
      if (!selected) throw new Error('未找到这次任务，请刷新记录。')
      setRuns(latest); setActive(selected.runId)
      const blob = await generationRunExport(selected, (recordId: string) => {
        if (token !== version.current) throw new Error('已取消导出')
        return read(recordId)
      }, (n: number) => { if (token === version.current) setProgress(`整理中 ${n}/${selected.timeline.length}`) })
      if (token === version.current) download(blob, `generation-run-${selected.runId}.json`)
    } catch (e) { if (token === version.current) setError((e as Error).message) }
    finally { if (token === version.current) setProgress('') }
  }
  return <Modal wide title="调用记录" subtitle="按任务汇总这份资料的生成、续跑与修改。" onClose={onClose}>
    <div className="settings-form run-log">
      <div className="run-toolbar">
        <select aria-label="选择调用任务" value={run?.runId || ''} disabled={busy || !run} onChange={e => { version.current++; setActive(e.target.value); setDetail(null); setError('') }}>
          {runs.map(item => <option key={item.runId} value={item.runId}>{date(item.startedAt)} · {item.chapters.length ? `笔记生成 · ${item.chapters.length} 章` : actions[item.timeline[0].action]} · {item.calls} 次调用</option>)}
        </select>
        <button className="icon-button" aria-label="刷新调用记录" title="刷新调用记录" disabled={busy} onClick={() => setRefresh(v => v + 1)}><RefreshCw size={15} /></button>
        <button className="primary" onClick={exportRun} disabled={!run || busy}><ArrowDownToLine size={15} />{progress || '导出整次调用记录'}</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {!run && !error && <p>{loading ? '正在读取…' : '这份资料还没有调用记录。'}</p>}
      {run && <>
        <p className="field-help">一个 JSON 文件包含用量分析、原文、画像、提示词和模型回复。仅保存在本机，分享前请检查隐私。</p>
        {run.warnings.some(w => w !== 'unfinished') && <p className="field-help">部分旧记录可能缺少早期章节或回复正文，汇总只涵盖现存记录。</p>}
        {run.warnings.includes('unfinished') && <p className="field-help">有步骤尚无结束记录，导出将保留当前快照。</p>}
        <div className="run-metrics">
          <div>模型请求<strong>{count(run.calls)}</strong></div>
          <div>输入 token<strong>{run.reportedCalls ? count(run.inputTokens) : '—'}</strong></div>
          <div>输出 token<strong>{run.reportedCalls ? count(run.outputTokens) : '—'}</strong></div>
          <div>诊断请求<strong>{count(run.stageUsage.find(row => row.stage === 'recovery-plan')?.requests || 0)}</strong></div>
        </div>
        {run.repairs > 0 && <p className="field-help">{[
          ['正文修订', run.repairBreakdown.content], ['本地修正（不调用模型）', run.repairBreakdown.local],
          ['模型补丁', run.repairBreakdown.patch], ['重新请求', run.repairBreakdown.retry], ['未分类', run.repairBreakdown.other],
        ].filter(([, total]) => total).map(([label, total]) => `${label} ${total} 次`).join(' · ')}</p>}
        <p className="field-help">{run.reportedCalls} 次请求报告用量，{run.unreportedCalls} 次用量未知。缓存命中已计入输入，费用以服务商账单为准。</p>
        {run.stageUsage.length > 0 && <div className="run-stages"><table>
          <thead><tr><th>阶段</th><th>报告 / 请求</th><th>输入</th><th>占输入</th><th>输出</th><th>缓存命中</th><th>累计耗时</th></tr></thead>
          <tbody>{run.stageUsage.map(row => <tr key={row.stage}>
            <td>{stages[row.stage] || row.stage}</td><td>{row.completions} / {row.requests}</td><td>{row.completions ? count(row.inputTokens) : '—'}</td>
            <td>{row.inputShare == null ? '—' : (row.inputShare * 100).toFixed(1) + '%'}</td><td>{row.completions ? count(row.outputTokens) : '—'}</td>
            <td title={`${row.cacheReportedCalls} 次报告，未命中 ${count(row.cacheMissTokens)}`}>{row.cacheReportedCalls ? count(row.cacheHitTokens) : '—'}</td>
            <td>{row.timedCalls ? (row.elapsedMs / 1000).toFixed(1) + ' 秒' : '—'}</td>
          </tr>)}</tbody>
        </table></div>}
        <strong>执行顺序 · {run.timeline.length} 步</strong>
        <div className="record-list">{run.timeline.map(item => <div key={item.id}>
          <button className="record-row" disabled={busy} aria-expanded={detail?.id === item.id} onClick={() => detail?.id === item.id ? setDetail(null) : void inspect(item.id)}>
            <span>{item.chapterTitle || actions[item.action] || item.action}{item.attempt > 1 && ` · 第 ${item.attempt} 轮`}
              <small>{date(item.startedAt)} · {item.model}{item.resumedFrom && ' · 从检查点继续'}</small></span>
            <span>{states[item.status]} · {item.calls} 次调用<small>{item.usageReported ? `输入 ${count(item.inputTokens)} · 输出 ${count(item.outputTokens)}` : '用量未报告'}</small></span>
          </button>
          {detail?.id === item.id && <RecordDetail record={detail} />}
        </div>)}</div>
      </>}
    </div>
  </Modal>
}
