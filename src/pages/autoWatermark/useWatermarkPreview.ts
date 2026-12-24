import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = pdfWorker
const clampZoom = (percent: number) => Math.max(25, Math.min(600, percent))

export function useWatermarkPreview(path?: string) {
  const viewerRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState<PDFPageProxy | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [rendered, setRendered] = useState<PDFPageProxy | null>(null)
  const [error, setError] = useState(false)
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(100)
  const anchor = useRef<{ x: number; y: number; u: number; v: number } | null>(null)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setBounds({ width, height })
    })
    if (viewerRef.current) observer.observe(viewerRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setPdf(null)
    setPage(null)
    setRendered(null)
    setError(false)
    if (!path) return
    let stopped = false
    let task: ReturnType<typeof getDocument> | undefined
    void window.pdfApi.readPdf(path).then(async bytes => {
      if (stopped) return
      if (!bytes) throw new Error('PDF 无法读取')
      task = getDocument({ data: bytes, isEvalSupported: false })
      const doc = await task.promise
      if (stopped) {
        void doc.destroy()
      } else {
        setPdf(doc)
      }
    }).catch(() => {
      void task?.destroy().catch(() => undefined)
      if (!stopped) setError(true)
    })
    return () => {
      stopped = true
      void task?.destroy()
    }
  }, [path])

  useEffect(() => {
    return () => {
      void pdf?.destroy()
    }
  }, [pdf])

  useEffect(() => {
    if (!pdf) return
    let stopped = false
    setError(false)
    setPage(null)
    setRendered(null)
    setZoom(100)
    anchor.current = null
    void pdf.getPage(pageNumber).then(next => {
      if (stopped) {
        void next.cleanup()
      } else {
        setPage(next)
      }
    }).catch(() => { if (!stopped) setError(true) })
    return () => { stopped = true }
  }, [pdf, pageNumber])

  useEffect(() => () => { page?.cleanup() }, [page])

  const pageSize = page?.getViewport({ scale: 1 }) ?? { width: 595, height: 842 }
  const fit = Math.min(bounds.width / pageSize.width, bounds.height / pageSize.height)
  const scale = fit * zoom / 100
  const width = pageSize.width * scale
  const height = pageSize.height * scale

  const changeZoom = useCallback((percent: number | ((prev: number) => number), x?: number, y?: number) => {
    const viewer = viewerRef.current
    const sheet = pageRef.current
    if (!viewer || !sheet || !sheet.offsetWidth) return
    const area = viewer.getBoundingClientRect()
    const paper = sheet.getBoundingClientRect()
    const px = x ?? area.left + viewer.clientWidth / 2
    const py = y ?? area.top + viewer.clientHeight / 2
    anchor.current = {
      x: px, y: py,
      u: (px - paper.left) / paper.width,
      v: (py - paper.top) / paper.height,
    }
    setZoom(prev => clampZoom(typeof percent === 'function' ? percent(prev) : percent))
  }, [])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    // Chromium delivers trackpad pinch as a cancelable Ctrl+wheel gesture.
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (!event.deltaY) return
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16)
      const factor = Math.exp(-Math.max(-45, Math.min(45, delta)) / 100)
      changeZoom(prev => prev * factor, event.clientX, event.clientY)
    }
    viewer.addEventListener('wheel', wheel, { passive: false })
    return () => viewer.removeEventListener('wheel', wheel)
  }, [changeZoom])

  useLayoutEffect(() => {
    const viewer = viewerRef.current
    const sheet = pageRef.current
    const point = anchor.current
    anchor.current = null
    if (!viewer || !sheet) return
    if (zoom === 100) {
      viewer.scrollTo(0, 0)
    } else if (point) {
      const rect = sheet.getBoundingClientRect()
      viewer.scrollBy(rect.left + point.u * rect.width - point.x, rect.top + point.v * rect.height - point.y)
    }
  }, [width, height, zoom])

  useEffect(() => {
    if (!page || !scale) return
    let stopped = false
    let task: ReturnType<PDFPageProxy['render']> | undefined
    const displayCanvas = canvasRef.current
    // Scale the displayed canvas immediately. Repaint once a pinch settles.
    const timer = window.setTimeout(async () => {
      const buffer = document.createElement('canvas')
      try {
        const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(12_000_000 / (width * height)), 8192 / Math.max(width, height))
        const viewport = page.getViewport({ scale: scale * ratio })
        buffer.width = Math.ceil(viewport.width)
        buffer.height = Math.ceil(viewport.height)
        const context = buffer.getContext('2d')
        if (!context) throw new Error('预览画布不可用')
        task = page.render({ canvasContext: context, viewport })
        await task.promise
        if (stopped || !displayCanvas) return
        displayCanvas.width = buffer.width
        displayCanvas.height = buffer.height
        displayCanvas.getContext('2d')?.drawImage(buffer, 0, 0)
        setRendered(page)
        setError(false)
      } catch {
        if (!stopped) setError(true)
      } finally {
        buffer.width = buffer.height = 0
      }
    }, 85)
    return () => {
      stopped = true
      clearTimeout(timer)
      task?.cancel()
      if (displayCanvas) displayCanvas.width = displayCanvas.height = 0
    }
  }, [page, scale, width, height])

  return {
    viewerRef, pageRef, canvasRef, pageSize, width, height, pageNumber, setPageNumber,
    total: pdf?.numPages ?? 0, zoom: Math.round(zoom), changeZoom,
    ready: !!page && page === rendered && !error, error,
  }
}
