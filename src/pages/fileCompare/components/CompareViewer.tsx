import { ChevronLeft, ChevronRight, CircleCheck, Columns2, FileDiff, Highlighter, Link2, LoaderCircle, Minus, Plus, Rows2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import type { Box, OverlayMark } from '../types'
import { makeCalibrationRegion, matchFieldRegions } from '../lib/calibration'
import type { FileCompareModel } from '../useFileCompare'
import CompareLegend from './CompareLegend'
import ComparePagePane from './ComparePagePane'
import './CompareViewer.css'

interface PaneAnchor {
  page: number
  u: number
  v: number
  clientX: number
  clientY: number
}

interface PendingZoomAnchor {
  side: 'A' | 'B'
  source: PaneAnchor | null
  other: PaneAnchor | null
}

interface RegionSelection {
  side: 'A' | 'B'
  pairPage: number
  documentPage: number
  box: Box
}

const MIN_ZOOM = 60
const MAX_ZOOM = 240

function wheelZoomFactor(event: WheelEvent): number {
  const unit = event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : 400
  const delta = Math.max(-120, Math.min(120, event.deltaY * unit))
  return Math.exp(-delta / 500)
}

function findSheetAnchor(
  scroller: HTMLDivElement,
  clientX: number,
  clientY: number,
  requireInside: boolean,
): PaneAnchor | null {
  const sheets = Array.from(scroller.querySelectorAll<HTMLElement>('.cmp-sheet[data-pair-page]'))
  let target: HTMLElement | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const sheet of sheets) {
    const rect = sheet.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    const inside =
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    if (inside) {
      target = sheet
      break
    }
    if (requireInside) continue
    const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0
    const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0
    const distance = dx * dx + dy * dy
    if (distance < bestDistance) {
      bestDistance = distance
      target = sheet
    }
  }
  if (!target) return null
  const rect = target.getBoundingClientRect()
  return {
    page: Number(target.dataset.pairPage) || 1,
    u: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
    v: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    clientX,
    clientY,
  }
}

function centerAnchor(scroller: HTMLDivElement): PaneAnchor | null {
  const rect = scroller.getBoundingClientRect()
  return findSheetAnchor(scroller, rect.left + rect.width / 2, rect.top + rect.height / 2, false)
}

function pointerAnchor(scroller: HTMLDivElement, clientX: number, clientY: number): PaneAnchor | null {
  return findSheetAnchor(scroller, clientX, clientY, true) ?? centerAnchor(scroller)
}

function restoreAnchor(scroller: HTMLDivElement, anchor: PaneAnchor | null): void {
  if (!anchor) return
  const sheet = scroller.querySelector<HTMLElement>(`.cmp-sheet[data-pair-page="${anchor.page}"]`)
  if (!sheet) return
  const rect = sheet.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const dx = rect.left + anchor.u * rect.width - anchor.clientX
  const dy = rect.top + anchor.v * rect.height - anchor.clientY
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
  scroller.scrollBy(dx, dy)
}

interface ScrollPosition {
  top: number
  left: number
}

