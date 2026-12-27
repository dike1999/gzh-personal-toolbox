import { ArrowLeftRight, CircleDot, ClipboardList, Files, RefreshCw, Square, Trash2 } from 'lucide-react'
import { useOcrStatus } from '../../../hooks/useOcrStatus'
import type { FileCompareModel } from '../useFileCompare'
import CompareFileCard from './CompareFileCard'
import './CompareToolbar.css'

export default function CompareToolbar({ model }: { model: FileCompareModel }) {
  const ocr = useOcrStatus()
  const result = model.result
  const hasFiles = Boolean(model.fileA || model.fileB)
  const progress = model.progress
  const determinate = Boolean(progress && progress.total > 1)
  const ratio = progress ? (determinate ? Math.min(1, progress.done / progress.total) : 1) : 0
  const ocrReadyTime = ocr.readyAt
    ? new Date(ocr.readyAt).toLocaleTimeString('zh-CN', { hour12: false })
    : ''
  const ocrLabel = ocr.phase === 'ready'
    ? 'OCR 已就绪'
    : ocr.phase === 'booting'
      ? 'OCR 启动中…'
      : ocr.phase === 'error'
        ? 'OCR 启动失败 · 重试'
        : 'OCR 待启动 · 预热'
  const ocrTitle = ocr.phase === 'ready'
    ? `本地 PP-OCRv5 已就绪${ocrReadyTime ? `（${ocrReadyTime} 完成自检）` : ''}`
    : ocr.phase === 'booting'
      ? '正在加载本地识别模型并完成一次自检，完成后会显示“OCR 已就绪”'
      : ocr.phase === 'error'
        ? 'OCR 服务启动或自检失败，点击重试'
        : '点击预热本地 OCR（首次使用需加载模型）'
  const reportedCount = model.reportedDiffs.length
  const chipText = reportedCount
    ? model.ocrCount > 0
      ? `发现 ${reportedCount} 项 · 待复核 ${model.pendingOcrCount}`
      : `发现 ${reportedCount} 项差异`
    : model.suppressedCount > 0
      ? `已忽略 ${model.suppressedCount} 项`
      : '内容一致'
  const chipTitleParts: string[] = []
  if (reportedCount && model.ocrCount > 0) {
    chipTitleParts.push(`精确文本 ${model.exactCount} 项；图片识别 ${model.ocrCount} 项，其中待复核 ${model.pendingOcrCount} 项${model.lowConfidenceCount ? `；低置信度 ${model.lowConfidenceCount} 项` : ''}`)
  }
  if (model.uncertainMatchCount) chipTitleParts.push(`字段匹配待确认 ${model.uncertainMatchCount} 项`)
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
      <div className="cmp-toolbar-row">
        <div className="cmp-toolbar-left">
          <h1 className="cmp-title">文件比对</h1>
          <div className="cmp-files">
            <CompareFileCard
              side="A"
              doc={model.fileA}
              disabled={model.running}
              onPick={() => void model.pickFile('A')}
            />
            <button
              className="cmp-swap"
              title="交换文件 A / B"
              aria-label="交换文件 A 和 B"
              onClick={() => void model.swap()}
              disabled={model.running || (!model.fileA && !model.fileB)}
            >
              <ArrowLeftRight size={13} />
            </button>
            <CompareFileCard
              side="B"
              doc={model.fileB}
              disabled={model.running}
              onPick={() => void model.pickFile('B')}
            />
          </div>
        </div>
        <div className="cmp-toolbar-actions">
          <button
            type="button"
            className={`cmp-ocr-status is-${ocr.phase}`}
            onClick={() => {
              if (ocr.phase !== 'ready') ocr.retry()
            }}
            title={ocrTitle}
            aria-live="polite"
          >
            <span className="cmp-ocr-dot" aria-hidden="true" />
            {ocrLabel}
          </button>
          {result && (
            <span
              className={`cmp-result-chip${reportedCount || model.suppressedCount ? ' is-diff' : ' is-ok'}`}
              title={chipTitle}
            >
              {chipText}
            </span>
          )}
          <button
            type="button"
            className={`cmp-btn cmp-record-btn${model.records.recording ? ' is-active' : ''}`}
            aria-pressed={model.records.recording}
            onClick={model.toggleRecording}
            title={
              model.records.recording
                ? '正在记录每次比对；点击停止记录'
                : '开启后，每次比对完成自动收进「比对记录」'
            }
          >
            <CircleDot size={13} />
            {model.records.recording ? '记录中' : '开始记录'}
          </button>
          {(model.records.recording || model.records.combos.length > 0) && (
            <button
              type="button"
              className="cmp-btn"
              onClick={() => model.records.setPanelOpen(true)}
              title="查看比对记录、标记最佳导出版并导出 Excel"
            >
              <ClipboardList size={13} />
              比对记录 {model.records.combos.length}
            </button>
          )}
          {model.running && (
            <button className="cmp-btn" onClick={model.cancel} title="取消比对（Esc）">
              <Square size={12} />
              取消比对
            </button>
          )}
          <button
            className="cmp-btn cmp-btn-primary"
            onClick={model.pickPair}
            disabled={model.running}
            title="选择两份文件（Ctrl+O）"
          >
            <Files size={14} />
            选择两份文件
          </button>
          {result && (
            <button className="cmp-btn" onClick={model.rerun} disabled={model.running} title="重新比对（Ctrl+Enter）">
              <RefreshCw size={13} />
              重新比对
            </button>
          )}
          {hasFiles && (
            <button className="cmp-btn" onClick={model.reset} disabled={model.running}>
              <Trash2 size={13} />
              清空
            </button>
          )}
        </div>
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
