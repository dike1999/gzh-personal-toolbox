import { useRef, useState } from 'react'
import type { CiphertextPreview as PreviewItem } from '../../../shared/types'
import './CiphertextPreview.css'

interface PreviewProps {
  items: PreviewItem[]
  overrides: Record<string, boolean>
  onToggleKeep: (filePath: string, page: number) => void
  templatePages: Record<string, number>
  manualRanges: Record<string, { x0: number; x1: number }>
  manualRects: Record<string, Array<{ x0: number; y0: number; x1: number; y1: number }>>
  rectTemplates: Record<string, number>
  manualModes: Record<string, boolean>
  forceStandardModes: Record<string, boolean>
  analyses: Record<string, { kind: 'text' | 'ocr'; standard: boolean }>
  pageCursors: Record<string, number>
  totalPages: Record<string, number>
  onSetTemplate: (filePath: string, page: number) => void
  onSetManualRange: (filePath: string, page: number, x0: number, x1: number) => void
  onAddRect: (
    filePath: string,
    page: number,
    rect: { x0: number; y0: number; x1: number; y1: number },
  ) => void
  onClearPage: (filePath: string, page: number) => void
  onSetRectTemplate: (filePath: string, page: number) => void
  onToggleManualMode: (filePath: string) => void
  onToggleForceStandard: (filePath: string) => void
  onViewPage: (filePath: string, page: number) => Promise<void>
}

