import type { LearningDocument } from '../types'
import { defaultNotebookId, noteTemplates } from '../../shared/learning-templates.mjs'

export function LearningControls({ document, onChange, locked }: {
  document: LearningDocument; onChange: (id: string) => void; locked: boolean
}) {
  const current = document.activeNotebookId || defaultNotebookId
  const notebooks = document.notebooks || {}
  if (document.entryType === 'note') return null
  const options = [...Object.values(noteTemplates), ...Object.values(notebooks).filter(n => !(n.id in noteTemplates))]
  return <div className="learning-controls">
    <label className="learning-control-heading" htmlFor="reading-mode">阅读方式</label>
    <select id="reading-mode" aria-label="阅读方式" value={current} disabled={locked} onChange={e => onChange(e.target.value)}>
      {options.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
    </select>
  </div>
}
