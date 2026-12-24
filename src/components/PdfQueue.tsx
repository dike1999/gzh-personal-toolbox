import VirtualList from './VirtualList'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, FolderOpen, Search, Trash2, X } from 'lucide-react'
import type { PdfBatchItem, PdfFileInfo } from '../shared/types'
import { formatSize } from '../lib/format'
import './PdfQueue.css'

interface Props {
  files: PdfFileInfo[]
  checked: string[]
  setChecked: (paths: string[]) => void
  onRetry: () => void
  selected?: string
  running: boolean
  results?: PdfBatchItem[]
  onSelect: (path: string) => void
  onRemove: (paths: string[]) => void
}

export default function PdfQueue({ checked, setChecked, onRetry, files, selected, running, results, onSelect, onRemove }: Props) {
  const [filter, setFilter] = useState('')
  const [failed, setFailed] = useState(false)
  const [sort, setSort] = useState('')
  const [menu, setMenu] = useState<{ path: string; x: number; y: number }>()
  const rangeAnchor = useRef<string | null>(selected ?? null)
  const statuses = useMemo(() => new Map(results?.map(item => [item.inputPath, item])), [results])
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase()
    const visible = files.filter(file => {
      const item = statuses.get(file.path)
      if (failed && results && (!item || item.ok || item.cancelled)) return false
      return (file.relativePath || file.name).toLowerCase().includes(query)
    })
    if (sort === 'name') {
      const collator = new Intl.Collator('zh', { numeric: true })
      visible.sort((a, b) => collator.compare(a.name, b.name))
    }
    if (sort === 'size') visible.sort((a, b) => b.size - a.size)
    return visible
  }, [files, sort, filter, statuses, failed, results])
  const marked = new Set(checked)
  const all = visible.length > 0 && visible.every(file => marked.has(file.path))
  useEffect(() => {
    setMenu(undefined)
  }, [files])
  useEffect(() => {
    if (!results) setFailed(false)
  }, [results])
  useEffect(() => {
    if (selected && visible.some(file => file.path === selected)) rangeAnchor.current = selected
  }, [selected, visible])
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(undefined)
    window.addEventListener('click', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', close)
    }
  }, [menu])
  if (!files.length) return null
  function selectRange(index: number) {
    const anchor = visible.findIndex(file => file.path === rangeAnchor.current)
    const start = anchor < 0 ? index : Math.min(anchor, index)
    const end = anchor < 0 ? index : Math.max(anchor, index)
    const next = new Set(checked)
    visible.slice(start, end + 1).forEach(file => next.add(file.path))
    setChecked([...next])
    const file = visible[index]
    if (file) onSelect(file.path)
  }
  function moveSelection(delta: number, extend: boolean) {
    if (!visible.length) return
    const current = visible.findIndex(file => file.path === selected)
    const nextIndex = Math.max(0, Math.min(visible.length - 1, (current < 0 ? 0 : current) + delta))
    const file = visible[nextIndex]
    if (!file) return
    if (extend) selectRange(nextIndex)
    else {
      rangeAnchor.current = file.path
      onSelect(file.path)
    }
  }
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
    if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, event.shiftKey); return }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, event.shiftKey); return }
    if (event.key === ' ' && selected) { event.preventDefault(); onSelect(selected) }
  }
  return (
    <div className="pdf-queue" tabIndex={0} onKeyDown={handleKeyDown} aria-keyshortcuts="ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Space" aria-label="PDF 文件队列，使用上下键切换，Shift 加上下键连续选择，空格预览">
      <div className="pdf-queue-tools">
        <input type="checkbox" aria-label="全选当前列表" disabled={running} checked={all} onChange={() => {
          for (const file of visible) {
            if (all) marked.delete(file.path)
            else marked.add(file.path)
          }
          setChecked([...marked])
        }} />
        <label><Search size={13} /><input type="search" placeholder="搜索文件" value={filter}
          onChange={e => setFilter(e.target.value)} /></label>
        <select aria-label="文件排序" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="">添加顺序</option><option value="name">文件名</option><option value="size">大小</option>
        </select>
        {results?.some(row => !row.ok && !row.cancelled) && <button disabled={running} onClick={onRetry}>仅重试失败项</button>}
        {results && <button aria-pressed={failed} onClick={() => setFailed(!failed)}>仅失败</button>}
        {checked.length > 0 && <button disabled={running} onClick={() => onRemove(checked)}
          title="从队列移除所选文件"><Trash2 size={14} />移除 {checked.length}</button>}
      </div>
      {!visible.length && <p>没有匹配的文件</p>}
      <VirtualList items={visible} height={32} active={visible.findIndex(file => file.path === selected)}>
        {file => {
          const status = statuses.get(file.path)
          const active = selected === file.path
          return (
            <li key={file.path} style={{ height: 32 }} onContextMenu={e => {
              e.preventDefault()
              setMenu({ path: file.path, x: Math.min(e.clientX, window.innerWidth - 160), y: Math.min(e.clientY, window.innerHeight - 105) })
            }}>
              <input type="checkbox" disabled={running} checked={marked.has(file.path)} aria-label={`选中 ${file.name}`}
                onChange={e => setChecked(e.target.checked ? [...checked, file.path] : checked.filter(p => p !== file.path))} />
              <button title={file.path} aria-current={active || undefined} onClick={(event) => {
                if (event.shiftKey) selectRange(visible.indexOf(file))
                else { rangeAnchor.current = file.path; onSelect(file.path) }
              }}>
                <FileText size={14} /><span>{file.relativePath || file.name}</span>
                {status && <small title={status.message} className={status.cancelled ? '' : status.ok ? 'ok' : 'error'}>
                  {status.cancelled ? '取消' : status.ok ? status.verifiedPages ? '已核验 ' + status.verifiedPages + ' 页' : '成功' : '失败'}
                </small>}
                <small>{formatSize(file.size)}</small>
              </button>
              <button title="从队列移除" disabled={running} onClick={() => onRemove([file.path])}><X size={15} /></button>
            </li>
          )
        }}
      </VirtualList>
      {menu && <div className="pdf-context" style={{ left: menu.x, top: menu.y }}>
        <button onClick={() => window.pdfApi.showInFolder(menu.path)}><FolderOpen size={14} />显示所在位置</button>
        <button disabled={running} onClick={() => onRemove([menu.path])}><Trash2 size={14} />从队列移除</button>
      </div>}
    </div>
  )
}
