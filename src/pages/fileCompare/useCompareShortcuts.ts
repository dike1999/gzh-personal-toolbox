import { useEffect } from 'react'
import {
  activeWorkspaceTool,
  isEditableTarget,
  isShortcutBlocked,
  useToolShortcuts,
} from '../../hooks/useToolShortcuts'
import type { FileCompareModel } from './useFileCompare'

export function useCompareShortcuts(model: FileCompareModel): void {
  const { visibleDiffs, selectedId, selectDiff } = model
  useToolShortcuts('file-compare', {
    open: model.running ? undefined : () => model.pickPair(),
    start: model.fileA && model.fileB && !model.running ? () => model.rerun() : undefined,
    cancel: model.running ? model.cancel : undefined,
  })

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (activeWorkspaceTool() !== 'file-compare' || isShortcutBlocked() || isEditableTarget(event.target)) return
      if (event.metaKey || event.ctrlKey) return
      const key = event.key.toLowerCase()
      const next = key === 'j' || (event.altKey && event.key === 'ArrowDown')
      const prev = key === 'k' || (event.altKey && event.key === 'ArrowUp')
      if (!next && !prev) return
      const items = visibleDiffs
      if (!items.length) return
      event.preventDefault()
      const index = items.findIndex((item) => item.id === selectedId)
      if (index < 0) {
        selectDiff((next ? items[0] : items[items.length - 1]).id)
        return
      }
      const target = next
        ? items[(index + 1) % items.length]
        : items[(index - 1 + items.length) % items.length]
      selectDiff(target.id)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visibleDiffs, selectedId, selectDiff])
}
