import { AnnotationMode, GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject, UIEvent } from 'react'
import type { Box, OverlayMark } from '../types'
import './ComparePagePane.css'

GlobalWorkerOptions.workerSrc = pdfWorker

const MAX_RENDER_SCALE = 4
const FALLBACK_SIZE = { width: 595, height: 842 }

interface PageSize {
  width: number
  height: number
}

interface ComparePagePaneProps {
  side: 'A' | 'B'
  label: string
  fileName: string
  bytes: Uint8Array | null
  pageCount: number
  totalPages: number
  pageSizes: PageSize[]
  pageNumbers: Array<number | null>
  highlights: Box[][]
  marks: OverlayMark[][]
  activeMarks: OverlayMark[]
  activePage: number | null
  selectedRect?: Box
  selectedFilled?: boolean
  selectedId: string | null
  focusToken: number
  zoom: number
  scrollRef?: RefObject<HTMLDivElement>
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
  scrollToSelected?: boolean
  filledBoxes?: Box[][]
  calibrating?: boolean
  selection?: { pairPage: number; box: Box } | null
  onSelectRegion?: (pairPage: number, pageNumber: number, box: Box) => void
  onClearSelection?: () => void
}

interface PageSheetProps {
  doc: PDFDocumentProxy | null
  pageNumber: number
  pageSize: PageSize
  pairPage: number
  zoom: number
  highlights: Box[]
  marks: OverlayMark[]
  activeMarks: OverlayMark[]
  selectedRect?: Box
  selectedFilled?: boolean
  selectedId: string | null
  focusToken: number
  rootRef: RefObject<HTMLDivElement>
  filledBoxes: Box[]
  calibrating: boolean
  selectionBox?: Box
  onSelectRegion?: (box: Box) => void
  onClearSelection?: () => void
}

function percentStyle(box: Box, pageSize: PageSize): React.CSSProperties {
  const width = Math.max(1, pageSize.width)
  const height = Math.max(1, pageSize.height)
  return {
    left: `${(box.x0 / width) * 100}%`,
    top: `${(box.y0 / height) * 100}%`,
    width: `${Math.max(0, (box.x1 - box.x0) / width) * 100}%`,
    height: `${Math.max(0, (box.y1 - box.y0) / height) * 100}%`,
  }
}

function markClass(mark: OverlayMark): string {
  const priority = mark.isFilled === true ? ' is-filled' : mark.isFilled === false ? ' is-fixed' : ''
  return `cmp-mark is-${mark.kind}${priority}`
}