function mapScrollPosition(source: HTMLDivElement, target: HTMLDivElement): ScrollPosition {
  const sourceRect = source.getBoundingClientRect()
  const markerOffset = Math.min(24, source.clientHeight * 0.2)
  const markerY = sourceRect.top + markerOffset
  const sourceSheets = Array.from(source.querySelectorAll<HTMLElement>('.cmp-sheet[data-pair-page]'))
  let sourceSheet: HTMLElement | undefined
  let sourceDistance = Number.POSITIVE_INFINITY
  for (const sheet of sourceSheets) {
    const rect = sheet.getBoundingClientRect()
    if (markerY >= rect.top && markerY <= rect.bottom) {
      sourceSheet = sheet
      break
    }
    const distance = markerY < rect.top ? rect.top - markerY : markerY - rect.bottom
    if (distance < sourceDistance) {
      sourceDistance = distance
      sourceSheet = sheet
    }
  }

  let top = target.scrollTop
  if (sourceSheet) {
    const sourcePage = Number(sourceSheet.dataset.pairPage) || 1
    const sourceSheetRect = sourceSheet.getBoundingClientRect()
    const sourcePageTop = source.scrollTop + sourceSheetRect.top - sourceRect.top
    const fraction = (source.scrollTop + markerOffset - sourcePageTop) / Math.max(1, sourceSheetRect.height)
    const targetSheet = target.querySelector<HTMLElement>(`.cmp-sheet[data-pair-page="${sourcePage}"]`)
    if (targetSheet) {
      const targetRect = target.getBoundingClientRect()
      const targetSheetRect = targetSheet.getBoundingClientRect()
      const targetPageTop = target.scrollTop + targetSheetRect.top - targetRect.top
      top = targetPageTop + fraction * targetSheetRect.height - markerOffset
    } else if (source.scrollHeight > source.clientHeight) {
      top = (source.scrollTop / (source.scrollHeight - source.clientHeight)) * Math.max(0, target.scrollHeight - target.clientHeight)
    }
  }

  const left = source.scrollWidth > source.clientWidth
    ? (source.scrollLeft / (source.scrollWidth - source.clientWidth)) * Math.max(0, target.scrollWidth - target.clientWidth)
    : 0
  return {
    top: Math.max(0, Math.min(top, Math.max(0, target.scrollHeight - target.clientHeight))),
    left: Math.max(0, Math.min(left, Math.max(0, target.scrollWidth - target.clientWidth))),
  }
}

