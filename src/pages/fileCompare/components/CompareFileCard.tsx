import { FilePlus2 } from 'lucide-react'
import type { SourceDoc } from '../useFileCompare'
import './CompareFileCard.css'

interface CompareFileCardProps {
  side: 'A' | 'B'
  doc: SourceDoc | null
  disabled: boolean
  onPick: () => void
}

export default function CompareFileCard({
  side,
  doc,
  disabled,
  onPick,
}: CompareFileCardProps) {
  return (
    <div
      className={`cmp-file-card is-${side.toLowerCase()}${doc ? ' has-file' : ''}`}
      title={doc ? doc.name : `文件 ${side}`}
    >
      <span className="cmp-file-tag">{side}</span>
      <button
        className="cmp-file-pick"
        onClick={onPick}
        disabled={disabled}
        title={doc ? `更换文件 ${side}` : `选择文件 ${side}`}
      >
        <FilePlus2 size={12} />
        {doc ? '更换' : '选择'}
      </button>
    </div>
  )
}