function PageSheet({
  doc,
  pageNumber,
  pairPage,
  pageSize,
  zoom,
  highlights,
  marks,
  activeMarks,
  selectedRect,
  selectedFilled,
  selectedId,
  focusToken,
  rootRef,
  filledBoxes,
  calibrating,
  selectionBox,
  onSelectRegion,
  onClearSelection,
}: PageSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderedRef = useRef(false)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null)
  const [visible, setVisible] = useState(false)
  const [sheetWidth, setSheetWidth] = useState(0)
  const [ready, setReady] = useState(false)
  const [dragBox, setDragBox] = useState<Box | null>(null)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet) return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.find((item) => item.target === sheet)
        if (entry) setVisible(entry.isIntersecting)
      },
      { root: rootRef.current, rootMargin: '800px 0px' },
    )
    observer.observe(sheet)
    return () => observer.disconnect()
  }, [rootRef])

  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet) return
    const update = () => setSheetWidth(sheet.clientWidth)
    update()
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(update)
    })
    observer.observe(sheet)
    return () => observer.disconnect()
  }, [])

  const scale = useMemo(() => {
    if (sheetWidth <= 0) return 0
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
    return Math.min(MAX_RENDER_SCALE, Math.max(1, (sheetWidth * dpr) / Math.max(1, pageSize.width)))
  }, [pageSize.width, sheetWidth])

  useEffect(() => {
    renderedRef.current = false
    setReady(false)
  }, [doc])

  useEffect(() => {
    if (calibrating) return
    dragRef.current = null
    setDragBox(null)
  }, [calibrating])

  const pointerPoint = (event: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const rect = sheetRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return null
    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left))
    const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top))
    return {
      x: (x / rect.width) * pageSize.width,
      y: (y / rect.height) * pageSize.height,
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!calibrating || event.button !== 0) return
    const point = pointerPoint(event)
    if (!point) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startX: point.x, startY: point.y }
    setDragBox({ x0: point.x, y0: point.y, x1: point.x, y1: point.y })
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!calibrating || !drag || drag.pointerId !== event.pointerId) return
    const point = pointerPoint(event)
    if (!point) return
    setDragBox({
      x0: Math.min(drag.startX, point.x),
      y0: Math.min(drag.startY, point.y),
      x1: Math.max(drag.startX, point.x),
      y1: Math.max(drag.startY, point.y),
    })
  }

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (cancelled) {
      setDragBox(null)
      return
    }
    const point = pointerPoint(event) ?? { x: drag.startX, y: drag.startY }
    const box = {
      x0: Math.min(drag.startX, point.x),
      y0: Math.min(drag.startY, point.y),
      x1: Math.max(drag.startX, point.x),
      y1: Math.max(drag.startY, point.y),
    }
    setDragBox(null)
    if (box.x1 - box.x0 < 4 || box.y1 - box.y0 < 4) {
      onClearSelection?.()
      return
    }
    onSelectRegion?.(box)
  }

  useEffect(() => {
    if (!visible) {
      renderedRef.current = false
      setReady(false)
      return
    }
    if (!doc || !visible || scale <= 0) return
    let cancelled = false
    let pageProxy: PDFPageProxy | null = null
    let renderTask: ReturnType<PDFPageProxy['render']> | undefined
    let buffer: HTMLCanvasElement | undefined
    const displayCanvas = canvasRef.current
    const timer = window.setTimeout(() => {
      void doc
        .getPage(pageNumber)
        .then((page) => {
          pageProxy = page
          if (cancelled) {
            void page.cleanup()
            return
          }
          const viewport = page.getViewport({ scale })
          const nextBuffer = document.createElement('canvas')
          buffer = nextBuffer
          nextBuffer.width = Math.ceil(viewport.width)
          nextBuffer.height = Math.ceil(viewport.height)
          const context = nextBuffer.getContext('2d')
          if (!context) return
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, nextBuffer.width, nextBuffer.height)
          renderTask = page.render({
            canvasContext: context,
            viewport,
            annotationMode: AnnotationMode.DISABLE,
          })
          return renderTask.promise
            .then(() => {
              if (cancelled) return
              if (!displayCanvas) return
              displayCanvas.width = nextBuffer.width
              displayCanvas.height = nextBuffer.height
              const target = displayCanvas.getContext('2d')
              if (target) {
                target.imageSmoothingEnabled = true
                target.imageSmoothingQuality = 'high'
                target.drawImage(nextBuffer, 0, 0)
              }
              nextBuffer.width = 0
              nextBuffer.height = 0
              renderedRef.current = true
              setReady(true)
            })
            .catch(() => {
              if (!cancelled) setReady(false)
            })
        })
        .catch(() => {
          if (!cancelled) setReady(false)
        })
    }, renderedRef.current ? 90 : 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      renderTask?.cancel()
      pageProxy?.cleanup()
      if (buffer) buffer.width = buffer.height = 0
      if (displayCanvas) displayCanvas.width = displayCanvas.height = 0
    }
  }, [doc, pageNumber, scale, visible])

  return (
    <div
      className={`cmp-sheet${ready ? ' is-ready' : ' is-loading'}${calibrating ? ' is-calibrating' : ''}`}
      data-page={pageNumber}
      data-pair-page={pairPage}
      ref={sheetRef}
      style={{ width: `${zoom}%`, aspectRatio: `${pageSize.width} / ${pageSize.height}` }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finishDrag(event, false)}
      onPointerCancel={(event) => finishDrag(event, true)}
    >
      <canvas ref={canvasRef} className="cmp-canvas" />
      {calibrating && filledBoxes.map((box, index) => (
        <span key={`fill-${index}`} className="cmp-filled-region" style={percentStyle(box, pageSize)} />
      ))}
      {highlights.map((box, index) => (
        <span key={`hl-${index}`} className="cmp-src-hl" style={percentStyle(box, pageSize)} />
      ))}
      {marks.map((mark, index) => (
        <span key={`mk-${index}`} className={markClass(mark)} style={percentStyle(mark.box, pageSize)} />
      ))}
      {activeMarks.map((mark, index) => (
        <span key={`am-${index}`} className={`${markClass(mark)} is-active`} style={percentStyle(mark.box, pageSize)} />
      ))}
      {selectedRect && (
        <span
          key={`focus-${selectedId ?? ''}-${focusToken}`}
          className={`cmp-field-focus${selectedFilled === true ? ' is-filled' : selectedFilled === false ? ' is-fixed' : ''}`}
          style={percentStyle(selectedRect, pageSize)}
        />
      )}
      {selectionBox && <span className="cmp-selection-box" style={percentStyle(selectionBox, pageSize)} />}
      {dragBox && <span className="cmp-selection-box is-dragging" style={percentStyle(dragBox, pageSize)} />}
    </div>
  )
}

