import { FilePlus2 } from 'lucide-react'
import { formatSize } from '../../../lib/format'
import type { SourceDoc } from '../useFileCompare'
import './CompareFileCard.css'

interface CompareFileCardProps {
  side: 'A' | 'B'
  title: string
  hint: string
  doc: SourceDoc | null
  disabled: boolean
  highlightCount: number
  onPick: () => void
}

export default function CompareFileCard({
  side,
  title,
  hint,
  doc,
  disabled,
  highlightCount,
  onPick,
}: CompareFileCardProps) {
  return (
    <div className={`cmp-file-card is-${side.toLowerCase()}${doc ? ' has-file' : ''}`}>
      <div className="cmp-file-side">
        <span className="cmp-file-tag">{side}</span>
        <span className="cmp-file-title">{title}</span>
        <span className="cmp-file-hint">{hint}</span>
      </div>
      <div className="cmp-file-info">
        {doc ? (
          <>
            <span className="cmp-file-name" title={doc.name}>{doc.name}</span>
            <span className="cmp-file-meta">
              {formatSize(doc.bytes.byteLength)}
              {highlightCount > 0 ? ` · 标黄 ${highlightCount} 处` : ''}
            </span>
          </>
        ) : (
          <span className="cmp-file-placeholder">尚未选择 PDF</span>
        )}
      </div>
      <button className="cmp-btn cmp-btn-small" onClick={onPick} disabled={disabled}>
        <FilePlus2 size={14} />
        {doc ? '更换' : `选择文件 ${side}`}
      </button>
    </div>
  )
}
