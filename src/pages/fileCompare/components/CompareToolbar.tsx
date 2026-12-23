import { ArrowLeftRight, Files, RefreshCw, Trash2 } from 'lucide-react'
import type { FileCompareModel } from '../useFileCompare'
import CompareFileCard from './CompareFileCard'
import './CompareToolbar.css'

export default function CompareToolbar({ model }: { model: FileCompareModel }) {
  const result = model.result
  const highlightsA = result ? result.highlightsA.flat().length : 0
  const highlightsB = result ? result.highlightsB.flat().length : 0
  const hasFiles = Boolean(model.fileA || model.fileB)
  const progress = model.progress
  const determinate = Boolean(progress && progress.total > 1)
  const ratio = progress ? (determinate ? Math.min(1, progress.done / progress.total) : 1) : 0
  const reportedCount = model.reportedDiffs.length
  const baseSubtitle = result && model.ocrCount > 0
    ? `精确文本 ${model.exactCount} 项 · 图片识别 ${model.ocrCount} 项，待复核 ${model.pendingOcrCount} 项`
    : '两份 PDF 逐字段核对，字符级定位差异'
  const subtitle = result && model.suppressedCount > 0
    ? `${baseSubtitle} · ${model.revealSuppressed ? '临时显示' : '已隐藏'} ${model.suppressedCount} 项`
    : baseSubtitle
  const chipText = reportedCount
    ? model.ocrCount > 0
      ? `发现 ${reportedCount} 项 · 待复核 ${model.pendingOcrCount}`
      : `发现 ${reportedCount} 项差异`
    : model.suppressedCount > 0
      ? `已忽略 ${model.suppressedCount} 项`
      : '内容一致'
  const chipTitleParts: string[] = []
  if (reportedCount && model.ocrCount > 0) {
    chipTitleParts.push(`精确文本 ${model.exactCount} 项；图片识别 ${model.ocrCount} 项，其中待复核 ${model.pendingOcrCount} 项`)
  }
  if (model.suppressedCount > 0) {
    chipTitleParts.push(
      model.revealSuppressed
        ? `临时显示 ${model.suppressedCount} 项已隐藏的表单固定空格/符号差异`
        : `已忽略 ${model.suppressedCount} 项表单固定空格/符号差异`,
    )
  }
  const chipTitle = chipTitleParts.length ? chipTitleParts.join('；') : undefined

  return (
    <header className="cmp-toolbar">
      <div className="cmp-toolbar-head">
        <div className="cmp-title">
          <h1>文件比对</h1>
          <span className="cmp-subtitle">{subtitle}</span>
        </div>
        <div className="cmp-toolbar-actions">
          {result && (
            <span
              className={`cmp-result-chip${reportedCount || model.suppressedCount ? ' is-diff' : ' is-ok'}`}
              title={chipTitle}
            >
              {chipText}
            </span>
          )}
          <button className="cmp-btn cmp-btn-primary" onClick={model.pickPair} disabled={model.running}>
            <Files size={15} />
            选择两份文件
          </button>
          {result && (
            <button className="cmp-btn" onClick={model.rerun} disabled={model.running}>
              <RefreshCw size={14} />
              重新比对
            </button>
          )}
          {hasFiles && (
            <button className="cmp-btn" onClick={model.reset} disabled={model.running}>
              <Trash2 size={14} />
              清空
            </button>
          )}
        </div>
      </div>

      <div className="cmp-files">
        <CompareFileCard
          side="A"
          title="文件 A"
          hint="基准 / 人员 1 填写"
          doc={model.fileA}
          disabled={model.running}
          highlightCount={highlightsA}
          onPick={() => void model.pickFile('A')}
        />
        <button
          className="cmp-swap"
          title="交换文件 A / B"
          aria-label="交换文件 A 和 B"
          onClick={() => void model.swap()}
          disabled={model.running || (!model.fileA && !model.fileB)}
        >
          <ArrowLeftRight size={16} />
        </button>
        <CompareFileCard
          side="B"
          title="文件 B"
          hint="待核对 / 人员 2 誊写"
          doc={model.fileB}
          disabled={model.running}
          highlightCount={highlightsB}
          onPick={() => void model.pickFile('B')}
        />
      </div>

      {model.running && progress && (
        <div className="cmp-progress" role="status" aria-live="polite">
          <div className="cmp-progress-head">
            <span>{progress.label}</span>
            {determinate && <span>{progress.done} / {progress.total}</span>}
          </div>
          <div className="cmp-progress-track">
            <span
              className={`cmp-progress-fill${determinate ? '' : ' is-shimmer'}`}
              style={{ transform: `scaleX(${ratio})` }}
            />
          </div>
        </div>
      )}

      {model.error && <div className="cmp-alert is-error" role="alert">{model.error}</div>}
      {result?.warnings.map((warning) => (
        <div key={warning} className="cmp-alert is-warn">{warning}</div>
      ))}
    </header>
  )
}
