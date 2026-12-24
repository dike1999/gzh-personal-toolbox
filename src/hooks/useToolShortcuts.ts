import { useEffect, useRef } from 'react'
import type { ToolId } from '../shared/tools'

interface ToolShortcutOptions {
  open?: () => void | Promise<void>
  start?: () => void | Promise<void>
  cancel?: () => void
}

export function isShortcutBlocked(): boolean {
  return Boolean(document.querySelector('dialog[open], .cmd-overlay'))
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'
}

export function activeWorkspaceTool(): string | undefined {
  return document.querySelector<HTMLElement>('main.workspace:not([hidden])')?.dataset.tool
}

export function useToolShortcuts(tool: ToolId, options: ToolShortcutOptions): void {
  const latest = useRef(options)
  latest.current = options

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (activeWorkspaceTool() !== tool || isShortcutBlocked()) return
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (mod && !event.shiftKey && !event.altKey && key === 'o') {
        if (!latest.current.open) return
        event.preventDefault()
        void latest.current.open()
        return
      }
      if (mod && !event.shiftKey && !event.altKey && event.key === 'Enter') {
        if (!latest.current.start) return
        event.preventDefault()
        void latest.current.start()
        return
      }
      if (event.key === 'Escape' && !mod && !event.altKey && !isEditableTarget(event.target)) {
        if (!latest.current.cancel) return
        event.preventDefault()
        latest.current.cancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tool])
}
