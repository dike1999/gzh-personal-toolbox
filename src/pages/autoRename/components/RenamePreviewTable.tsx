import VirtualList from '../../../components/VirtualList'
import { useState } from 'react'
import { ArrowDownAZ, ArrowUpAZ, RefreshCw } from 'lucide-react'
import './RenamePreviewTable.css'
import type { RenamePreviewRow } from '../useAutoRename'

function diffParts(before: string, after: string) {
  if (before === after) {
    return { beforePrefix: before, beforeChanged: '', beforeSuffix: '', afterPrefix: after, afterChanged: '', afterSuffix: '' }
  }
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1
  }
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }

  return {
    beforePrefix: before.slice(0, start),
    beforeChanged: before.slice(start, endBefore + 1),
    beforeSuffix: before.slice(endBefore + 1),
    afterPrefix: after.slice(0, start),
    afterChanged: after.slice(start, endAfter + 1),
    afterSuffix: after.slice(endAfter + 1),
  }
}

interface RenamePreviewTableProps {
  rows: RenamePreviewRow[]
  running: boolean
  conflicts: Record<string, string>
  checking: boolean
  recheck: () => void
  selected: Record<string, boolean>
  onToggle: (from: string) => void
  onToggleAll: (checked: boolean) => void
  onUsePrefix: (prefix: string) => void
  onUseSuffix: (suffix: string) => void
}

export default function RenamePreviewTable({
  rows, running, checking, conflicts, recheck,
  selected,
  onToggle,
  onToggleAll,
  onUsePrefix,
  onUseSuffix,
}: RenamePreviewTableProps) {
  const [order, setOrder] = useState(0)
  const [query, setQuery] = useState('')
  const [onlyConflict, setOnlyConflict] = useState(false)
  const visible = rows.filter(row => (!onlyConflict || conflicts[row.from]) &&
    (row.fromName + row.toName).toLowerCase().includes(query.trim().toLowerCase()))
  if (order) visible.sort((a, b) => order * a.fromName.localeCompare(b.fromName, 'zh-CN', { numeric: true }))
  const changed = rows.filter(row => row.changed)
  const allChecked = !!changed.length && changed.every(row => selected[row.from])
  const count = changed.filter(row => selected[row.from] && !conflicts[row.from]).length

  return (
    <section className="rename-preview">
      <header className="preview-head">
        <label className="preview-check-all">
          <input
            type="checkbox"
            disabled={running || !changed.length}
            checked={allChecked}
            onChange={(event) => onToggleAll(event.target.checked)}
          />
          <span>全选</span>
        </label>
        <input aria-label="搜索文件名" className="rename-search" placeholder="搜索文件名" value={query}
          onChange={event => setQuery(event.target.value)} />
        <button className="status-link" aria-pressed={onlyConflict} onClick={() => setOnlyConflict(!onlyConflict)}>
          {onlyConflict ? '全部' : `冲突 ${Object.keys(conflicts).length}`}
        </button>
        <button className="icon-btn" aria-label="按文件名排序" aria-pressed={!!order}
          title={order === 1 ? '降序' : order ? '恢复导入顺序' : '升序'}
          onClick={() => setOrder(order === 0 ? 1 : order === 1 ? -1 : 0)}>
          {order === 1 ? <ArrowUpAZ size={15} /> : <ArrowDownAZ size={15} />}
        </button>
        <button className="icon-btn" title="重新预检" disabled={running || checking} onClick={recheck}>
          <RefreshCw size={14} />
        </button>
        <span className="preview-count">{checking ? '预检中' : `可执行 ${count}`}</span>
      </header>

      {rows.length === 0 ? (
        <div className="preview-empty">
          <span>先选择文件或文件夹</span>
          <span>规则会实时套用到文件名上</span>
        </div>
      ) : (
        <div className="preview-table">
          {!visible.length && <div className="preview-empty">没有匹配的文件</div>}
          <VirtualList className="preview-list" items={visible} height={84}>
            {row => {
              const diff = diffParts(row.fromName, row.toName)
              return (
              <li style={{ height: 84 }} key={row.from} className={`preview-row${row.changed ? ' is-changed' : ''}`}>
                <input
                  type="checkbox"
                  checked={Boolean(selected[row.from])}
                  onChange={() => onToggle(row.from)}
                  disabled={running || !row.changed}
                />
                <div className="preview-pair">
                  <div className="preview-line">
                    <span className="preview-label">前</span>
                    <span className="preview-before" title={row.from}>
                      {diff.beforePrefix}
                      {diff.beforeChanged && <mark className="diff-before">{diff.beforeChanged}</mark>}
                      {diff.beforeSuffix}
                    </span>
                    <button
                      className="preview-prefix-btn" disabled={running}
                      title="先在“前”文件名中选中一段文字，再点这里作为去除前缀"
                      onClick={() => {
                        const selected = window.getSelection()?.toString().trim()
                        if (selected) onUsePrefix(selected)
                      }}
                    >
                      选为前缀
                    </button>
                    <button
                      className="preview-prefix-btn" disabled={running}
                      title="先在“前”文件名中选中一段文字，再点这里作为去除后缀"
                      onClick={() => {
                        const selected = window.getSelection()?.toString()
                        if (selected) onUseSuffix(selected)
                      }}
                    >
                      选为后缀
                    </button>
                  </div>
                  {conflicts[row.from] && <span className="rename-error">{conflicts[row.from]}</span>}
                  <div className="preview-line">
                    <span className="preview-label">后</span>
                    <span className="preview-after" title={row.to}>
                      {diff.afterPrefix}
                      {diff.afterChanged && <mark className="diff-after">{diff.afterChanged}</mark>}
                      {diff.afterSuffix}
                      {row.duplicate && <span className="duplicate-tag">自动编号</span>}
                    </span>
                  </div>
                </div>
              </li>
              )
            }}
          </VirtualList>
        </div>
      )}
    </section>
  )
}