export default function ComparePagePane({
  side,
  label,
  fileName,
  bytes,
  pageCount,
  totalPages,
  pageSizes,
  pageNumbers,
  highlights,
  marks,
  activeMarks,
  activePage,
  selectedRect,
  selectedFilled,
  selectedId,
  focusToken,
  zoom,
  scrollRef,
  onScroll,
  scrollToSelected = true,
  filledBoxes = [],
  calibrating = false,
  selection = null,
  onSelectRegion,
  onClearSelection,
}: ComparePagePaneProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadError, setLoadError] = useState(false)
  const internalRef = useRef<HTMLDivElement>(null)
  const scrollerRef = scrollRef ?? internalRef

  useEffect(() => {
    setDoc(null)
    setLoadError(false)
    if (!bytes) return
    let cancelled = false
    const task = getDocument({ data: bytes.slice(), isEvalSupported: false })
    void task.promise
      .then((next) => {
        if (cancelled) {
          void next.destroy()
        } else {
          setDoc(next)
        }
      })
      .catch(() => {
        void task.destroy().catch(() => undefined)
        if (!cancelled) setLoadError(true)
      })
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [bytes])

  useEffect(() => {
    return () => {
      void doc?.destroy()
    }
  }, [doc])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollTop = 0
    scroller.scrollLeft = 0
  }, [bytes, scrollerRef])

  const selectedX0 = selectedRect?.x0
  const selectedY0 = selectedRect?.y0
  const selectedX1 = selectedRect?.x1
  const selectedY1 = selectedRect?.y1

  useEffect(() => {
    if (
      !scrollToSelected ||
      selectedX0 === undefined ||
      selectedY0 === undefined ||
      selectedX1 === undefined ||
      selectedY1 === undefined ||
      activePage === null
    ) {
      return
    }
    const frame = window.requestAnimationFrame(() => {
      const scroller = scrollerRef.current
      const sheet = scroller?.querySelector<HTMLElement>(`.cmp-sheet[data-pair-page="${activePage}"]`)
      if (!scroller || !sheet) return
      const size = pageSizes[activePage - 1] ?? FALLBACK_SIZE
      const scrollerRect = scroller.getBoundingClientRect()
      const sheetRect = sheet.getBoundingClientRect()
      const top =
        scroller.scrollTop +
        (sheetRect.top - scrollerRect.top) +
        (selectedY0 / Math.max(1, size.height)) * sheetRect.height
      const left =
        scroller.scrollLeft +
        (sheetRect.left - scrollerRect.left) +
        (selectedX0 / Math.max(1, size.width)) * sheetRect.width
      scroller.scrollTo({
        top: Math.max(0, top - scroller.clientHeight * 0.32),
        left: Math.max(0, left - scroller.clientWidth * 0.32),
        behavior: 'smooth',
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [
    activePage,
    focusToken,
    pageSizes,
    scrollToSelected,
    scrollerRef,
    selectedId,
    selectedX0,
    selectedX1,
    selectedY0,
    selectedY1,
  ])

  return (
    <section className={`cmp-pane is-${side.toLowerCase()}`} aria-label={`${label} 页面预览`}>
      <header className="cmp-pane-head">
        <span className="cmp-pane-badge">{side}</span>
        <span className="cmp-pane-name" title={fileName}>{fileName}</span>
        {selectedFilled !== undefined && (
          <span className={`cmp-pane-priority${selectedFilled ? ' is-filled' : ' is-fixed'}`}>
            {selectedFilled ? '填写内容' : '表单固定'}
          </span>
        )}
        <span className="cmp-pane-page">共 {Math.max(pageCount, 0)} 页</span>
      </header>
      <div className="cmp-pane-scroll" ref={scrollerRef} onScroll={onScroll}>
        {!bytes ? (
          <div className="cmp-pane-empty">尚未选择文件</div>
        ) : loadError ? (
          <div className="cmp-pane-empty">PDF 页面无法读取</div>
        ) : (
          <div className="cmp-pane-pages">
            {Array.from({ length: Math.max(totalPages, 0) }, (_, index) => {
              const pairPage = index + 1
              const pageNumber = pageNumbers[index]
              if (!pageNumber) {
                return (
                  <div key={`missing-${pairPage}`} className="cmp-pane-empty">
                    该文件没有对应的第 {pairPage} 页
                  </div>
                )
              }
              return (
                <PageSheet
                  key={`pair-${pairPage}-pdf-${pageNumber}`}
                  doc={doc}
                  pageNumber={pageNumber}
                  pairPage={pairPage}
                  pageSize={pageSizes[index] ?? FALLBACK_SIZE}
                  zoom={zoom}
                  highlights={highlights[index] ?? []}
                  marks={marks[index] ?? []}
                  activeMarks={activePage === pairPage ? activeMarks : []}
                  selectedRect={activePage === pairPage ? selectedRect : undefined}
                  selectedFilled={selectedFilled}
                  selectedId={selectedId}
                  focusToken={focusToken}
                  rootRef={scrollerRef}
                  filledBoxes={filledBoxes[index] ?? []}
                  calibrating={calibrating}
                  selectionBox={selection && selection.pairPage === pairPage ? selection.box : undefined}
                  onSelectRegion={onSelectRegion ? (box) => onSelectRegion(pairPage, pageNumber, box) : undefined}
                  onClearSelection={onClearSelection}
                />
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
