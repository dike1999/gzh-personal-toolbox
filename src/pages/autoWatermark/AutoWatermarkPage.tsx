import { useRef } from 'react'
import './AutoWatermarkPage.css'
import {
  useAutoWatermark,
  WATERMARK_FONTS,
  WATERMARK_POSITIONS,
} from './useAutoWatermark'

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix: string
  onChange: (value: number) => void
}) {
  return (
    <div className="wm-slider">
      <div className="wm-slider-head">
        <span>{label}</span>
        <span className="wm-slider-value">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}

export default function AutoWatermarkPage() {
  const model = useAutoWatermark()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)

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
  } else if (model.layoutMode === 'position') {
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
                <input
                  className="wm-text"
                  value={model.text}
                  onChange={(event) => model.setText(event.target.value)}
                  placeholder="输入水印文字"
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
                  max={120}
                  step={1}
                  suffix=" pt"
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
              onChange={model.setOpacity}
            />
            <Slider
              label="旋转角度"
              value={model.rotation}
              min={-180}
              max={180}
              step={1}
              suffix="°"
              onChange={model.setRotation}
            />
          </div>

          <div className="wm-block">
            <span className="rule-title">布局</span>
            <div className="segmented wm-layout-tabs">
              <button
                className={model.layoutMode === 'center' ? 'is-active' : ''}
                onClick={() => model.setLayoutMode('center')}
              >
                居中
              </button>
              <button
                className={model.layoutMode === 'position' ? 'is-active' : ''}
                onClick={() => model.setLayoutMode('position')}
              >
                九宫格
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

            {model.layoutMode === 'position' && (
              <label className="wm-field">
                <span>位置</span>
                <select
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
              </label>
            )}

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
                ].map((range) => (
                  <button
                    key={range.id}
                    className={model.pageRange === range.id ? 'is-active' : ''}
                    onClick={() =>
                      model.setPageRange(range.id as 'all' | 'odd' | 'even')
                    }
                  >
                    {range.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="wm-block">
            <span className="rule-title">保存</span>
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
                <span className="folder-path">
                  {model.outputDir || '默认：原文件目录'}
                </span>
              </button>
            </div>
          </div>

          <div className="wm-hint">
            水印以图片形式写入页面内容，不会变成可编辑文字；原文件文字仍可编辑复制。
            覆盖模式会先尝试恢复文件写权限。
          </div>
        </section>

        <section className="wm-preview">
          <div className="wm-preview-tools">
            <span>拖拽水印调整位置 · 滚轮或按钮缩放</span>
            <div>
              <button className="btn-clear" onClick={() => model.adjustSize(-4)}>
                缩小
              </button>
              <button className="btn-clear" onClick={() => model.adjustSize(4)}>
                放大
              </button>
            </div>
          </div>

          <div className="wm-preview-stage">
            <div
              ref={pageRef}
              className="wm-page"
              onWheel={(event) => {
                event.preventDefault()
                model.adjustSize(event.deltaY < 0 ? 4 : -4)
              }}
            >
              {model.preview ? (
                watermarkPoints.map((point, index) => (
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
                      transform: `translate(-50%, -50%) rotate(${model.rotation}deg)`,
                    }}
                    onPointerDown={handleWatermarkPointerDown}
                    alt="水印预览"
                  />
                ))
              ) : (
                <span className="wm-preview-empty">输入水印内容后预览</span>
              )}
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
                <li key={file.path}>
                  <span className="wm-file-name" title={file.path}>
                    {file.relativePath || file.name}
                  </span>
                  <button
                    className="file-item-remove"
                    onClick={() => model.removeFile(file.path)}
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
      </div>
    </div>
  )
}
