import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import './AutoWatermarkPage.css'
import {
  useAutoWatermark,
  WATERMARK_FONTS,
  WATERMARK_POSITIONS,
} from './useAutoWatermark'
import { FolderIcon } from '../../components/icons'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  presets,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix: string
  presets: number[]
  onChange: (value: number) => void
}) {
  const clamp = (value: number) => Math.min(max, Math.max(min, value))
  return (
    <div className="wm-slider">
      <div className="wm-slider-head">
        <span>{label}</span>
        <div className="wm-slider-controls">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(event) => onChange(clamp(Number(event.target.value)))}
          />
          <span className="wm-slider-suffix">{suffix}</span>
          <select
            value=""
            onChange={(event) => {
              if (event.target.value) onChange(clamp(Number(event.target.value)))
            }}
          >
            <option value="">常用</option>
            {presets.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
                {suffix}
              </option>
            ))}
          </select>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
      />
    </div>
  )
}

export default function AutoWatermarkPage() {
  const model = useAutoWatermark()
  const fileInputRef = useRef<HTMLInputElement>(null)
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

  async function handleImageFile(file: File) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = reject
      element.src = dataUrl
    })

    const maxSide = 1600
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(image, 0, 0, width, height)
    model.applyImage(canvas.toDataURL('image/png'), width, height, file.name)
  }

  return (
    <div className="watermark-page">
      <header className="wm-header">
        <div className="wm-source">
          <button className="btn-clear" onClick={model.pickFiles} disabled={model.running}>
            选择文件
          </button>
          <button className="btn-clear" onClick={model.pickFolder} disabled={model.running}>
            选择文件夹
          </button>
          {model.files.length > 0 && (
            <button className="status-link" onClick={model.clear} disabled={model.running}>
              清空
            </button>
          )}
          <span className="wm-source-count">
            {model.files.length > 0
              ? `${model.files.length} 个文件${model.folderPath ? ` · ${model.folderPath}` : ''}`
              : '未选择文件'}
          </span>
        </div>
      </header>

      <div className="wm-body">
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
                onClick={() =>
                  setPageNumber((prev) => Math.min(pdf?.numPages ?? 1, prev + 1))
                }
                disabled={!pdf || pageNumber >= (pdf?.numPages ?? 1)}
              >
                ›
              </button>
            </div>

            <div className="wm-pdf-zoom">
              <button
                className="btn-clear"
                onClick={() => setZoom((prev) => Math.max(10, prev - 25))}
              >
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
              <button
                className="btn-clear"
                onClick={() => setZoom((prev) => Math.min(400, prev + 25))}
              >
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
                      model.progress.total > 0
                        ? model.progress.done / model.progress.total
                        : 0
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
                      {item.ok
                        ? `${item.pages ?? 0} 页 · ${item.outputPath}`
                        : item.message}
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

        <section className="wm-settings">
          <div className="wm-block">
            <span className="rule-title">水印内容</span>
            <div className="segmented wm-mode-tabs">
              <button
                className={model.mode === 'text' ? 'is-active' : ''}
                onClick={() => model.setMode('text')}
              >
                文字水印
              </button>
              <button
                className={model.mode === 'image' ? 'is-active' : ''}
                onClick={() => model.setMode('image')}
              >
                图片 / Logo
              </button>
            </div>

            {model.mode === 'text' ? (
              <>
                <textarea
                  className="wm-text wm-textarea"
                  value={model.text}
                  onChange={(event) => model.setText(event.target.value)}
                  placeholder="输入水印文字"
                  rows={3}
                />
                <div className="wm-grid-2">
                  <label className="wm-field">
                    <span>字体</span>
                    <select
                      value={model.fontId}
                      onChange={(event) => model.setFontId(event.target.value)}
                    >
                      {WATERMARK_FONTS.map((font) => (
                        <option key={font.id} value={font.id}>
                          {font.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="wm-field">
                    <span>颜色</span>
                    <input
                      type="color"
                      value={model.color}
                      onChange={(event) => model.setColor(event.target.value)}
                    />
                  </label>
                </div>

                <Slider
                  label="字号"
                  value={model.fontSize}
                  min={10}
                  max={400}
                  step={1}
                  suffix=" pt"
                  presets={[12, 16, 20, 24, 28, 36, 48, 64, 72, 96, 120, 160, 200]}
                  onChange={model.setFontSize}
                />
              </>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void handleImageFile(file)
                    event.target.value = ''
                  }}
                />
                <div className="wm-image-pick">
                  <button
                    className="btn-clear"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    选择图片
                  </button>
                  <span className="wm-image-name">
                    {model.imageName || '支持 PNG / JPG / WebP'}
                  </span>
                </div>
                <Slider
                  label="宽度"
                  value={model.imageSize}
                  min={20}
                  max={400}
                  step={1}
                  suffix=" pt"
                  presets={[40, 60, 80, 100, 140, 180, 240, 300, 400]}
                  onChange={model.setImageSize}
                />
              </>
            )}

            <Slider
              label="透明度"
              value={model.opacity}
              min={5}
              max={100}
              step={1}
              suffix="%"
              presets={[10, 20, 30, 40, 50, 60, 80, 100]}
              onChange={model.setOpacity}
            />
            <Slider
              label="旋转角度"
              value={model.rotation}
              min={-180}
              max={180}
              step={1}
              suffix="°"
              presets={[-90, -45, 0, 15, 30, 45, 60, 90, 180]}
              onChange={model.setRotation}
            />
          </div>

          <div className="wm-block">
            <span className="rule-title">布局</span>
            <div className="wm-layout-row">
              <div className="segmented wm-layout-tabs">
                <button
                  className={model.layoutMode === 'center' ? 'is-active' : ''}
                  onClick={() => model.setLayoutMode('center')}
                >
                  居中
                </button>
              <button
                className={model.layoutMode === 'tile' ? 'is-active' : ''}
                onClick={() => model.setLayoutMode('tile')}
              >
                平铺
              </button>
                <button
                  className={model.layoutMode === 'custom' ? 'is-active' : ''}
                  onClick={() => model.setLayoutMode('custom')}
                >
                  自由位置
                </button>
              </div>
              {model.layoutMode === 'center' && (
                <select
                  className="wm-layout-position"
                  value={model.position}
                  onChange={(event) =>
                    model.setPosition(event.target.value as typeof model.position)
                  }
                >
                  {WATERMARK_POSITIONS.map((position) => (
                    <option key={position.id} value={position.id}>
                      {position.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {model.layoutMode === 'tile' && (
              <div className="wm-grid-2">
                <label className="wm-field">
                  <span>行数</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={model.rows}
                    onChange={(event) =>
                      model.setRows(Math.min(8, Math.max(1, Number(event.target.value))))
                    }
                  />
                </label>
                <label className="wm-field">
                  <span>列数</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={model.cols}
                    onChange={(event) =>
                      model.setCols(Math.min(8, Math.max(1, Number(event.target.value))))
                    }
                  />
                </label>
              </div>
            )}

            <div className="wm-field">
              <span>页面范围</span>
              <div className="segmented wm-range-tabs">
                {[
                  { id: 'all', label: '全部' },
                  { id: 'odd', label: '奇数页' },
                  { id: 'even', label: '偶数页' },
                  { id: 'custom', label: '自定义' },
                ].map((range) => (
                  <button
                    key={range.id}
                    className={model.pageRange === range.id ? 'is-active' : ''}
                    onClick={() =>
                      model.setPageRange(range.id as 'all' | 'odd' | 'even' | 'custom')
                    }
                  >
                    {range.label}
                  </button>
                ))}
              </div>
            </div>
            {model.pageRange === 'custom' && (
              <label className="wm-field">
                <span>页码</span>
                <input
                  value={model.customPages}
                  onChange={(event) => model.setCustomPages(event.target.value)}
                  placeholder="例如：1-3,5,8-10"
                />
              </label>
            )}
          </div>

          <div className="wm-block">
            <span className="rule-title">保存</span>
            <label className="wm-editable-row">
              <span>
                <strong>固化水印</strong>
                <small>图片写入页面，其他人无法按文本编辑；关闭时水印可被本工具再次识别和替换</small>
              </span>
              <input
                type="checkbox"
                checked={!model.editable}
                onChange={(event) => model.setEditable(!event.target.checked)}
              />
            </label>
            <div className="spec-rows">
              <div className="spec-row">
                <span className="spec-key">保存方式</span>
                <div className="segmented">
                  <button
                    className={model.outputMode === 'overwrite' ? 'is-active' : ''}
                    onClick={() => model.setOutputMode('overwrite')}
                  >
                    覆盖原文件
                  </button>
                  <button
                    className={model.outputMode === 'suffix' ? 'is-active' : ''}
                    onClick={() => model.setOutputMode('suffix')}
                  >
                    添加后缀
                  </button>
                </div>
              </div>
              <div
                className={`spec-row${model.outputMode === 'suffix' ? '' : ' is-muted'}`}
              >
                <span className="spec-key">后缀名</span>
                <input
                  className="suffix-input"
                  value={model.suffix}
                  onChange={(event) => model.setSuffix(event.target.value)}
                  disabled={model.outputMode !== 'suffix' || model.running}
                />
              </div>
              <button
                type="button"
                className={`spec-row spec-row-action${
                  model.outputMode === 'suffix' ? '' : ' is-muted'
                }`}
                onClick={model.pickOutputDir}
                disabled={model.outputMode !== 'suffix' || model.running}
              >
                <span className="spec-key">输出位置</span>
                <span className="folder-picker">
                  <span className="folder-path">
                    {model.outputDir || '默认：原文件目录'}
                  </span>
                  <span className="folder-pick-action">
                    <FolderIcon />
                    选择
                  </span>
                </span>
              </button>
            </div>
          </div>

          <div className="wm-hint">
            默认写入可编辑的水印标注，本工具可以再次识别、替换；勾选「固化水印」后会合并为
            页面图片，无法按文本编辑。原文件文字始终保留，可编辑复制；覆盖模式会先尝试恢复写权限。
          </div>
        </section>
      </div>
    </div>
  )
}
