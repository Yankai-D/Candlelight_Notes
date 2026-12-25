import type { Editor } from '@tiptap/core'

// Inside an existing slip the whole slip is the anchor. Else use the
// paragraph itself, even in a list item or a quotation.
export function insertionDepth($from: Editor['state']['selection']['$from']) {
  for (let i = 1; i <= $from.depth; i++) {
    if ($from.node(i).type.name === 'explanation') return i
  }
  return $from.parent.isTextblock ? $from.depth : Math.min(1, $from.depth)
}
