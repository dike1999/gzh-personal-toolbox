import { useEffect, useRef, useState } from 'react'
import { FileText, FolderOpen, Search, Trash2, X } from 'lucide-react'
import type { PdfBatchItem, PdfFileInfo } from '../shared/types'
import { formatSize } from '../lib/format'
import './PdfQueue.css'

interface Props {
  files: PdfFileInfo[]
  selected?: string
  running: boolean
  results?: PdfBatchItem[]
  onSelect: (path: string) => void
  onRemove: (paths: string[]) => void
}

export default function PdfQueue({ files, selected, running, results, onSelect, onRemove }: Props) {
  const [filter, setFilter] = useState('')
  const [failed, setFailed] = useState(false)
  const [sort, setSort] = useState('')
  const [checked, setChecked] = useState<string[]>([])
  const [menu, setMenu] = useState<{ path: string; x: number; y: number }>()
  const current = useRef<HTMLLIElement>(null)
  const statuses = new Map(results?.map(item => [item.inputPath, item]))
  const visible = files.filter(file => {
    const item = statuses.get(file.path)
    if (failed && results && (!item || item.ok || item.cancelled)) return false
    return (file.relativePath || file.name).toLowerCase().includes(filter.toLowerCase())
  })
  if (sort === 'name') visible.sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true }))
  if (sort === 'size') visible.sort((a, b) => b.size - a.size)
  const marked = new Set(checked)
  const all = visible.length > 0 && visible.every(file => marked.has(file.path))
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  useEffect(() => {
    setChecked([])
    setMenu(undefined)
  }, [files])
  useEffect(() => {
    if (!results) setFailed(false)
  }, [results])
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
  return (
    <div className="pdf-queue">
      <div className="pdf-queue-tools">
        <input type="checkbox" aria-label="全选当前列表" checked={all} onChange={() => {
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
        {results && <button aria-pressed={failed} onClick={() => setFailed(!failed)}>仅失败</button>}
        {checked.length > 0 && <button disabled={running} onClick={() => onRemove(checked)}
          title="从队列移除所选文件"><Trash2 size={14} />移除 {checked.length}</button>}
      </div>
      {!visible.length && <p>没有匹配的文件</p>}
      <ul>
        {visible.map(file => {
          const status = statuses.get(file.path)
          const active = selected === file.path
          return (
            <li key={file.path} ref={active ? current : undefined} onContextMenu={e => {
              e.preventDefault()
              setMenu({ path: file.path, x: Math.min(e.clientX, window.innerWidth - 160), y: Math.min(e.clientY, window.innerHeight - 105) })
            }}>
              <input type="checkbox" checked={marked.has(file.path)} aria-label={`选中 ${file.name}`}
                onChange={e => setChecked(e.target.checked ? [...checked, file.path] : checked.filter(p => p !== file.path))} />
              <button title={file.path} aria-current={active || undefined} onClick={() => onSelect(file.path)}>
                <FileText size={14} /><span>{file.relativePath || file.name}</span>
                {status && <small title={status.message} className={status.cancelled ? '' : status.ok ? 'ok' : 'error'}>
                  {status.cancelled ? '取消' : status.ok ? '成功' : '失败'}
                </small>}
                <small>{formatSize(file.size)}</small>
              </button>
              <button title="从队列移除" disabled={running} onClick={() => onRemove([file.path])}><X size={15} /></button>
            </li>
          )
        })}
      </ul>
      {menu && <div className="pdf-context" style={{ left: menu.x, top: menu.y }}>
        <button onClick={() => window.pdfApi.showInFolder(menu.path)}><FolderOpen size={14} />显示所在位置</button>
        <button disabled={running} onClick={() => onRemove([menu.path])}><Trash2 size={14} />从队列移除</button>
      </div>}
    </div>
  )
}
