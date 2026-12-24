import { useCallback, useEffect, useRef, useState } from 'react'

export interface UndoAction {
  label: string
  undo: () => void
  redo: () => void
}

export function useUndoRedo(scope: string) {
  const undoStack = useRef<UndoAction[]>([])
  const redoStack = useRef<UndoAction[]>([])
  const [, redraw] = useState(0)

  const push = useCallback((action: UndoAction) => {
    undoStack.current = [...undoStack.current.slice(-39), action]
    redoStack.current = []
    redraw((value) => value + 1)
  }, [])

  const undo = useCallback(() => {
    const action = undoStack.current.pop()
    if (!action) return false
    action.undo()
    redoStack.current.push(action)
    redraw((value) => value + 1)
    window.dispatchEvent(new CustomEvent('toolbox:notice', { detail: { message: `已撤销：${action.label}` } }))
    return true
  }, [])

  const redo = useCallback(() => {
    const action = redoStack.current.pop()
    if (!action) return false
    action.redo()
    undoStack.current.push(action)
    redraw((value) => value + 1)
    window.dispatchEvent(new CustomEvent('toolbox:notice', { detail: { message: `已重做：${action.label}` } }))
    return true
  }, [])

  useEffect(() => {
    function handle(event: Event) {
      const detail = (event as CustomEvent<{ scope?: string }>).detail
      if (detail?.scope !== scope) return
      if (event.type === 'toolbox:undo') undo()
      else redo()
    }
    window.addEventListener('toolbox:undo', handle)
    window.addEventListener('toolbox:redo', handle)
    return () => {
      window.removeEventListener('toolbox:undo', handle)
      window.removeEventListener('toolbox:redo', handle)
    }
  }, [redo, scope, undo])

  return { push, undo, redo, canUndo: undoStack.current.length > 0, canRedo: redoStack.current.length > 0 }
}
