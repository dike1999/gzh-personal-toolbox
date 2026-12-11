import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import './WatermarkViewer.css'
import type { AutoWatermarkModel } from '../useAutoWatermark'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

interface WatermarkViewerProps {
  model: AutoWatermarkModel
}

export default function WatermarkViewer({ model }: WatermarkViewerProps) {
  const pageRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [pageImage, setPageImage] = useState('')
  const [displayWidth, setDisplayWidth] = useState(0)
  const [pageAspect, setPageAspect] = useState('595 / 842')

  useEffect(() => {
    const file = model.selectedFile
    setPageImage('')
    if (!file) {
      setPdf(null)
      return
    }

    let canceled = false
    let loaded: PDFDocumentProxy | null = null
    ;(async () => {
      try {
        const bytes = await window.pdfApi.readPdf(file.path)
        if (!bytes || canceled) return
        loaded = await pdfjsLib.getDocument({
          data: bytes,
          isEvalSupported: false,
        }).promise
        if (canceled) {
          await loaded.destroy()
          return
        }
        setPdf(loaded)
        setPageNumber(1)
        setZoom(100)
      } catch {
        setPdf(null)
      }
    })()

    return () => {
      canceled = true
      if (loaded) void loaded.destroy()
    }
  }, [model.selectedFile])

  useEffect(() => {
    if (!pdf) return
    let canceled = false
    ;(async () => {
      try {
        const page = await pdf.getPage(pageNumber)
        if (canceled) return
        const base = page.getViewport({ scale: 1 })
        const viewer = viewerRef.current
        const availableWidth = Math.max(120, (viewer?.clientWidth ?? 600) - 34)
        const availableHeight = Math.max(120, (viewer?.clientHeight ?? 600) - 34)
        const fitScale = Math.min(availableWidth / base.width, availableHeight / base.height)
        const scale = Math.max(0.08, fitScale * (zoom / 100))
        const display = page.getViewport({ scale })
        const ratio = Math.min(2, window.devicePixelRatio || 1)
        const renderViewport = page.getViewport({ scale: scale * ratio })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(renderViewport.width)
        canvas.height = Math.ceil(renderViewport.height)
        const context = canvas.getContext('2d')
        if (!context) return
        await page.render({ canvasContext: context, viewport: renderViewport }).promise
        if (canceled) return
        setPageImage(canvas.toDataURL('image/png'))
        setDisplayWidth(display.width)
        setPageAspect(`${display.width} / ${display.height}`)
      } catch {
        setPageImage('')
      }
    })()

    return () => {
      canceled = true
    }
  }, [pdf, pageNumber, zoom])

  const pageWidthPt = 595
  const widthPct = model.preview ? (model.preview.widthPt / pageWidthPt) * 100 : 0

  const watermarkPoints: Array<{ x: number; y: number }> = []
  if (model.layoutMode === 'custom') {
    watermarkPoints.push({ x: model.xPct * 100, y: model.yPct * 100 })
  } else if (model.layoutMode === 'tile') {
    for (let row = 0; row < model.rows; row += 1) {
      for (let col = 0; col < model.cols; col += 1) {
        watermarkPoints.push({
          x: model.cols === 1 ? 50 : 8 + (84 * col) / (model.cols - 1),
          y: model.rows === 1 ? 50 : 8 + (84 * row) / (model.rows - 1),
        })
      }
    }
  } else if (model.layoutMode === 'center' && model.position !== 'center') {
    const positions: Record<string, { x: number; y: number }> = {
      'top-left': { x: 12, y: 10 },
      top: { x: 50, y: 10 },
      'top-right': { x: 88, y: 10 },
      left: { x: 12, y: 50 },
      center: { x: 50, y: 50 },
      right: { x: 88, y: 50 },
      'bottom-left': { x: 12, y: 90 },
      bottom: { x: 50, y: 90 },
      'bottom-right': { x: 88, y: 90 },
    }
    watermarkPoints.push(positions[model.position] ?? positions.center)
  } else {
    watermarkPoints.push({ x: 50, y: 50 })
  }

  function handleWatermarkPointerDown(event: React.PointerEvent<HTMLImageElement>) {
    if (model.layoutMode === 'tile') return
    const pageElement = pageRef.current
    if (!pageElement) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = pageElement.getBoundingClientRect()

    function move(moveEvent: PointerEvent) {
      model.setPositionPct(
        (moveEvent.clientX - rect.left) / rect.width,
        (moveEvent.clientY - rect.top) / rect.height,
      )
    }
    function finish() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
  }

  return (
    <section className="wm-preview">
      <div className="wm-preview-tools">
        <span>PDF 可滚动 / 缩放 · 拖拽水印调整位置 · 按钮缩放水印</span>
        <div>
          <button className="btn-clear" onClick={() => model.adjustSize(-4)}>
            缩小
          </button>
          <button className="btn-clear" onClick={() => model.adjustSize(4)}>
            放大
          </button>
        </div>
      </div>

      <div className="wm-viewer-bar">
        <div className="wm-pager">
          <button
            className="btn-clear"
            onClick={() => setPageNumber((prev) => Math.max(1, prev - 1))}
            disabled={!pdf || pageNumber <= 1}
          >
            ‹
          </button>
          <input
            type="number"
            min={1}
            max={pdf?.numPages ?? 1}
            value={pageNumber}
            onChange={(event) => {
              const max = pdf?.numPages ?? 1
              setPageNumber(Math.min(max, Math.max(1, Number(event.target.value))))
            }}
          />
          <span>/ {pdf?.numPages ?? 0}</span>
          <button
            className="btn-clear"
            onClick={() => setPageNumber((prev) => Math.min(pdf?.numPages ?? 1, prev + 1))}
            disabled={!pdf || pageNumber >= (pdf?.numPages ?? 1)}
          >
            ›
          </button>
        </div>

        <div className="wm-pdf-zoom">
          <button className="btn-clear" onClick={() => setZoom((prev) => Math.max(10, prev - 25))}>
            −
          </button>
          <input
            type="number"
            min={10}
            max={400}
            value={zoom}
            onChange={(event) =>
              setZoom(Math.min(400, Math.max(10, Number(event.target.value))))
            }
          />
          <span>%</span>
          <button className="btn-clear" onClick={() => setZoom((prev) => Math.min(400, prev + 25))}>
            +
          </button>
          <button className="btn-clear" onClick={() => setZoom(100)}>
            适应单页
          </button>
        </div>
      </div>

      <div className="wm-preview-stage">
        <div ref={viewerRef} className="wm-page-scroll">
          <div
            ref={pageRef}
            className="wm-page-sheet"
            style={{
              width: displayWidth ? `${displayWidth}px` : '100%',
              aspectRatio: pageAspect,
            }}
          >
            {pageImage ? (
              <img className="wm-page-image" src={pageImage} alt="PDF 页面" />
            ) : (
              <div className="wm-preview-blank">
                {model.selectedFile ? '正在渲染 PDF…' : '选择文件后在这里预览 PDF'}
              </div>
            )}
            {model.preview
              ? watermarkPoints.map((point, index) => (
                  <img
                    key={`${point.x}-${point.y}-${index}`}
                    className={`wm-page-watermark${
                      model.layoutMode === 'tile' ? ' is-static' : ''
                    }`}
                    src={model.preview!.dataUrl}
                    style={{
                      left: `${point.x}%`,
                      top: `${point.y}%`,
                      width: `${widthPct}%`,
                      opacity: model.opacity / 100,
                      transform: `translate(-50%, -50%) rotate(-${model.rotation}deg)`,
                    }}
                    onPointerDown={handleWatermarkPointerDown}
                    alt="水印预览"
                  />
                ))
              : null}
          </div>
        </div>
      </div>

      {model.running && model.progress && (
        <div className="batch-progress">
          <div className="batch-progress-head">
            <span>写入进度</span>
            <span className="batch-progress-count">
              {model.progress.done} / {model.progress.total}
            </span>
          </div>
          <div className="batch-progress-track">
            <span
              className="batch-progress-fill"
              style={{
                transform: `scaleX(${
                  model.progress.total > 0 ? model.progress.done / model.progress.total : 0
                })`,
              }}
            />
          </div>
          <span className="batch-progress-name">
            {model.progress.currentName || '正在准备…'}
          </span>
        </div>
      )}

      <div className="wm-file-head">
        <span>待处理文件</span>
        <span>{model.files.length} 个</span>
      </div>
      {model.files.length === 0 ? (
        <div className="wm-file-empty">先选择文件或文件夹</div>
      ) : (
        <ul className="wm-file-list">
          {model.files.map((file) => (
            <li
              key={file.path}
              className={file.path === model.selectedFile?.path ? 'is-selected' : ''}
              onClick={() => model.selectFile(file.path)}
            >
              <span className="wm-file-name" title={file.path}>
                {file.relativePath || file.name}
              </span>
              <button
                className="file-item-remove"
                onClick={(event) => {
                  event.stopPropagation()
                  model.removeFile(file.path)
                }}
                disabled={model.running}
                title="移除"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {model.result && (
        <div className="wm-result">
          <div className="wm-result-head">
            <span>写入完成</span>
            <span>
              成功 {model.result.succeeded} / {model.result.total}
              {model.result.failed > 0 ? ` · 失败 ${model.result.failed}` : ''}
            </span>
          </div>
          <ul className="wm-result-list">
            {model.result.items.map((item) => (
              <li key={item.inputPath} className={item.ok ? 'ok' : 'error'}>
                <span>{item.ok ? '✓' : '×'}</span>
                <span className="wm-file-name">{item.inputName}</span>
                <span className="wm-result-detail">
                  {item.ok ? `${item.pages ?? 0} 页 · ${item.outputPath}` : item.message}
                </span>
                {item.ok && item.outputPath && (
                  <button
                    className="status-link"
                    onClick={() => window.pdfApi.showInFolder(item.outputPath!)}
                  >
                    打开文件夹
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="wm-foot">
        {model.error && <span className="wm-error">{model.error}</span>}
        <button
          className="btn-primary"
          onClick={model.run}
          disabled={model.running || model.files.length === 0 || !model.preview}
        >
          {model.running
            ? '正在写入…'
            : `开始打水印${model.files.length > 1 ? `（${model.files.length}）` : ''}`}
        </button>
      </div>
    </section>
  )
}
