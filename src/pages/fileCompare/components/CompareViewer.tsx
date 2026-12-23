import { ChevronLeft, ChevronRight, CircleCheck, Columns2, FileDiff, LoaderCircle, Minus, Plus, Rows2 } from 'lucide-react'
import type { FileCompareModel } from '../useFileCompare'
import CompareLegend from './CompareLegend'
import ComparePagePane from './ComparePagePane'
import './CompareViewer.css'

const FALLBACK_SIZE = { width: 595, height: 842 }

export default function CompareViewer({ model }: { model: FileCompareModel }) {
  const { result, page, layout } = model
  const pageCount = result?.pageCount ?? 0
  const currentDiffs = model.reportedDiffs.filter((diff) => diff.page === page)
  const selected = model.selectedDiff && model.selectedDiff.page === page ? model.selectedDiff : null
  const withPriority = (diffs: typeof currentDiffs, side: 'A' | 'B') =>
    diffs.flatMap((diff) => (side === 'A' ? diff.marksA : diff.marksB).map((mark) => ({ ...mark, isFilled: diff.isFilled })))
  const baseMarksA = withPriority(currentDiffs.filter((diff) => diff.id !== selected?.id), 'A')
  const baseMarksB = withPriority(currentDiffs.filter((diff) => diff.id !== selected?.id), 'B')
  const activeMarksA = withPriority(selected ? [selected] : [], 'A')
  const activeMarksB = withPriority(selected ? [selected] : [], 'B')
  const sizeA = result?.pageSizesA[page - 1] ?? result?.pageSizesB[page - 1] ?? FALLBACK_SIZE
  const sizeB = result?.pageSizesB[page - 1] ?? result?.pageSizesA[page - 1] ?? FALLBACK_SIZE
  const hasFiles = Boolean(model.fileA || model.fileB)

  if (!result && !model.running) {
    return (
      <div className="cmp-viewer">
        <div className="cmp-viewer-state">
          <span className="cmp-empty-icon"><FileDiff size={26} /></span>
          <strong>{hasFiles ? '选择另一份文件后开始比对' : '选择两份 PDF 开始比对'}</strong>
          <p>
            两份文件按页逐字段对齐，文字逐字核对；图片中无法复制的文字会在本机 OCR 识别，不上传文件。
          </p>
          <button className="cmp-empty-action" onClick={() => void model.pickPair()} disabled={model.running}>
            选择两份文件
          </button>
          {model.error && <span className="cmp-viewer-error" role="alert">{model.error}</span>}
        </div>
      </div>
    )
  }

  if (model.running && !result) {
    return (
      <div className="cmp-viewer">
        <div className="cmp-viewer-state">
          <LoaderCircle className="cmp-spin" size={26} />
          <strong>{model.progress?.label ?? '正在读取并比对文件'}</strong>
          <p>正在提取文本与表格位置；图片字段会逐块本地 OCR 识别。</p>
        </div>
      </div>
    )
  }

  if (!result) return <div className="cmp-viewer" />

  return (
    <div className="cmp-viewer">
      <div className="cmp-viewer-bar">
        <div className="cmp-pager">
          <button
            title="上一页"
            aria-label="上一页"
            disabled={page <= 1}
            onClick={() => model.setPage(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>第 {page} / {Math.max(pageCount, 1)} 页</span>
          <button
            title="下一页"
            aria-label="下一页"
            disabled={page >= pageCount}
            onClick={() => model.setPage(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="cmp-page-chips" role="tablist" aria-label="页码">
          {Array.from({ length: pageCount }, (_, index) => {
            const pageNo = index + 1
            const count = model.pageDiffCounts[index] ?? 0
            return (
              <button
                key={pageNo}
                role="tab"
                aria-selected={pageNo === page}
                className={`cmp-page-chip${pageNo === page ? ' is-active' : ''}`}
                onClick={() => model.setPage(pageNo)}
                title={count ? `第 ${pageNo} 页 · ${count} 项差异` : `第 ${pageNo} 页 · 无差异`}
              >
                {pageNo}
                {count > 0 && <em>{count}</em>}
              </button>
            )
          })}
        </div>

        <div className="segmented cmp-layout-switch" role="group" aria-label="对照布局">
          <button
            className={layout === 'split' ? 'is-active' : ''}
            aria-pressed={layout === 'split'}
            onClick={() => model.setLayout('split')}
          >
            <Columns2 size={13} />
            左右分栏
          </button>
          <button
            className={layout === 'stacked' ? 'is-active' : ''}
            aria-pressed={layout === 'stacked'}
            onClick={() => model.setLayout('stacked')}
          >
            <Rows2 size={13} />
            上下对照
          </button>
        </div>

        <div className="cmp-zoom" role="group" aria-label="页面缩放">
          <button
            title="缩小"
            aria-label="缩小页面"
            disabled={model.zoom <= 60}
            onClick={() => model.setZoom(model.zoom - 15)}
          >
            <Minus size={13} />
          </button>
          <button
            className="cmp-zoom-value"
            title="恢复适应宽度"
            onClick={() => model.setZoom(100)}
          >
            {model.zoom}%
          </button>
          <button
            title="放大"
            aria-label="放大页面"
            disabled={model.zoom >= 240}
            onClick={() => model.setZoom(model.zoom + 15)}
          >
            <Plus size={13} />
          </button>
        </div>

        <CompareLegend />
      </div>

      {model.reportedDiffs.length === 0 && (
        <div className="cmp-consistent">
          <CircleCheck size={16} />
          {model.suppressedCount > 0
            ? `未发现需报告的差异，已忽略 ${model.suppressedCount} 项表单固定空格/符号差异`
            : '两份文件内容完全一致，未发现差异'}
        </div>
      )}

      <div className={`cmp-panes is-${layout}`}>
        <ComparePagePane
          side="A"
          label="文件 A"
          fileName={model.fileA?.name ?? ''}
          bytes={model.fileA?.bytes ?? null}
          pageNumber={page}
          pageCount={result.pageCountA}
          pageSize={sizeA}
          highlights={result.highlightsA[page - 1] ?? []}
          marks={baseMarksA}
          activeMarks={activeMarksA}
          selectedRect={selected?.rectA}
          selectedFilled={selected?.isFilled}
          selectedId={model.selectedId}
          focusToken={model.focusToken}
          zoom={model.zoom}
        />
        <ComparePagePane
          side="B"
          label="文件 B"
          fileName={model.fileB?.name ?? ''}
          bytes={model.fileB?.bytes ?? null}
          pageNumber={page}
          pageCount={result.pageCountB}
          pageSize={sizeB}
          highlights={result.highlightsB[page - 1] ?? []}
          marks={baseMarksB}
          activeMarks={activeMarksB}
          selectedRect={selected?.rectB}
          selectedFilled={selected?.isFilled}
          selectedId={model.selectedId}
          focusToken={model.focusToken}
          zoom={model.zoom}
        />
      </div>
    </div>
  )
}
