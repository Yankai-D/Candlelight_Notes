import { Suspense, lazy } from 'react'
import type { Editor, JSONContent } from '@tiptap/core'
import { BookOpen, FileText, Leaf, Copy, Check } from 'lucide-react'
import type { LearningDocument, SelectionContext } from '../types'
import { chapterHeading, noteCover, textOf } from '../../shared/document.mjs'
import { overviewChapter } from '../../shared/paper-overview.mjs'
import { notebookKey } from '../../shared/notebooks.mjs'
import { brand } from '../../shared/brand.mjs'
import { SourceLabels } from './SourceLabels'
import { useSourceFigures } from '../sourceFigures'

const NoteEditor = lazy(() => import('./NoteEditor').then(module => ({ default: module.NoteEditor })))
type Props = {
  document: LearningDocument; fontSize: number; readOnly: boolean; finished: boolean;
  highlight?: { chapterId: string; from: number; to: number };
  onChange: (chapterId: string, content: JSONContent) => void;
  onSelection: (chapterId: string, selection: SelectionContext) => void;
  onReady: (chapterId: string, editor: Editor) => void;
  onAddNote: (chapterId: string) => void;
  onFinish: () => void;
  onSource: (chapterId: string) => void;
  onMakeOverview?: () => void;
  onCopyOverview: (chapter: LearningDocument['chapters'][number]) => void;
}

export function ContinuousNotes({ document, fontSize, readOnly, finished, highlight, onChange, onSelection, onReady, onAddNote, onFinish, onSource, onMakeOverview, onCopyOverview }: Props) {
  const figures=useSourceFigures(document)
  const { title, subtitle } = noteCover(document)
  const abstract = onMakeOverview && overviewChapter(document)
  return <SourceLabels.Provider value={document.pages}><article className="learning-article continuous-article" style={{ '--prose-size': `${fontSize}px` } as React.CSSProperties}>
    <header className="document-reading-header">
      <div className="article-kicker">{brand.englishName}</div>
      {title && <h1 className="article-title">{title}</h1>}
      {subtitle && <p className="article-subtitle">{subtitle}</p>}
    </header>
    {document.chapters.map((chapter, index) => {
      const heading = chapterHeading(document, chapter, index)
      return <section className={`flow-chapter${heading.fromBody ? ' flow-body-heading' : ''}`} data-note-chapter={chapter.id} key={notebookKey(document, chapter.id)} aria-label={chapter.title}>
      <header className="flow-chapter-heading">
        <span className="flow-chapter-index">{String(index + 1).padStart(2, '0')}</span>
        <div>{heading.title && <h2 id={`chapter-title-${chapter.id}`}>{heading.title}</h2>}{heading.subtitle && <p>{heading.subtitle}</p>}</div>
        {chapter.overview && chapter.overview !== 'draft'
          ? <button className="chapter-source-link overview-action" title="复制副标题、速览正文和 arXiv 链接" onClick={() => onCopyOverview(chapter)}><Copy size={12} />复制速览</button>
          : abstract?.id === chapter.id && <button className="chapter-source-link overview-action" title="结合全篇重写摘要，首版保留在修改记录中" onClick={onMakeOverview}>生成速览</button>}
        <button className="chapter-source-link" title="查看本章原文" onClick={() => onSource(chapter.id)}><FileText size={12} /> {document.entryType === 'note' ? '来源' : `p.${chapter.sourcePages[0]}`}</button>
      </header>
      {chapter.status === 'empty' && !textOf(chapter.content).trim() && <div className="empty-chapter">
        <BookOpen size={24} strokeWidth={1.3} /><h3>这部分笔记还在等待生长</h3><p>首次全文整理会依次填入这里，已完成的内容可以先读。</p>
      </div>}
      <Suspense fallback={<div className="editor-loading">正在打开笔记…</div>}>
        <NoteEditor identity={notebookKey(document, chapter.id)} content={chapter.content} figures={figures.filter(f=>f.chapter===chapter.id)} toolbar={false} readOnly={readOnly}
          highlight={highlight?.chapterId === chapter.id ? highlight : undefined}
          onChange={content => onChange(chapter.id, content)} onSelection={selection => onSelection(chapter.id, selection)}
          onReady={editor => onReady(chapter.id, editor)} onAddNote={() => onAddNote(chapter.id)} />
      </Suspense>
    </section>})}
    {document.chapters.every(c => c.status === 'ready') && <button className="secondary reading-finished" disabled={finished} onClick={onFinish}>{finished ? <Check size={14} /> : <Leaf size={14} />}{finished ? '已标记为已读' : '标记为已读'}</button>}
  </article></SourceLabels.Provider>
}
