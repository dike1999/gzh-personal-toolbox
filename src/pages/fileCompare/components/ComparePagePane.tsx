import { AnnotationMode, GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject, UIEvent } from 'react'
import type { Box, OverlayKind, OverlayMark } from '../types'
import './ComparePagePane.css'

GlobalWorkerOptions.workerSrc = pdfWorker

const MAX_RENDER_SCALE = 3
const FALLBACK_SIZE = { width: 595, height: 842 }

interface PageSize {
  width: number
  height: number
}

export interface CompareBand {
  box: Box
  kind: OverlayKind
  isFilled?: boolean
  active?: boolean
}

export interface CompareMark extends OverlayMark {
  active?: boolean
}

interface ComparePagePaneProps {
  side: 'A' | 'B'
  label: string
  fileName: string
  bytes: Uint8Array | null
  pageCount: number
  totalPages: number
  pageSizes: PageSize[]
  highlights: Box[][]
  bands: CompareBand[][]
  marks: CompareMark[][]
  selectedFilled?: boolean
  zoom: number
  scrollRef?: RefObject<HTMLDivElement>
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
}

interface PageSheetProps {
  doc: PDFDocumentProxy | null
  pageNumber: number
  pageSize: PageSize
  zoom: number
  highlights: Box[]
  bands: CompareBand[]
  marks: CompareMark[]
  rootRef: RefObject<HTMLDivElement>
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

function priorityClass(isFilled?: boolean): string {
  return isFilled === true ? ' is-filled' : isFilled === false ? ' is-fixed' : ''
}

function PageSheet({
  doc,
  pageNumber,
  pageSize,
  zoom,
  highlights,
  bands,
  marks,
  rootRef,
}: PageSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderedRef = useRef(false)
  const [visible, setVisible] = useState(false)
  const [sheetWidth, setSheetWidth] = useState(0)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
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
    const dpr = window.devicePixelRatio || 1
    return Math.min(MAX_RENDER_SCALE, Math.max(1, (sheetWidth * dpr) / Math.max(1, pageSize.width)))
  }, [pageSize.width, sheetWidth])

  useEffect(() => {
    renderedRef.current = false
    setReady(false)
  }, [doc])

  useEffect(() => {
    if (!doc || !visible || scale <= 0) return
    let cancelled = false
    let pageProxy: PDFPageProxy | null = null
    let renderTask: ReturnType<PDFPageProxy['render']> | undefined
    const timer = window.setTimeout(() => {
      void doc
        .getPage(pageNumber)
        .then((page) => {
          pageProxy = page
          if (cancelled) return
          const viewport = page.getViewport({ scale })
          const buffer = document.createElement('canvas')
          buffer.width = Math.ceil(viewport.width)
          buffer.height = Math.ceil(viewport.height)
          const context = buffer.getContext('2d')
          if (!context) return
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, buffer.width, buffer.height)
          renderTask = page.render({
            canvasContext: context,
            viewport,
            annotationMode: AnnotationMode.DISABLE,
          })
          return renderTask.promise
            .then(() => {
              if (cancelled) return
              const canvas = canvasRef.current
              if (!canvas) return
              canvas.width = buffer.width
              canvas.height = buffer.height
              const target = canvas.getContext('2d')
              if (target) {
                target.imageSmoothingEnabled = true
                target.imageSmoothingQuality = 'high'
                target.drawImage(buffer, 0, 0)
              }
              buffer.width = 0
              buffer.height = 0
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
    }
  }, [doc, pageNumber, scale, visible])

  return (
    <div
      className={`cmp-sheet${ready ? ' is-ready' : ' is-loading'}`}
      data-page={pageNumber}
      ref={sheetRef}
      style={{ width: `${zoom}%`, aspectRatio: `${pageSize.width} / ${pageSize.height}` }}
    >
      <canvas ref={canvasRef} className="cmp-canvas" />
      {highlights.map((box, index) => (
        <span key={`hl-${index}`} className="cmp-src-hl" style={percentStyle(box, pageSize)} />
      ))}
      {bands.map((band, index) => (
        <span
          key={`bd-${index}`}
          className={`cmp-band is-${band.kind}${priorityClass(band.isFilled)}${band.active ? ' is-active' : ''}`}
          style={percentStyle(band.box, pageSize)}
        />
      ))}
      {marks.map((mark, index) => (
        <span
          key={`mk-${index}`}
          className={`cmp-mark is-${mark.kind}${priorityClass(mark.isFilled)}${mark.active ? ' is-active' : ''}`}
          style={percentStyle(mark.box, pageSize)}
        />
      ))}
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
  highlights,
  bands,
  marks,
  selectedFilled,
  zoom,
  scrollRef,
  onScroll,
}: ComparePagePaneProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadError, setLoadError] = useState(false)
  const internalRef = useRef<HTMLDivElement>(null)
  const scrollerRef = scrollRef ?? internalRef
  const fallbackSize = pageSizes[0] ?? FALLBACK_SIZE

  useEffect(() => {
    setDoc(null)
    setLoadError(false)
    if (!bytes) return
    let cancelled = false
    const task = getDocument({ data: bytes.slice(), isEvalSupported: false })
    void task.promise
      .then((next) => {
        if (!cancelled) setDoc(next)
      })
      .catch(() => {
        if (!cancelled) setLoadError(true)
      })
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [bytes])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollTop = 0
    scroller.scrollLeft = 0
  }, [bytes, scrollerRef])

  return (
    <section className={`cmp-pane is-${side.toLowerCase()}`} aria-label={`${label} 页面预览`}>
      <header className="cmp-pane-head">
        <span className="cmp-pane-badge">{side}</span>
        <span className="cmp-pane-label">{label}</span>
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
              const pageNumber = index + 1
              if (pageNumber > pageCount) {
                return (
                  <div
                    key={`missing-${pageNumber}`}
                    className="cmp-pane-missing"
                    style={{
                      width: `${zoom}%`,
                      aspectRatio: `${fallbackSize.width} / ${fallbackSize.height}`,
                    }}
                  >
                    该文件没有第 {pageNumber} 页
                  </div>
                )
              }
              return (
                <PageSheet
                  key={pageNumber}
                  doc={doc}
                  pageNumber={pageNumber}
                  pageSize={pageSizes[index] ?? fallbackSize}
                  zoom={zoom}
                  highlights={highlights[index] ?? []}
                  bands={bands[index] ?? []}
                  marks={marks[index] ?? []}
                  rootRef={scrollerRef}
                />
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
