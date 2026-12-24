import { useState } from 'react'
import type { DocRenameResult } from '../../../shared/types'
import EmptyState from '../../../components/EmptyState'
import VirtualList from '../../../components/VirtualList'
import './DocRenameTable.css'

interface TableProps {
  rows: DocRenameResult[]
  running: boolean
  current: string
  pending: number
  onPickFiles: () => void
}

export default function DocRenameTable({ rows, running, current, pending, onPickFiles }: TableProps) {
  const [onlyFailed, setOnlyFailed] = useState(false)
  const failures = rows.filter(row => !row.success)
  const filtered = onlyFailed && failures.length ? failures : rows
  return (
    <section className="doc-table-wrap">
      <div className="doc-table-head">
        <span>处理结果</span>
        {failures.length > 0 && <button className="status-link" onClick={() => setOnlyFailed(!onlyFailed)}>
          {onlyFailed ? '显示全部' : `只看失败（${failures.length}）`}
        </button>}
        <span className="doc-table-current">{running ? current : `${rows.length} 条记录 · ${pending} 份待处理`}</span>
      </div>
      <div className="doc-table-scroll">
        {rows.length === 0 ? (
          <div className="doc-table-empty">
            <EmptyState
              title={pending ? `已选择 ${pending} 份文档` : '还没有处理结果'}
              description="选择单个或多个 PDF / Word 文件，也可以选择整个文件夹。"
              actionLabel={pending ? '追加文件' : '选择文件'}
              onAction={onPickFiles}
            />
          </div>
        ) : <>
          <div className="doc-grid doc-grid-head" role="row">
            {['原文件名', '文档类型', '识别编号', '产品 / 项目', '日期', '二维码', '新文件名', '状态'].map((label) => <span key={label} role="columnheader">{label}</span>)}
          </div>
          <VirtualList className="doc-table-list" items={filtered} height={58}>
            {(row, index) => <li key={`${row.originalFilename}-${index}`} className="doc-grid doc-grid-row" role="row" title={row.failureReason || undefined} style={{ height: 58, animationDelay: `${Math.min(index, 10) * 10}ms` }}>
              <span className="doc-cell-name" role="cell">{row.originalFilename}</span>
              <span role="cell">{row.docType}</span>
              <span role="cell">{row.idValue || '—'}</span>
              <span role="cell">{row.nameValue || '—'}</span>
              <span role="cell">{row.dateValue || '—'}</span>
              <span role="cell">{row.qrCheckResult || '未检查'}</span>
              <span className="doc-cell-name" role="cell">
                {row.success && row.newFilename ? <span className="doc-diff"><span className="doc-diff-old">{row.originalFilename}</span><span className="doc-diff-arrow">→</span><span className="doc-diff-new" title={row.newFilename}>{row.newFilename}</span></span> : row.newFilename || '—'}
              </span>
              <span role="cell"><span className={`doc-status ${row.success ? 'is-ok' : 'is-bad'}`}>{row.success ? '成功' : '失败'}</span></span>
            </li>}
          </VirtualList>
        </>}
      </div>
    </section>
  )
}
