import { useState } from 'react'
import type { DocRenameResult } from '../../../shared/types'
import EmptyState from '../../../components/EmptyState'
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
        <table className="doc-table">
          <thead>
            <tr>
              <th>原文件名</th>
              <th>文档类型</th>
              <th>识别编号</th>
              <th>产品 / 项目</th>
              <th>日期</th>
              <th>二维码</th>
              <th>新文件名</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="doc-table-empty">
                <td colSpan={8}>
                  <EmptyState
                    title={pending ? `已选择 ${pending} 份文档` : '还没有处理结果'}
                    description="选择单个或多个 PDF / Word 文件，也可以选择整个文件夹。"
                    actionLabel={pending ? '追加文件' : '选择文件'}
                    onAction={onPickFiles}
                  />
                </td>
              </tr>
            ) : (
              filtered.map((row, index) => (
                <tr
                  key={`${row.originalFilename}-${index}`}
                  title={row.failureReason || undefined}
                  style={{ animationDelay: `${Math.min(index, 10) * 10}ms` }}
                >
                  <td className="doc-cell-name">{row.originalFilename}</td>
                  <td>{row.docType}</td>
                  <td>{row.idValue || '—'}</td>
                  <td>{row.nameValue || '—'}</td>
                  <td>{row.dateValue || '—'}</td>
                  <td>{row.qrCheckResult || '未检查'}</td>
                  <td className="doc-cell-name">
                    {row.success && row.newFilename ? (
                      <span className="doc-diff">
                        <span className="doc-diff-old">{row.originalFilename}</span>
                        <span className="doc-diff-arrow">→</span>
                        <span className="doc-diff-new" title={row.newFilename}>
                          {row.newFilename}
                        </span>
                      </span>
                    ) : (
                      row.newFilename || '—'
                    )}
                  </td>
                  <td>
                    <span className={`doc-status ${row.success ? 'is-ok' : 'is-bad'}`}>
                      {row.success ? '成功' : '失败'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
