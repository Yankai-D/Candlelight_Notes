import { useState } from 'react'
import { BookOpen, LoaderCircle, Pause, Play, RotateCcw, Sparkles } from 'lucide-react'
import { CourseSamplePreview } from './CourseSamplePreview'
import '../node-study.css'

export type NodeStudyState = {
  status: string; stage: string; error?: string; question?: string;
  unit?: { title: string; blocks: { id: string; text: string; basis: string; sourceIds: string[] }[]; boundary: string };
  sources?: { id: string; title: string; url: string; extent: string; level: string }[];
  metrics?: { modelCalls: number; completionTokens: number };
}
export function NodeStudy({ state, disabled, onStart, onPause, deepen = false }: {
  state?: NodeStudyState; disabled: boolean; deepen?: boolean;
  onStart: (question: string, refresh: boolean) => void; onPause: () => void;
}) {
  const [question, setQuestion] = useState(state?.question || '')
  const running = state?.status === 'running', unit = state?.unit
  const needsEvidence = state?.status === 'needs-evidence'
  return <section className="node-study" aria-label="节点短讲解">
    <div className="node-study-heading"><span><BookOpen size={15}/>{deepen ? '沿着当前问题深入' : '围绕问题，直接理解'}</span>{unit && <small>已保存</small>}</div>
    {unit ? <>
      <h3>{unit.title}</h3>
      <CourseSamplePreview paragraphs={unit.blocks}/>
      <details className="node-study-evidence"><summary>依据与适用范围</summary>
        <CourseSamplePreview paragraphs={[{id:'boundary',text:unit.boundary}]}/>
        {state.sources?.length ? state.sources.map(source => <p key={source.id}>
          {source.url.startsWith('https://') ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> : <strong>{source.title}</strong>}
          <small>{source.level === 'abstract' ? '摘要依据 · ' : ''}{source.extent}</small>
        </p>) : <p>这段讲解未引用已读取的外部材料；其中的例子和推论需要结合适用条件理解。</p>}
      </details>
    </> : <p className="node-study-intro">{deepen ? '承接已有解释，进一步讲清机制、条件、数学或实现。可以指定问题，整理后保存在这里。' : '从一个具体问题讲清关键机制、怎样判断，以及适用的边界。整理后保存在这个节点，不必先读完整篇论文。'}</p>}
    {running && <div className="node-study-progress" role="status"><LoaderCircle className="spin" size={14}/><span>{state.stage}</span><button disabled={disabled} onClick={onPause}><Pause size={13}/>暂停</button></div>}
    {!running && state?.error && <p className="ideal-notice" role="status">{state.error}</p>}
    {!running && (!state || !unit || state.status !== 'ready') && <button className="primary" disabled={disabled} onClick={() => onStart(state?.question || '', needsEvidence)}>
      {state ? <Play size={14}/> : <Sparkles size={14}/>}{needsEvidence ? '补充资料后重新整理' : state ? '继续整理讲解' : deepen ? '深入讲解' : '生成短讲解'}
    </button>}
    {!running && <details className="node-study-adjust"><summary>{state ? '调整这段讲解' : '指定想弄懂的问题'}</summary>
      <label>想弄懂什么<textarea aria-label="短讲解问题" value={question} maxLength={2000} placeholder="留空时围绕本节点的学习目标展开" onChange={e => setQuestion(e.target.value)}/></label>
      <button className="secondary" disabled={disabled} onClick={() => onStart(question.trim(), !!state)}><RotateCcw size={13}/>{state ? '重新整理' : '按这个问题整理'}</button>
      {unit && <small>新讲解完成前，保留当前版本。</small>}
    </details>}
  </section>
}
