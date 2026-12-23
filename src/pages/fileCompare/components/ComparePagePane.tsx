import { AnnotationMode, GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'
import type { Box, OverlayMark } from '../types'
import './ComparePagePane.css'

GlobalWorkerOptions.workerSrc = pdfWorker

const RENDER_SCALE = 2.2

interface PageSize {
  width: number
  height: number
}

interface ComparePagePaneProps {
  side: 'A' | 'B'
  label: string
  fileName: string
  bytes: Uint8Array | null
  pageNumber: number
  pageCount: number
  pageSize: PageSize
  highlights: Box[]
  marks: OverlayMark[]
  activeMarks: OverlayMark[]
  selectedRect?: Box
  selectedFilled?: boolean
  selectedId: string | null
  focusToken: number
  zoom: number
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

export default function ComparePagePane({
  side,
  label,
  fileName,
  bytes,
  pageNumber,
  pageCount,
  pageSize,
  highlights,
  marks,
  activeMarks,
  selectedRect,
  selectedFilled,
  selectedId,
  focusToken,
  zoom,
}: ComparePagePaneProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [readyPage, setReadyPage] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const missingPage = pageNumber > pageCount

  useEffect(() => {
    setDoc(null)
    setLoadError(false)
    setReadyPage(0)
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
    if (!doc) return
    setReadyPage(0)
    if (missingPage) return
    let cancelled = false
    let pageProxy: PDFPageProxy | null = null
    let renderTask: ReturnType<PDFPageProxy['render']> | undefined
    void doc
      .getPage(pageNumber)
      .then((page) => {
        pageProxy = page
        if (cancelled) return
        const viewport = page.getViewport({ scale: RENDER_SCALE })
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
            canvas.getContext('2d')?.drawImage(buffer, 0, 0)
            buffer.width = 0
            buffer.height = 0
            setReadyPage(pageNumber)
          })
          .catch(() => {
            if (!cancelled) setReadyPage(0)
          })
      })
      .catch(() => {
        if (!cancelled) setReadyPage(0)
      })
    return () => {
      cancelled = true
      renderTask?.cancel()
      pageProxy?.cleanup()
    }
  }, [doc, missingPage, pageNumber])

  useEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0
      scrollerRef.current.scrollLeft = 0
    }
  }, [pageNumber, bytes])

  useEffect(() => {
    if (!selectedRect) return
    const frame = window.requestAnimationFrame(() => {
      const scroller = scrollerRef.current
      const page = pageRef.current
      if (!scroller || !page) return
      const target = (selectedRect.y0 / Math.max(1, pageSize.height)) * page.clientHeight
      const targetLeft = (selectedRect.x0 / Math.max(1, pageSize.width)) * page.clientWidth
      scroller.scrollTo({
        top: Math.max(0, target - scroller.clientHeight * 0.32),
        left: Math.max(0, targetLeft - scroller.clientWidth * 0.32),
        behavior: 'smooth',
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusToken, pageNumber, pageSize.height, pageSize.width, selectedId, selectedRect])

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
        <span className="cmp-pane-page">
          {missingPage ? `共 ${pageCount} 页` : `第 ${pageNumber} / ${Math.max(pageCount, 1)} 页`}
        </span>
      </header>
      <div className="cmp-pane-scroll" ref={scrollerRef}>
        {!bytes ? (
          <div className="cmp-pane-empty">尚未选择文件</div>
        ) : loadError ? (
          <div className="cmp-pane-empty">PDF 页面无法读取</div>
        ) : missingPage ? (
          <div className="cmp-pane-empty">该文件没有第 {pageNumber} 页</div>
        ) : (
          <div
            className={`cmp-sheet${readyPage === pageNumber ? ' is-ready' : ' is-loading'}`}
            ref={pageRef}
            style={{ width: `${zoom}%`, aspectRatio: `${pageSize.width} / ${pageSize.height}` }}
          >
            <canvas ref={canvasRef} className="cmp-canvas" />
            {highlights.map((box, index) => (
              <span key={`hl-${index}`} className="cmp-src-hl" style={percentStyle(box, pageSize)} />
            ))}
            {marks.map((mark, index) => (
              <span
                key={`mk-${index}`}
                className={`cmp-mark is-${mark.kind}${mark.isFilled === true ? ' is-filled' : mark.isFilled === false ? ' is-fixed' : ''}`}
                style={percentStyle(mark.box, pageSize)}
              />
            ))}
            {activeMarks.map((mark, index) => (
              <span
                key={`am-${index}`}
                className={`cmp-mark is-${mark.kind}${mark.isFilled === true ? ' is-filled' : mark.isFilled === false ? ' is-fixed' : ''} is-active`}
                style={percentStyle(mark.box, pageSize)}
              />
            ))}
            {selectedRect && (
              <span
                key={`focus-${selectedId ?? ''}-${focusToken}`}
                className={`cmp-field-focus${selectedFilled === true ? ' is-filled' : selectedFilled === false ? ' is-fixed' : ''}`}
                style={percentStyle(selectedRect, pageSize)}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
