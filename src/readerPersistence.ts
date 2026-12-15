import type { LearningDocument } from './types'
import { readingPosition } from '../shared/reading-position.mjs'

type Position = ReturnType<typeof readingPosition>
type Options = {
  save: (doc: LearningDocument) => Promise<unknown>
  remember: (position: Position) => Promise<unknown>
  status: (state: 'saving' | 'saved' | 'failed', error?: Error) => void
  positionError: () => void
  onConflicts?: (ids: string[]) => void
}

// Navigation has its own clock. Scrolling neither creates nor postpones an
// edit. The latest failed edit stays pending until a successful write.
export function readerPersistence({ save, remember, status, positionError, onConflicts }: Options) {
  let editTimer: ReturnType<typeof setTimeout> | undefined
  let positionTimer: ReturnType<typeof setTimeout> | undefined
  let pending: LearningDocument | undefined, writing: Promise<void> | undefined
  const conflicts = new Map<string, Error>()
  const points = new Map<string, Position>()
  let recording: Promise<void> | undefined
  let retry = 0
  const retryDelays = [800, 2400]

  function flushPosition(): Promise<void> {
    clearTimeout(positionTimer)
    if (recording) return recording
    if (!points.size) return Promise.resolve()
    recording = (async () => {
      // Keep a failed bookmark until a newer position supersedes it. A
      // failure in one notebook must not starve another notebook's writes.
      const failed = new Set<Position>()
      while (true) {
        const next = [...points].find(([, value]) => !failed.has(value))
        if (!next) break
        const [key, value] = next
        try {
          await remember(value)
          if (points.get(key) === value) points.delete(key)
        } catch { failed.add(value) }
      }
      if (!points.size) retry = 0
      else if (retry < retryDelays.length) positionTimer = setTimeout(() => void flushPosition(), retryDelays[retry++])
      else if (retry++ === retryDelays.length) positionError()
    })().finally(() => { recording = undefined })
    return recording
  }
  async function flushEdit(): Promise<void> {
    clearTimeout(editTimer)
    if (writing) return writing
    if (!pending) return
    writing = (async () => {
      while (pending) {
        const doc: LearningDocument = pending
        try { await save(doc) }
        catch (error) {
          if (!(error instanceof Error) || !('code' in error && error.code === 'NOTE_WRITE_CONFLICT')) throw error
          // The application keeps the editable copy in its document list.
          // Don't send it to the stale disk snapshot again on every navigation.
          conflicts.set(doc.id, error)
          if (pending?.id === doc.id) pending = undefined
          onConflicts?.([...conflicts.keys()])
          status('failed', error)
          return
        }
        if (doc === pending) pending = undefined
      }
      status('saved')
    })().catch(error => { status('failed', error); throw error }).finally(() => { writing = undefined })
    return writing
  }
  function move(doc: LearningDocument) {
    if (doc.storageIssue || !doc.activeNotebookId) return
    points.set(doc.id + ':' + doc.activeNotebookId, readingPosition(doc))
    retry = 0
    clearTimeout(positionTimer)
    positionTimer = setTimeout(() => void flushPosition(), 1000)
  }
  return {
    move,
    hasConflict(id: string) { return conflicts.has(id) },
    unresolved() { return conflicts.size > 0 },
    resolved(id: string) {
      conflicts.delete(id)
      onConflicts?.([...conflicts.keys()])
    },
    activate(id: string) {
      const conflict = conflicts.get(id)
      if (conflict) status('failed', conflict)
      else if (!pending && !writing) status('saved')
    },
    edit(doc: LearningDocument) {
      if (doc.storageIssue) return
      if (conflicts.has(doc.id)) return
      pending = doc
      if (points.has(doc.id + ':' + doc.activeNotebookId)) move(doc)
      status('saving')
      clearTimeout(editTimer)
      editTimer = setTimeout(() => void flushEdit().catch(() => {}), 400)
    },
    async flush(scope: 'all' | 'navigation' | { id: string } = 'all') {
      await Promise.all([flushEdit(), flushPosition()])
      if (scope === 'navigation') return
      if (scope === 'all' ? conflicts.size : conflicts.has(scope.id)) {
        throw new Error('有笔记的磁盘版本已被其他应用修改，请先处理保存冲突。')
      }
    },
  }
}