export default function CompareViewer({ model }: { model: FileCompareModel }) {
  const { result, layout, setZoom } = model
  const pageCount = result?.pageCount ?? 0
  const [syncScroll, setSyncScroll] = useState(true)
  const [activePage, setActivePage] = useState(1)
  const [showFilled, setShowFilled] = useState(false)
  const [selection, setSelection] = useState<RegionSelection | null>(null)
  const scrollARef = useRef<HTMLDivElement>(null)
  const scrollBRef = useRef<HTMLDivElement>(null)
  const pendingSyncRef = useRef<{ target: 'A' | 'B'; top: number; left: number } | null>(null)
  const zoomRef = useRef(model.zoom)
  const zoomAnchorRef = useRef<PendingZoomAnchor | null>(null)
  const selected = model.selectedDiff
  const hasFiles = Boolean(model.fileA || model.fileB)

  useEffect(() => {
    setActivePage(1)
    setSelection(null)
  }, [model.compareToken])

  useEffect(() => {
    zoomRef.current = model.zoom
  }, [model.zoom])

  useEffect(() => {
    const entries: Array<['A' | 'B', HTMLDivElement | null]> = [
      ['A', scrollARef.current],
      ['B', scrollBRef.current],
    ]
    const cleanups: Array<() => void> = []
    for (const [side, scroller] of entries) {
      if (!scroller) continue
      const onWheel = (event: WheelEvent) => {
        if (!event.ctrlKey && !event.metaKey) return
        event.preventDefault()
        if (!event.deltaY) return
        const current = zoomRef.current
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current * wheelZoomFactor(event)))
        if (Math.abs(next - current) < 0.01) return
        const otherScroller = side === 'A' ? scrollBRef.current : scrollARef.current
        zoomAnchorRef.current = {
          side,
          source: pointerAnchor(scroller, event.clientX, event.clientY),
          other: syncScroll && otherScroller ? null : otherScroller ? centerAnchor(otherScroller) : null,
        }
        zoomRef.current = next
        setZoom(next)
      }
      scroller.addEventListener('wheel', onWheel, { passive: false })
      cleanups.push(() => scroller.removeEventListener('wheel', onWheel))
    }
    return () => cleanups.forEach((cleanup) => cleanup())
  }, [result, setZoom, syncScroll])

  useLayoutEffect(() => {
    const pending = zoomAnchorRef.current
    if (!pending) return
    zoomAnchorRef.current = null
    const sourceScroller = pending.side === 'A' ? scrollARef.current : scrollBRef.current
    const otherScroller = pending.side === 'A' ? scrollBRef.current : scrollARef.current
    if (!sourceScroller) return
    restoreAnchor(sourceScroller, pending.source)
    if (syncScroll && otherScroller) {
      const mapped = mapScrollPosition(sourceScroller, otherScroller)
      pendingSyncRef.current = {
        target: pending.side === 'A' ? 'B' : 'A',
        top: mapped.top,
        left: mapped.left,
      }
      otherScroller.scrollTop = mapped.top
      otherScroller.scrollLeft = mapped.left
    } else if (otherScroller) {
      restoreAnchor(otherScroller, pending.other)
    }
  }, [model.zoom, syncScroll])

  const buildMarks = useCallback(
    (side: 'A' | 'B') => {
      const pages: OverlayMark[][] = Array.from({ length: pageCount }, () => [])
      for (const diff of model.reportedDiffs) {
        if (diff.id === model.selectedId) continue
        const page = pages[diff.page - 1]
        if (!page) continue
        const list = side === 'A' ? diff.marksA : diff.marksB
        for (const mark of list) page.push({ ...mark, isFilled: diff.isFilled })
      }
      return pages
    },
    [model.reportedDiffs, model.selectedId, pageCount],
  )

  const marksA = useMemo(() => buildMarks('A'), [buildMarks])
  const marksB = useMemo(() => buildMarks('B'), [buildMarks])
  const activeMarksA = useMemo(
    () => (selected ? selected.marksA.map((mark) => ({ ...mark, isFilled: selected.isFilled })) : []),
    [selected],
  )
  const activeMarksB = useMemo(
    () => (selected ? selected.marksB.map((mark) => ({ ...mark, isFilled: selected.isFilled })) : []),
    [selected],
  )

  const filledBoxesA = useMemo(() => {
    if (!showFilled || !result) return []
    return result.fieldRegionsA.map((regions) =>
      regions.filter((region) => region.role === 'value').map((region) => region.box),
    )
  }, [result, showFilled])
  const filledBoxesB = useMemo(() => {
    if (!showFilled || !result) return []
    return result.fieldRegionsB.map((regions) =>
      regions.filter((region) => region.role === 'value').map((region) => region.box),
    )
  }, [result, showFilled])

  const selectionSize = selection && result
    ? (selection.side === 'A' ? result.pageSizesA : result.pageSizesB)[selection.pairPage - 1] ?? null
    : null
  const selectionRegions = selection && result
    ? (selection.side === 'A' ? result.fieldRegionsA : result.fieldRegionsB)[selection.pairPage - 1] ?? []
    : []
  const selectionHits = selection && selectionSize
    ? matchFieldRegions(selectionRegions, selection.box, selectionSize.width, selectionSize.height)
    : []

  const toggleShowFilled = () => {
    setShowFilled((value) => {
      const next = !value
      if (!next) setSelection(null)
      return next
    })
  }

  const applySelection = (role: 'value' | 'fixed') => {
    if (!selection || !selectionSize || !selectionHits.length) return
    model.applyCalibration(
      makeCalibrationRegion(selection.documentPage, selection.box, selectionSize.width, selectionSize.height, role),
    )
    setSelection(null)
  }

  const updateActivePage = useCallback((scroller: HTMLDivElement) => {
    const sheets = scroller.querySelectorAll<HTMLElement>('.cmp-sheet[data-pair-page]')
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
        best = Number(sheet.dataset.pairPage) || 1
      }
    })
    setActivePage(best)
  }, [])

  const handleScroll = useCallback(
    (side: 'A' | 'B') => (event: UIEvent<HTMLDivElement>) => {
      const source = event.currentTarget
      updateActivePage(source)
      const pending = pendingSyncRef.current
      if (pending) {
        const matches =
          Math.abs(source.scrollTop - pending.top) <= 1 &&
          Math.abs(source.scrollLeft - pending.left) <= 1
        pendingSyncRef.current = null
        if (pending.target === side && matches) return
      }
      if (!syncScroll) return
      const other = side === 'A' ? scrollBRef.current : scrollARef.current
      if (!other) return
      const mapped = mapScrollPosition(source, other)
      pendingSyncRef.current = {
        target: side === 'A' ? 'B' : 'A',
        top: mapped.top,
        left: mapped.left,
      }
      other.scrollTop = mapped.top
      other.scrollLeft = mapped.left
      window.setTimeout(() => {
        pendingSyncRef.current = null
      }, 300)
    },
    [syncScroll, updateActivePage],
  )

  useEffect(() => {
    if (!syncScroll) return
    const source = scrollARef.current
    const target = scrollBRef.current
    if (!source || !target) return
    const mapped = mapScrollPosition(source, target)
    pendingSyncRef.current = { target: 'B', top: mapped.top, left: mapped.left }
    target.scrollTop = mapped.top
    target.scrollLeft = mapped.left
  }, [syncScroll])

  const goToPage = useCallback(
    (pageNo: number) => {
      const clamped = Math.min(Math.max(pageNo, 1), Math.max(pageCount, 1))
      setActivePage(clamped)
      for (const scroller of [scrollARef.current, scrollBRef.current]) {
        const sheet = scroller?.querySelector<HTMLElement>(`.cmp-sheet[data-pair-page="${clamped}"]`)
        if (!scroller || !sheet) continue
        const scrollerRect = scroller.getBoundingClientRect()
        const sheetRect = sheet.getBoundingClientRect()
        scroller.scrollTo({
          top: Math.max(0, scroller.scrollTop + (sheetRect.top - scrollerRect.top) - 8),
          behavior: 'smooth',
        })
      }
    },
    [pageCount],
  )

  if (!result && !model.running) {
    const canCompare = Boolean(model.fileA && model.fileB)
    return (
      <div className="cmp-viewer">
        <div className="cmp-viewer-state">
          <span className="cmp-empty-icon"><FileDiff size={26} /></span>
          <strong>
            {model.cancelled ? '已取消比对' : hasFiles ? '选择另一份文件后开始比对' : '选择两份 PDF 开始比对'}
          </strong>
          <p>
            {model.cancelled
              ? '当前比对已中止，可重新开始或更换文件。'
              : '两份文件按页逐字段对齐，文字逐字核对；图片中无法复制的文字会在本机 OCR 识别，不上传文件。'}
          </p>
          <button
            className="cmp-empty-action"
            onClick={() => model.cancelled && canCompare ? void model.rerun() : void model.pickPair()}
            disabled={model.running}
          >
            {model.cancelled && canCompare ? '重新比对' : '选择两份文件'}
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
        <div className="cmp-pager" aria-label="页码导航">
          <button
            title="上一页"
            aria-label="上一页"
            disabled={activePage <= 1}
            onClick={() => goToPage(activePage - 1)}
          >
            <ChevronLeft size={14} />
          </button>
          <div className="cmp-page-chips" role="tablist" aria-label="页码">
            {Array.from({ length: pageCount }, (_, index) => {
              const pageNo = index + 1
              const count = model.pageDiffCounts[index] ?? 0
              return (
                <button
                  key={pageNo}
                  role="tab"
                  aria-selected={pageNo === activePage}
                  className={`cmp-page-chip${pageNo === activePage ? ' is-active' : ''}`}
                  onClick={() => goToPage(pageNo)}
                  title={count ? `第 ${pageNo} 页 · ${count} 项差异` : `第 ${pageNo} 页 · 无差异`}
                >
                  {pageNo}
                </button>
              )
            })}
          </div>
          <button
            title="下一页"
            aria-label="下一页"
            disabled={activePage >= pageCount}
            onClick={() => goToPage(activePage + 1)}
          >
            <ChevronRight size={14} />
          </button>
        </div>

        <button
          className={`cmp-calibrate-toggle${showFilled ? ' is-active' : ''}`}
          aria-pressed={showFilled}
          title={`用浅色底标出系统判定为填写内容的文字和选项；开启后可在页面上拖拽框选校正${model.calibrationCount ? `（已记住 ${model.calibrationCount} 处）` : ''}`}
          onClick={toggleShowFilled}
        >
          <Highlighter size={13} />
          {showFilled ? '隐藏填写内容' : '显示填写内容'}
        </button>

        <button
          className={`cmp-sync-toggle${syncScroll ? ' is-active' : ''}`}
          aria-pressed={syncScroll}
          title={syncScroll ? '当前左右同步滚动；点击改为单独滚动' : '当前左右单独滚动；点击改为同步滚动'}
          onClick={() => setSyncScroll((value) => !value)}
        >
          <Link2 size={13} />
          同步滚动
        </button>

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
            title="缩小（触摸板捏合 / Ctrl/⌘ + 滚轮）"
            aria-label="缩小页面"
            disabled={model.zoom <= 60}
            onClick={() => setZoom(Math.round(model.zoom) - 15)}
          >
            <Minus size={13} />
          </button>
          <button
            className="cmp-zoom-value"
            title="恢复适应宽度"
            onClick={() => setZoom(100)}
          >
            {Math.round(model.zoom)}%
          </button>
          <button
            title="放大（触摸板捏合 / Ctrl/⌘ + 滚轮）"
            aria-label="放大页面"
            disabled={model.zoom >= 240}
            onClick={() => setZoom(Math.round(model.zoom) + 15)}
          >
            <Plus size={13} />
          </button>
        </div>

        <CompareLegend />
      </div>

      {showFilled && (
        <div className="cmp-calibrate-bar" role="status">
          <span className="cmp-calibrate-legend"><i aria-hidden="true" />浅色底 = 填写内容</span>
          {selection ? (
            <span className="cmp-calibrate-status">
              已框选对照第 {selection.pairPage} 页（文件 {selection.side} 第 {selection.documentPage} 页） · 命中 {selectionHits.length} 处
            </span>
          ) : (
            <span className="cmp-calibrate-hint">在页面上拖拽框选文字或选项，再设为填写内容或表单固定</span>
          )}
          {selection && (
            <div className="cmp-calibrate-actions">
              <button type="button" disabled={!selectionHits.length} onClick={() => applySelection('value')}>
                设为填写内容
              </button>
              <button type="button" disabled={!selectionHits.length} onClick={() => applySelection('fixed')}>
                设为表单固定
              </button>
              <button type="button" onClick={() => setSelection(null)}>取消</button>
            </div>
          )}
          {selection && !selectionHits.length && (
            <span className="cmp-calibrate-empty">框选区域内没有识别到文字或选项</span>
          )}
          {model.calibrationCount > 0 && (
            <button
              type="button"
              className="cmp-calibrate-clear"
              onClick={() => {
                setSelection(null)
                model.clearCalibration()
              }}
            >
              清除已记住校正 ({model.calibrationCount})
            </button>
          )}
        </div>
      )}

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
          totalPages={pageCount}
          pageSizes={result.pageSizesA}
          pageNumbers={result.pageNumbersA}
          highlights={result.highlightsA}
          marks={marksA}
          activeMarks={activeMarksA}
          activePage={selected?.page ?? null}
          selectedRect={selected?.rectA}
          selectedFilled={selected?.isFilled}
          selectedId={model.selectedId}
          focusToken={model.focusToken}
          zoom={model.zoom}
          scrollRef={scrollARef}
          onScroll={handleScroll('A')}
          scrollToSelected
          filledBoxes={filledBoxesA}
          calibrating={showFilled}
          selection={selection?.side === 'A' ? { pairPage: selection.pairPage, box: selection.box } : null}
          onSelectRegion={(pairPage, documentPage, box) => setSelection({ side: 'A', pairPage, documentPage, box })}
          onClearSelection={() => setSelection(null)}
        />
        <ComparePagePane
          side="B"
          label="文件 B"
          fileName={model.fileB?.name ?? ''}
          bytes={model.fileB?.bytes ?? null}
          pageCount={result.pageCountB}
          totalPages={pageCount}
          pageSizes={result.pageSizesB}
          pageNumbers={result.pageNumbersB}
          highlights={result.highlightsB}
          marks={marksB}
          activeMarks={activeMarksB}
          activePage={selected?.page ?? null}
          selectedRect={selected?.rectB}
          selectedFilled={selected?.isFilled}
          selectedId={model.selectedId}
          focusToken={model.focusToken}
          zoom={model.zoom}
          scrollRef={scrollBRef}
          onScroll={handleScroll('B')}
          scrollToSelected={!syncScroll}
          filledBoxes={filledBoxesB}
          calibrating={showFilled}
          selection={selection?.side === 'B' ? { pairPage: selection.pairPage, box: selection.box } : null}
          onSelectRegion={(pairPage, documentPage, box) => setSelection({ side: 'B', pairPage, documentPage, box })}
          onClearSelection={() => setSelection(null)}
        />
      </div>
    </div>
  )
}
