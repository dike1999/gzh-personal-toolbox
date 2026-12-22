import { useLayoutEffect } from 'react'
import type { PdfFileInfo } from '../shared/types'
import type { ToolId } from '../shared/tools'

const targets = new Map<ToolId, { busy: boolean; append: (files: PdfFileInfo[]) => void }>()

export function useFileDrop(id: ToolId, busy: boolean, append: (files: PdfFileInfo[]) => void) {
  useLayoutEffect(() => {
    targets.set(id, { busy, append })
    return () => { targets.delete(id) }
  }, [id, busy, append])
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

export async function importDrop(id: ToolId, dropped: FileList) {
  if (!canDrop(id)) return '当前工具暂时无法接收文件'
  const paths = Array.from(dropped, file => (file as File & { path?: string }).path).filter((p): p is string => !!p)
  if (!paths.length) return '请从系统文件管理器选择本地文件'
  const files = await window.workspaceApi.readDrop(paths, id === 'doc-rename')
  const target = targets.get(id)
  if (!target || target.busy) return '任务已开始，未追加文件'
  if (!files.length) return '没有可导入的文件'
  target.append(mergeFiles([], files))
  return ''
}
