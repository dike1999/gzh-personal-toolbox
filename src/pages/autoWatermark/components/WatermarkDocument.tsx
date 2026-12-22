import { ChevronLeft, ChevronRight, Eye, EyeOff, Maximize2, Minimize2, Minus, Plus, Scan } from 'lucide-react'
import { useState } from 'react'
import { watermarkPoints as pointsFor } from '../../../shared/watermarkPlacement'
import type { AutoWatermarkModel } from '../useAutoWatermark'
import { useWatermarkPreview } from '../useWatermarkPreview'
import './WatermarkDocument.css'

interface Props {
  model: AutoWatermarkModel
  full: boolean
  toggleFull: () => void
}

export default function WatermarkDocument({ model, full, toggleFull }: Props) {
  const [original, setOriginal] = useState(false)
  const [zoomInput, setZoomInput] = useState<string>()
  const [pageInput, setPageInput] = useState<string>()
  const {
    pageRef, viewerRef, canvasRef, width, height, pageSize, pageNumber, setPageNumber,
    total, zoom, changeZoom, ready, error,
  } = useWatermarkPreview(model.selectedFile?.path)

  const inRange = model.pageRange === 'all'
    || (model.pageRange === 'even' && pageNumber % 2 === 0)
    || (model.pageRange === 'odd' && pageNumber % 2 === 1)
    || (model.pageRange === 'custom' && model.customPages.split(/[,，\s]+/).some(token => {
      if (!/^\d+(?:-\d+)?$/.test(token)) return false
      const [from, to = from] = token.split('-').map(Number)
      return pageNumber >= Math.min(from, to) && pageNumber <= Math.max(from, to)
    }))
  const widthPct = model.preview ? model.preview.widthPt / pageSize.width * 100 : 0
  const watermarkPoints = model.preview ? pointsFor(pageSize, model.preview.widthPt, model.preview.heightPt, {
    mode: model.layoutMode === 'center' ? 'position' : model.layoutMode,
    position: model.position, xPct: model.xPct, yPct: model.yPct, rows: model.rows, cols: model.cols,
  }).map(({ cx, cy }) => ({ x: cx / pageSize.width * 100, y: (1 - cy / pageSize.height) * 100 })) : []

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
      window.removeEventListener('pointercancel', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  return (
    <>
      <div className="wm-viewer-bar">
        <div className="wm-pager">
          <button title="上一页" disabled={pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)}>
            <ChevronLeft size={16} />
          </button>
          <input aria-label="页码" inputMode="numeric" disabled={!total} value={pageInput ?? (total ? pageNumber : 0)}
            onFocus={e => e.target.select()} onChange={e => setPageInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onBlur={() => {
              if (pageInput && /^\d+$/.test(pageInput)) setPageNumber(Math.min(total, Math.max(1, Number(pageInput))))
              setPageInput(undefined)
            }} />
          <span>/ {total}</span>
          <button title="下一页" disabled={pageNumber >= total} onClick={() => setPageNumber(pageNumber + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="wm-pdf-zoom">
          <button title="缩小 PDF" onClick={() => changeZoom(zoom - 25)} disabled={!ready || zoom <= 25}>
            <Minus size={15} />
          </button>
          <label>
            <input aria-label="PDF 缩放比例" inputMode="numeric" disabled={!ready} value={zoomInput ?? zoom}
              onFocus={e => e.target.select()} onChange={e => setZoomInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={() => {
                if (zoomInput && /^\d+$/.test(zoomInput)) changeZoom(Number(zoomInput))
                setZoomInput(undefined)
              }} />%
          </label>
          <button title="放大 PDF" onClick={() => changeZoom(zoom + 25)} disabled={!ready || zoom >= 600}>
            <Plus size={15} />
          </button>
          <button title="适应整页" aria-label="适应整页" onClick={() => changeZoom(100)} disabled={!ready}>
            <Scan size={16} /><span>整页</span>
          </button>
        </div>
        <div className="wm-preview-tools">
          <button title={original ? '显示水印' : '查看原件'} aria-pressed={original}
            disabled={!ready} onClick={() => setOriginal(!original)}>
            {original ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
          <button title={full ? '退出全屏' : '全屏预览'} onClick={toggleFull}>
            {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
      <div className="wm-preview-stage">
        <div ref={viewerRef} className="wm-page-scroll" onDoubleClick={() => changeZoom(100)}>
          <div ref={pageRef} className="wm-page-sheet" style={{ width, height }} hidden={!ready}>
            <canvas ref={canvasRef} className="wm-page-image" aria-label="PDF 页面" />
            {model.preview && !original && inRange && ready
              ? watermarkPoints.map((point, index) => (
                  <img
                    key={index}
                    className={`wm-page-watermark${
                      model.layoutMode === 'tile' ? ' is-static' : ''
                    }`}
                    src={model.preview!.dataUrl}
                    style={{
                      left: `${point.x}%`,
                      top: `${point.y}%`,
                      width: `${widthPct}%`,
                      opacity: model.opacity / 100,
                      transform: `translate(-50%, -50%) rotate(${-model.rotation}deg)`,
                    }}
                    onPointerDown={handleWatermarkPointerDown}
                    alt="水印预览"
                  />
                ))
              : null}
          </div>
          {!ready && <div className="wm-preview-blank" role="status">
            {error ? '无法预览此 PDF' : model.selectedFile ? '正在渲染 PDF…' : '未选择 PDF'}
          </div>}
        </div>
      </div>
    </>
  )
}
