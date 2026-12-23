import { ChevronLeft, ChevronRight, CircleCheck, Columns2, FileDiff, LoaderCircle, Minus, Plus, Rows2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { UIEvent } from 'react'
import type { DiffItem, OverlayKind } from '../types'
import type { FileCompareModel } from '../useFileCompare'
import CompareLegend from './CompareLegend'
import ComparePagePane from './ComparePagePane'
import type { CompareBand, CompareMark } from './ComparePagePane'
import './CompareViewer.css'

const FALLBACK_SIZE = { width: 595, height: 842 }

function diffKind(diff: DiffItem, side: 'A' | 'B'): OverlayKind {
  const first = (side === 'A' ? diff.marksA : diff.marksB)[0]
  if (first) return first.kind
  if (diff.type === '空格符号不符') return 'space'
  if (diff.type === '勾选不符') return 'checkbox'
  if (diff.type === '多填') return side === 'B' ? 'added' : 'removed'
  if (diff.type === '漏填') return side === 'A' ? 'removed' : 'added'
  return 'replace'
}

export default function CompareViewer({ model }: { model: FileCompareModel }) {
  const { result, page, layout } = model
  const totalPages = result?.pageCount ?? 0
  const selected = model.selectedDiff
  const scrollARef = useRef<HTMLDivElement>(null)
  const scrollBRef = useRef<HTMLDivElement>(null)
  const syncingRef = useRef<{ side: 'A' | 'B'; top: number; left: number } | null>(null)
  const suppressSyncRef = useRef(false)
  const setPage = model.setPage

  const overlays = useMemo(() => {
    const createPages = <T,>(): T[][] => Array.from({ length: totalPages }, () => [])
    const bandsA = createPages<CompareBand>()
    const bandsB = createPages<CompareBand>()
    const marksA = createPages<CompareMark>()
    const marksB = createPages<CompareMark>()
    for (const diff of model.reportedDiffs) {
      const index = diff.page - 1
      if (index < 0 || index >= totalPages) continue
      const active = diff.id === model.selectedId
      const addSide = (side: 'A' | 'B') => {
        const rect = side === 'A' ? diff.rectA : diff.rectB
        const bands = side === 'A' ? bandsA : bandsB
        const marks = side === 'A' ? marksA : marksB
        if (rect) {
          bands[index].push({
            box: rect,
            kind: diffKind(diff, side),
            isFilled: diff.isFilled,
            active,
          })
        }
        for (const mark of side === 'A' ? diff.marksA : diff.marksB) {
          marks[index].push({
            box: mark.box,
            kind: mark.kind,
            isFilled: diff.isFilled,
            active,
          })
        }
      }
      addSide('A')
      addSide('B')
    }
    return { bandsA, bandsB, marksA, marksB }
  }, [model.reportedDiffs, model.selectedId, totalPages])

  const updateActivePage = useCallback(
    (scroller: HTMLDivElement) => {
      const sheets = scroller.querySelectorAll<HTMLElement>('.cmp-sheet[data-page]')
      if (!sheets.length) return
      const scrollerRect = scroller.getBoundingClientRect()
      const center = scrollerRect.top + scrollerRect.height / 2
      let best = 1
      let bestDistance = Number.POSITIVE_INFINITY
      sheets.forEach((sheet) => {
        const rect = sheet.getBoundingClientRect()
        const distance = Math.abs(rect.top + rect.height / 2 - center)
        if (distance < bestDistance) {
          bestDistance = distance
          best = Number(sheet.dataset.page) || 1
        }
      })
      setPage(best)
    },
    [setPage],
  )

  const handleScroll = useCallback(
    (side: 'A' | 'B') => (event: UIEvent<HTMLDivElement>) => {
      const source = event.currentTarget
      updateActivePage(source)
      if (suppressSyncRef.current) return
      const pending = syncingRef.current
      if (pending) {
        const matches =
          Math.abs(source.scrollTop - pending.top) <= 2 &&
          Math.abs(source.scrollLeft - pending.left) <= 2
        syncingRef.current = null
        if (pending.side === side && matches) return
      }
      const otherSide = side === 'A' ? 'B' : 'A'
      const other = otherSide === 'A' ? scrollARef.current : scrollBRef.current
      if (!other) return
      syncingRef.current = { side: otherSide, top: source.scrollTop, left: source.scrollLeft }
      other.scrollTop = source.scrollTop
      other.scrollLeft = source.scrollLeft
    },
    [updateActivePage],
  )

  const scrollToPage = useCallback(
    (pageNo: number) => {
      const clamped = Math.min(Math.max(pageNo, 1), Math.max(totalPages, 1))
      setPage(clamped)
      suppressSyncRef.current = true
      for (const scroller of [scrollARef.current, scrollBRef.current]) {
        if (!scroller) continue
        const sheet = scroller.querySelector<HTMLElement>(`.cmp-sheet[data-page="${clamped}"]`)
        if (!sheet) continue
        const scrollerRect = scroller.getBoundingClientRect()
        const sheetRect = sheet.getBoundingClientRect()
        scroller.scrollTo({
          top: Math.max(0, scroller.scrollTop + (sheetRect.top - scrollerRect.top) - 8),
          behavior: 'smooth',
        })
      }
      window.setTimeout(() => {
        suppressSyncRef.current = false
      }, 420)
    },
    [setPage, totalPages],
  )

  useEffect(() => {
    if (!selected || !result) return
    const frame = window.requestAnimationFrame(() => {
      suppressSyncRef.current = true
      for (const side of ['A', 'B'] as const) {
        const scroller = side === 'A' ? scrollARef.current : scrollBRef.current
        if (!scroller) continue
        const sheet = scroller.querySelector<HTMLElement>(
          `.cmp-sheet[data-page="${selected.page}"]`,
        )
        if (!sheet) continue
        const rect = side === 'A' ? selected.rectA : selected.rectB
        if (!rect) continue
        const size =
          (side === 'A' ? result.pageSizesA : result.pageSizesB)[selected.page - 1] ??
          FALLBACK_SIZE
        const scrollerRect = scroller.getBoundingClientRect()
        const sheetRect = sheet.getBoundingClientRect()
        const top =
          scroller.scrollTop +
          (sheetRect.top - scrollerRect.top) +
          (rect.y0 / Math.max(1, size.height)) * sheetRect.height
        const left =
          scroller.scrollLeft +
          (sheetRect.left - scrollerRect.left) +
          (rect.x0 / Math.max(1, size.width)) * sheetRect.width
        scroller.scrollTo({
          top: Math.max(0, top - scroller.clientHeight * 0.32),
          left: Math.max(0, left - scroller.clientWidth * 0.32),
          behavior: 'smooth',
        })
      }
      window.setTimeout(() => {
        suppressSyncRef.current = false
      }, 420)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [model.focusToken, model.selectedId, result, selected])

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
            onClick={() => scrollToPage(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>第 {page} / {Math.max(totalPages, 1)} 页</span>
          <button
            title="下一页"
            aria-label="下一页"
            disabled={page >= totalPages}
            onClick={() => scrollToPage(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="cmp-page-chips" role="tablist" aria-label="页码">
          {Array.from({ length: totalPages }, (_, index) => {
            const pageNo = index + 1
            const count = model.pageDiffCounts[index] ?? 0
            return (
              <button
                key={pageNo}
                role="tab"
                aria-selected={pageNo === page}
                className={`cmp-page-chip${pageNo === page ? ' is-active' : ''}`}
                onClick={() => scrollToPage(pageNo)}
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
          pageCount={result.pageCountA}
          totalPages={totalPages}
          pageSizes={result.pageSizesA}
          highlights={result.highlightsA}
          bands={overlays.bandsA}
          marks={overlays.marksA}
          selectedFilled={selected?.isFilled}
          zoom={model.zoom}
          scrollRef={scrollARef}
          onScroll={handleScroll('A')}
        />
        <ComparePagePane
          side="B"
          label="文件 B"
          fileName={model.fileB?.name ?? ''}
          bytes={model.fileB?.bytes ?? null}
          pageCount={result.pageCountB}
          totalPages={totalPages}
          pageSizes={result.pageSizesB}
          highlights={result.highlightsB}
          bands={overlays.bandsB}
          marks={overlays.marksB}
          selectedFilled={selected?.isFilled}
          zoom={model.zoom}
          scrollRef={scrollBRef}
          onScroll={handleScroll('B')}
        />
      </div>
    </div>
  )
}
