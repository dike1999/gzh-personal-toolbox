import { useLayoutEffect } from 'react'
import type { PdfFileInfo } from '../shared/types'
import type { ToolId } from '../shared/tools'

interface DropTarget {
  busy: boolean
  append: (files: PdfFileInfo[]) => void
  currentPaths?: () => string[]
}

export interface DropResult {
  added: number
  duplicates: number
  rejected: number
  message?: string
}

const targets = new Map<ToolId, DropTarget>()

export function useFileDrop(id: ToolId, busy: boolean, append: (files: PdfFileInfo[]) => void, currentPaths?: () => string[]) {
  useLayoutEffect(() => {
    targets.set(id, { busy, append, currentPaths })
    return () => { targets.delete(id) }
  }, [id, busy, append, currentPaths])
}

export function mergeFiles<T extends { path: string }>(current: T[], incoming: T[]): T[] {
  const seen = new Set<string>()
  return [...current, ...incoming].filter(({ path }) => {
    const key = /^[a-z]:\\/i.test(path) ? path.toLowerCase() : path
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function canDrop(id: ToolId) {
  return targets.has(id) && !targets.get(id)?.busy
}

export async function importDrop(id: ToolId, dropped: FileList): Promise<DropResult> {
  if (!canDrop(id)) return { added: 0, duplicates: 0, rejected: dropped.length, message: '当前工具暂时无法接收文件' }
  const paths = Array.from(dropped, file => (file as File & { path?: string }).path).filter((p): p is string => !!p)
  if (!paths.length) return { added: 0, duplicates: 0, rejected: dropped.length, message: '请从系统文件管理器选择本地文件' }
  const files = await window.workspaceApi.readDrop(paths, id === 'doc-rename')
  const target = targets.get(id)
  if (!target || target.busy) return { added: 0, duplicates: 0, rejected: paths.length, message: '任务已开始，未追加文件' }
  if (!files.length) return { added: 0, duplicates: 0, rejected: paths.length, message: '没有可导入的文件' }
  const existing = new Set(target.currentPaths?.() ?? [])
  const incoming = mergeFiles([], files)
  const unique = incoming.filter(file => !existing.has(file.path))
  const duplicates = incoming.length - unique.length
  target.append(unique)
  return { added: unique.length, duplicates, rejected: Math.max(0, paths.length - incoming.length) }
}