export default function CiphertextPreview({
  items,
  overrides,
  onToggleKeep,
  templatePages,
  manualRanges,
  manualRects,
  rectTemplates,
  manualModes,
  forceStandardModes,
  analyses,
  pageCursors,
  totalPages,
  onSetTemplate,
  onSetManualRange,
  onAddRect,
  onClearPage,
  onSetRectTemplate,
  onToggleManualMode,
  onToggleForceStandard,
  onViewPage,
}: PreviewProps) {
  const [drag, setDrag] = useState<{
    filePath: string
    page: number
    start: number
    startY: number
    end: number
    endY: number
    width: number
    height: number
  } | null>(null)
  const dragRef = useRef<{
    filePath: string
    page: number
    start: number
    startY: number
    end: number
    endY: number
    width: number
    height: number
  } | null>(null)
  if (!items.length) return null
  return (
    <section className="cipher-preview">
      <div className="cipher-preview-head">
        <span>遮盖预览</span>
        <span className="cipher-preview-hint">蓝色区域为计划遮盖范围，确认后再开始处理</span>
      </div>
      {items.map((item) => (
        <div key={item.filePath} className="cipher-preview-file">
          <span className="cipher-preview-name" title={item.filePath}>
            {item.filePath.split(/[\\/]/).pop()}
          </span>
          <div className="cipher-preview-nav">
            <button
              onClick={() => void onViewPage(item.filePath, (pageCursors[item.filePath] ?? 1) - 1)}
            >
              ‹
            </button>
            <span>
              第 {pageCursors[item.filePath] ?? 1} / {totalPages[item.filePath] ?? '?'} 页
            </span>
            <button
              onClick={() => void onViewPage(item.filePath, (pageCursors[item.filePath] ?? 1) + 1)}
            >
              ›
            </button>
          </div>
          {analyses[item.filePath]?.standard && (
            <button
              className="cipher-link"
              onClick={() => onSetTemplate(item.filePath, 0)}
            >
              不使用模板
            </button>
          )}
          {!analyses[item.filePath]?.standard && (
            <button
              className="cipher-link"
              onClick={() => onToggleForceStandard(item.filePath)}
            >
              {forceStandardModes[item.filePath] ? '恢复非标准版' : '切换为标准版'}
            </button>
          )}
          {analyses[item.filePath]?.standard && (
            <button
              className="cipher-link"
              onClick={() => onToggleManualMode(item.filePath)}
            >
              {manualModes[item.filePath] ? '恢复标准按列' : '改用手动画布'}
            </button>
          )}
          <div className="cipher-preview-grid">
            {item.pages.map((page) => (
              <figure key={page.page} className="cipher-preview-page">
                <div
                  className="cipher-preview-canvas"
                  onPointerDown={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    const x = event.clientX - rect.left
                    const y = event.clientY - rect.top
                    const next = {
                      filePath: item.filePath,
                      page: page.page,
                      start: x,
                      startY: y,
                      end: x,
                      endY: y,
                      width: rect.width,
                      height: rect.height,
                    }
                    dragRef.current = next
                    setDrag(next)
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                  onPointerMove={(event) => {
                    if (
                      !drag ||
                      drag.filePath !== item.filePath ||
                      drag.page !== page.page
                    ) {
                      return
                    }
                    const rect = event.currentTarget.getBoundingClientRect()
                    const next = {
                      ...drag,
                      end: event.clientX - rect.left,
                      endY: event.clientY - rect.top,
                    }
                    dragRef.current = next
                    setDrag(next)
                  }}
                  onPointerUp={(event) => {
                    const current = dragRef.current
                    if (
                      !current ||
                      current.filePath !== item.filePath ||
                      current.page !== page.page
                    ) {
                      return
                    }
                    const rect = event.currentTarget.getBoundingClientRect()
                    const end = event.clientX - rect.left
                    const endY = event.clientY - rect.top
                    const left = Math.min(current.start, end)
                    const right = Math.max(current.start, end)
                    const top = Math.min(current.startY, endY)
                    const bottom = Math.max(current.startY, endY)
                    if (
                      !(analyses[item.filePath]?.standard && !manualModes[item.filePath]) &&
                      right - left > 6 &&
                      bottom - top > 6
                    ) {
                      onAddRect(item.filePath, page.page, {
                        x0: (left / rect.width) * page.width,
                        y0: (top / rect.height) * page.height,
                        x1: (right / rect.width) * page.width,
                        y1: (bottom / rect.height) * page.height,
                      })
                    } else if (
                      analyses[item.filePath]?.standard && !manualModes[item.filePath] &&
                      right - left > 6
                    ) {
                      onSetManualRange(
                        item.filePath,
                        page.page,
                        (left / rect.width) * page.width,
                        (right / rect.width) * page.width,
                      )
                    } else if (!(analyses[item.filePath]?.standard && !manualModes[item.filePath])) {
                      onClearPage(item.filePath, page.page)
                    }
                    dragRef.current = null
                    setDrag(null)
                  }}
                  onPointerCancel={() => {
                    dragRef.current = null
                    setDrag(null)
                  }}
                >
                  <img
                    src={page.dataUrl}
                    alt={`第 ${page.page} 页预览`}
                    draggable={false}
                  />
                  {drag &&
                    drag.filePath === item.filePath &&
                    drag.page === page.page && (
                      <span
                        className="cipher-preview-selection"
                        style={{
                          left: `${(Math.min(drag.start, drag.end) / drag.width) * 100}%`,
                          top: `${(Math.min(drag.startY, drag.endY) / drag.height) * 100}%`,
                          width: `${(Math.abs(drag.end - drag.start) / drag.width) * 100}%`,
                          height: `${(Math.abs(drag.endY - drag.startY) / drag.height) * 100}%`,
                        }}
                      />
                    )}
                  {(manualRects[`${item.filePath}:${page.page}`] ?? []).map(
                    (rect, index) => (
                      <span
                        key={index}
                        className="cipher-preview-rect"
                        style={{
                          left: `${(rect.x0 / page.width) * 100}%`,
                          top: `${(rect.y0 / page.height) * 100}%`,
                          width: `${((rect.x1 - rect.x0) / page.width) * 100}%`,
                          height: `${((rect.y1 - rect.y0) / page.height) * 100}%`,
                        }}
                      />
                    ),
                  )}
                </div>
                <figcaption>第 {page.page} 页</figcaption>
                {manualRanges[`${item.filePath}:${page.page}`] && (
                  <span className="cipher-preview-manual">
                    手动列宽 {Math.round(manualRanges[`${item.filePath}:${page.page}`].x0)}–{Math.round(manualRanges[`${item.filePath}:${page.page}`].x1)}pt
                  </span>
                )}
                {analyses[item.filePath]?.standard && !manualModes[item.filePath] && (
                  <label className="cipher-preview-template">
                    <input
                      type="radio"
                      name={`template-${item.filePath}`}
                      checked={templatePages[item.filePath] === page.page}
                      onChange={() => onSetTemplate(item.filePath, page.page)}
                      onClick={() => onSetTemplate(item.filePath, page.page)}
                    />
                    技术要求列宽设为模板
                  </label>
                )}
                {!(analyses[item.filePath]?.standard && !manualModes[item.filePath]) && (
                  <>
                    <label className="cipher-preview-template">
                      <input
                        type="radio"
                        name={`rect-template-${item.filePath}`}
                        checked={rectTemplates[item.filePath] === page.page}
                        onChange={() => onSetRectTemplate(item.filePath, page.page)}
                        onClick={() => onSetRectTemplate(item.filePath, page.page)}
                      />
                      矩形遮盖设为模板
                    </label>
                  </>
                )}
                <button
                  className="cipher-link"
                  onClick={() => onToggleKeep(item.filePath, page.page)}
                >
                  {overrides[`${item.filePath}:${page.page}`] ? '恢复自动' : '保留此页'}
                </button>
              </figure>
            ))}
          </div>
          <input
            className="cipher-preview-scroll"
            type="range"
            min={1}
            max={totalPages[item.filePath] ?? 1}
            value={pageCursors[item.filePath] ?? 1}
            onChange={(event) =>
              void onViewPage(item.filePath, Number(event.target.value))
            }
          />
        </div>
      ))}
    </section>
  )
}
