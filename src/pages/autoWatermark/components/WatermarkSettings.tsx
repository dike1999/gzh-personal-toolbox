import { useRef } from 'react'
import './WatermarkSettings.css'
import { FolderIcon } from '../../../components/icons'
import {
  WATERMARK_FONTS,
  WATERMARK_POSITIONS,
} from '../useAutoWatermark'
import type { AutoWatermarkModel } from '../useAutoWatermark'
import WatermarkSlider from './WatermarkSlider'
import ParameterPresets from '../../../components/ParameterPresets'
import type { WatermarkPreset } from '../useAutoWatermark'

interface WatermarkSettingsProps {
  model: AutoWatermarkModel
}

export default function WatermarkSettings({ model }: WatermarkSettingsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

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
    <section className="wm-settings">
      <ParameterPresets<WatermarkPreset>
        storageKey="toolbox.presets.auto-watermark"
        value={{
          mode: model.mode, text: model.text, fontId: model.fontId, fontSize: model.fontSize,
          opacity: model.opacity, rotation: model.rotation, color: model.color, imageSize: model.imageSize,
          layoutMode: model.layoutMode, position: model.position, xPct: model.xPct, yPct: model.yPct,
          rows: model.rows, cols: model.cols, pageRange: model.pageRange, customPages: model.customPages,
          editable: model.editable, outputMode: model.outputMode, suffix: model.suffix, outputDir: model.outputDir,
        }}
        onApply={model.applyPreset}
        disabled={model.running}
        label="水印参数预设"
      />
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

            <WatermarkSlider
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
              <button className="btn-clear" onClick={() => fileInputRef.current?.click()}>
                选择图片
              </button>
              <span className="wm-image-name">
                {model.imageName || '支持 PNG / JPG / WebP'}
              </span>
            </div>
            <WatermarkSlider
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

        <WatermarkSlider
          label="透明度"
          value={model.opacity}
          min={5}
          max={100}
          step={1}
          suffix="%"
          presets={[10, 20, 30, 40, 50, 60, 80, 100]}
          onChange={model.setOpacity}
        />
        <WatermarkSlider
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
          <div className={`spec-row${model.outputMode === 'suffix' ? '' : ' is-muted'}`}>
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
        默认写入可编辑的水印标注，本工具可以再次识别、替换；勾选「固化水印」后会合并为页面图片，
        无法按文本编辑。原文件文字始终保留，可编辑复制；覆盖模式会先尝试恢复写权限。
      </div>
    </section>
  )
}
