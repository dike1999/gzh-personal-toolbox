import { ScanEye } from 'lucide-react'
import VirtualList from '../../../components/VirtualList'
import type { CiphertextFileItem } from '../useCiphertext'
import './CiphertextFileTable.css'

const STATUS_TEXT: Record<CiphertextFileItem['status'], string> = {
  pending: '待处理',
  running: '处理中',
  done: '已完成',
  error: '失败',
  skipped: '未命中，未输出',
  warning: '已输出，需复核',
  cancelled: '已取消',
}

interface FileTableProps {
  files: CiphertextFileItem[]
  running: boolean
  showInFolder: (path: string) => Promise<void>
  onPreview: (path: string) => void
  onRework: (path: string) => void
  onRemove: (path: string) => void
}

export default function CiphertextFileTable({ model }: { model: FileTableProps }) {
  if (!model.files.length) {
    return <div className="cipher-empty">尚未选择 PDF 文件</div>
  }
  return (
    <div className="cipher-table">
      {model.files.map((file) => {
        const modified = file.pages.filter((page) => page.modified).length
        return (
          <details key={file.path} className="cipher-file">
            <summary>
              <span className="cipher-file-name" title={file.path}>
                {file.name}
              </span>
              <button className="cipher-link" title="查看此文件预览" disabled={model.running}
                onClick={event => { event.preventDefault(); model.onPreview(file.path) }}>
                <ScanEye size={15} />
              </button>
              <button
                className="cipher-remove"
                title="移除这个文件"
                disabled={model.running}
                onClick={(event) => {
                  event.preventDefault()
                  model.onRemove(file.path)
                }}
              >
                ×
              </button>
              <span className={`cipher-status is-${file.status}`}>
                {file.status === 'warning' && !file.outputPath ? '未输出，需复核' : STATUS_TEXT[file.status]}
              </span>
              {['done', 'warning', 'skipped'].includes(file.status) && (
                <span className="cipher-summary">
                  共 {file.pages.length} 页 · 遮盖 {modified} 页
                </span>
              )}
              {file.outputPath && (
                <button
                  className="cipher-link"
                  onClick={(event) => {
                    event.preventDefault()
                    void model.showInFolder(file.outputPath)
                  }}
                >
                  打开输出位置
                </button>
              )}
              {['done', 'warning', 'skipped'].includes(file.status) && (
                <button
                  className="cipher-link"
                  disabled={model.running}
                  onClick={(event) => {
                    event.preventDefault()
                    model.onRework(file.path)
                  }}
                >
                  重新排队
                </button>
              )}
            </summary>
            {file.error && <p className="cipher-error">{file.error}</p>}
            {file.pages.length > 0 && (
              <VirtualList className="cipher-pages" items={file.pages} height={32}>
                {page => (
                  <li key={page.page} style={{ height: 32 }} className={page.modified ? 'is-modified' : ''}>
                    <span>第 {page.page} 页</span>
                    <span title={page.note}>{page.note}</span>
                    {page.resultNumbers > 0 && <span>数字单元格 {page.resultNumbers}</span>}
                  </li>
                )}
              </VirtualList>
            )}
          </details>
        )
      })}
    </div>
  )
}
