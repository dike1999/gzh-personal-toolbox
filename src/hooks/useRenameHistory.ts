import { useEffect, useRef, useState } from 'react'
import type { RenameItemResult, RenamePair, PdfFileInfo } from '../shared/types'

interface Batch {
  at: number
  items: RenamePair[]
  restored: number
}

export function remapPath(value: string, moves: RenamePair[]) {
  return moves.reduce((path, move) => {
    if (path === move.from) return move.to
    if (move.folder && path.startsWith(move.from) && /[\\/]/.test(path[move.from.length])) {
      return move.to + path.slice(move.from.length)
    }
    return path
  }, value)
}

export function remapFiles(files: PdfFileInfo[], moves: RenamePair[]) {
  const direct = new Map(moves.map(move => [move.from, move.to]))
  const folders = moves.some(move => move.folder)
  return files.map(file => {
    const path = folders ? remapPath(file.path, moves) : direct.get(file.path) ?? file.path
    if (file.path === path) return file
    const name = path.split(/[\\/]/).pop() || file.name
    return { ...file, path, name, relativePath: name }
  })
}

function validBatch(row: Batch) {
  return row && Number.isSafeInteger(row.at) && Number.isSafeInteger(row.restored) &&
    Array.isArray(row.items) && row.items.every(item => item && typeof item.from === 'string' &&
      typeof item.to === 'string' && typeof item.stamp === 'string' && !!item.stamp)
}

export function useRenameHistory(key: 'rename' | 'docRename', onRestore: (moves: RenamePair[]) => void) {
  const [entries, setEntries] = useState<Batch[]>([])
  const [notice, setNotice] = useState('')
  const [undoing, setUndoing] = useState(false)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const busy = useRef(false)

  useEffect(() => {
    let disposed = false
    async function load() {
      try {
        const payload = await window.workspaceApi.getHistory(key)
        const rows = payload ? JSON.parse(payload) : []
        if (!Array.isArray(rows) || !rows.every(validBatch)) throw new Error()
        if (!disposed) setEntries(rows.slice(0, 20))
      } catch {
        if (!disposed) setNotice('历史记录无法读取，本次记录可能仅在当前窗口有效')
      } finally {
        if (!disposed) setReady(true)
      }
    }
    void load()
    return () => { disposed = true }
  }, [key])

  async function save(rows: Batch[]) {
    setEntries(rows)
    try {
      await window.workspaceApi.setHistory(key, JSON.stringify(rows))
    } catch {
      setNotice('记录未写入磁盘，请在关闭窗口前检查结果')
    }
  }

  async function record(results: RenameItemResult[]) {
    const items = results.filter(m => m.ok && m.stamp && m.from !== m.to)
      .map(({ from, to, stamp, folder }) => ({ from, to, stamp, folder }))
    if (items.length) await save([{ at: Date.now(), items, restored: 0 }, ...entries].slice(0, 20))
  }

  async function undo(at: number) {
    const entry = entries.find(item => item.at === at)
    if (!entry || busy.current || !entry.items.length) return
    busy.current = true
    setUndoing(true)
    setNotice('')
    const restored: RenamePair[] = []
    const pending = [...entry.items]
    let reason = ''
    try {
      // Parent directories were renamed last. Restore them first, then the files.
      for (let index = pending.length - 1; index >= 0; index--) {
        const { from, to, stamp, folder } = pending[index]
        const reverse = { from: to, to: from, stamp, folder }
        const response = await window.pdfApi.rename([reverse])
        const item = response.ok && response.result.items[0]
        if (!item || !item.ok) {
          reason = (item && item.message) || '撤销失败'
          if (folder) break
          continue
        }
        restored.push(reverse)
        pending.splice(index, 1)
      }
    } catch {
      reason = '操作中断，请核对文件'
    } finally {
      setNotice(`已恢复 ${restored.length} 项${reason ? '，' + reason : ''}`)
      if (restored.length) {
        onRestore(restored)
        await save(entries.map(row => row.at === at
          ? { ...entry, items: pending, restored: entry.restored + restored.length }
          : row))
      }
      busy.current = false
      setUndoing(false)
    }
  }
  return { entries, notice, undoing, open, setOpen, ready, record, undo }
}
