import type { DocRenameResult } from '../../../shared/types'
import EmptyState from '../../../components/EmptyState'
import './DocRenameTable.css'

interface TableProps {
  rows: DocRenameResult[]
  running: boolean
  current: string
  onPickFolder: () => void
}

export default function DocRenameTable({ rows, running, current, onPickFolder }: TableProps) {
  return (
    <section className="doc-table-wrap">
      <div className="doc-table-head">
        <span>处理结果</span>
        <span className="doc-table-current">{running ? current : `${rows.length} 条记录`}</span>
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
                    title="还没有处理结果"
                    description="选择一个包含 PDF / Word 的文件夹，工具会自动识别类型并重命名。"
                    actionLabel="选择文件夹"
                    onAction={onPickFolder}
                  />
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={`${row.originalFilename}-${index}`}
                  title={row.failureReason || undefined}
                  style={{ animationDelay: `${index * 10}ms` }}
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
