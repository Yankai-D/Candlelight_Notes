export type TreeTopic = { id: string; label: string; description: string; documentIds: string[]; unclassified?: boolean }
export type TreeDomain = { id: string; label: string; topics: TreeTopic[]; documentIds: string[] }

// Space is budgeted from the roots up. Reduce ornament, then metadata and
// line counts, without scaling the type or discarding documents.
const densities = [
  { name: 'full', column: 130, step: 62, label: 54, gap: 12, base: 145, arch: 30 },
  { name: 'compact', column: 125, step: 44, label: 43, gap: 10, base: 92, arch: 18 },
  { name: 'short', column: 116, step: 28, label: 39, gap: 7, base: 80, arch: 10 },
  { name: 'dense', column: 111, step: 23, label: 23, gap: 5, base: 76, arch: 6 },
  { name: 'tight', column: 100, step: 21, label: 21, gap: 3, base: 68, arch: 0 },
]

export function layoutTree(domains: TreeDomain[], width: number, availableHeight: number) {
  const groups = domains.flatMap(domain => domain.topics.flatMap(topic => {
    const count = Math.ceil(topic.documentIds.length / 4)
    return Array.from({ length: count }, (_, index) => ({ domain, topic, index,
      label: index === 0 && !topic.unclassified ? topic.label : '',
      ids: topic.documentIds.slice(index * 4, index * 4 + 4),
    }))
  }))
  const inner = Math.max(1, width - 30)
  const folderColumns = Math.max(1, Math.floor(inner / 100))
  const folderRows = Math.max(1, Math.ceil(domains.length / folderColumns))
  const folderExtra = Math.min(folderRows - 1, 1) * 31
  function measure(density: typeof densities[number]) {
    const columns = Math.max(1, Math.min(groups.length, Math.floor(inner / density.column)))
    const rows = Array.from({ length: Math.ceil(groups.length / columns) }, (_, index) => {
      const items = groups.slice(index * columns, (index + 1) * columns)
      const leaves = Math.max(...items.map(item => item.ids.length)) * density.step
      const labels = items.some(item => item.label) ? density.label : 0
      return { items, leaves, height: leaves + labels + density.gap }
    })
    const baseHeight = density.base + folderExtra
    const contentHeight = rows.reduce((n, row) => n + row.height, baseHeight)
    // System font metrics affect the height left by the toolbar. Use the
    // crown's spare padding before making an otherwise complete tree scroll.
    const padding = density.name === 'tight' ? Math.min(24, Math.max(12, availableHeight - contentHeight)) : 24
    const required = contentHeight + padding
    return { density, columns, rows, baseHeight, required }
  }
  const options = densities.map(measure)
  const { density, columns, rows, baseHeight, required } =
    options.find(option => option.required <= availableHeight) || options[options.length - 1]
  const height = Math.max(availableHeight, required)
  const crownHeight = height - baseHeight
  const slotWidth = inner / columns
  const extra = height - required
  const arch = Math.min(density.arch, extra / Math.max(1, rows.length))
  const space = Math.min(38, (extra - arch * rows.length) / Math.max(1, rows.length))
  let top = crownHeight
  const boughs = rows.slice().reverse().map(row => {
    top -= row.height + arch + space
    return row.items.map((group, column) => {
      const fraction = (column + .5) / row.items.length
      const x = width / 2 + (fraction - .5) * row.items.length * slotWidth
      const y = top + row.leaves + space / 2 + arch * (1 - Math.sin(fraction * Math.PI))
      const leafWidth = Math.min(230, slotWidth - 20)
      const leaves = group.ids.map((id, leaf) => ({ id,
        x: x - leafWidth / 2 + (leaf % 2 ? 6 : 0),
        y: y - (group.ids.length - leaf) * density.step,
        width: leafWidth,
      }))
      return { id: `${group.topic.id}-${group.index}`, domainId: group.domain.id, topicId: group.topic.id,
        x, y, leaves, label: group.label, labelWidth: Math.min(220, slotWidth - 8) }
    })
  }).reverse().flat()

  // Reserve distinct folder positions even when many rows of branches have
  // nearly identical horizontal centres.
  const placedDomains = domains.map((domain, index) => {
    const count = Math.min(folderColumns, domains.length - Math.floor(index / folderColumns) * folderColumns)
    const slot = Math.min(320, inner / count)
    const x = width / 2 + (index % folderColumns - (count - 1) / 2) * slot
    return { ...domain, x, y: crownHeight + 16 + Math.floor(index / folderColumns) * 31, width: slot - 6,
      boughs: boughs.filter(bough => bough.domainId === domain.id) }
  })
  return { width, height, domains: placedDomains, crownHeight, baseHeight, folderHeight: 32 + folderExtra, density: density.name,
    root: { x: width / 2, y: height - (density.name === 'full' ? 77 : density.name === 'tight' ? 17 : 21) } }
}
