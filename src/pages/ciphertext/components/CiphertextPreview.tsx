import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { CiphertextPreview as PreviewItem } from '../../../shared/types'
import './CiphertextPreview.css'

interface PreviewProps {
  items: PreviewItem[]
  issues: Record<string, string>
  running: boolean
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

interface PreviewDrag {
  filePath: string
  page: number
  start: number
  startY: number
  end: number
  endY: number
  width: number
  height: number
  adjustColumn: boolean
}

export default function CiphertextPreview({
  items,
  issues,
  running,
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
  const [drag, setDrag] = useState<PreviewDrag | null>(null)
  const dragRef = useRef<PreviewDrag | null>(null)
  if (!items.length) return null
  return (
    <fieldset className="cipher-preview" disabled={running}>
      <div className="cipher-preview-head">
        <span>遮盖预览</span>
        <span className="cipher-preview-hint">拖动补画矩形 · 标准报告按住 Shift 拖动调整列宽</span>
      </div>
      {items.map((item) => (
        <div key={item.filePath} className="cipher-preview-file" data-file-path={item.filePath}>
          <span className="cipher-preview-name" title={item.filePath}>
            {item.filePath.split(/[\\/]/).pop()}
          </span>
          <div className="cipher-preview-nav">
            <button aria-label="上一页" title="上一页" disabled={(pageCursors[item.filePath] ?? 1) <= 1}
              onClick={() => void onViewPage(item.filePath, (pageCursors[item.filePath] ?? 1) - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              第 {pageCursors[item.filePath] ?? 1} / {totalPages[item.filePath] ?? '?'} 页
            </span>
            <button aria-label="下一页" title="下一页" disabled={(pageCursors[item.filePath] ?? 1) >= totalPages[item.filePath]}
              onClick={() => void onViewPage(item.filePath, (pageCursors[item.filePath] ?? 1) + 1)}
            >
              <ChevronRight size={15} />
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
          {(!analyses[item.filePath]?.standard || forceStandardModes[item.filePath]) && (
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
              {manualModes[item.filePath] ? '恢复自动遮盖' : '改用仅手动遮盖'}
            </button>
          )}
          <div className="cipher-preview-grid">
            {item.pages.map((page) => (
              <figure key={page.page} className="cipher-preview-page" data-page={page.page}>
                <div
                  className="cipher-preview-canvas"
                  onPointerDown={(event) => {
                    if (running || event.button !== 0) return
                    const rect = event.currentTarget.getBoundingClientRect()
                    const x = event.clientX - rect.left
                    const y = event.clientY - rect.top
                    const next: PreviewDrag = {
                      filePath: item.filePath,
                      page: page.page,
                      start: x,
                      startY: y,
                      end: x,
                      endY: y,
                      width: rect.width,
                      height: rect.height,
                      adjustColumn: event.shiftKey && Boolean(analyses[item.filePath]?.standard && !manualModes[item.filePath]),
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
                      running || !current ||
                      current.filePath !== item.filePath ||
                      current.page !== page.page
                    ) {
                      return
                    }
                    const rect = event.currentTarget.getBoundingClientRect()
                    const end = Math.max(0, Math.min(rect.width, event.clientX - rect.left))
                    const endY = Math.max(0, Math.min(rect.height, event.clientY - rect.top))
                    const left = Math.min(current.start, end)
                    const right = Math.max(current.start, end)
                    const top = Math.min(current.startY, endY)
                    const bottom = Math.max(current.startY, endY)
                    if (current.adjustColumn && right - left > 6) {
                      onSetManualRange(
                        item.filePath,
                        page.page,
                        (left / rect.width) * page.width,
                        (right / rect.width) * page.width,
                      )
                    } else if (!current.adjustColumn && right - left > 6 && bottom - top > 6) {
                      onAddRect(item.filePath, page.page, {
                        x0: (left / rect.width) * page.width,
                        y0: (top / rect.height) * page.height,
                        x1: (right / rect.width) * page.width,
                        y1: (bottom / rect.height) * page.height,
                      })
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
                    width={page.width}
                    height={page.height}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                  />
                  {drag &&
                    drag.filePath === item.filePath &&
                    drag.page === page.page && (
                      <span
                        className="cipher-preview-selection"
                        style={{
                          left: `${(Math.min(drag.start, drag.end) / drag.width) * 100}%`,
                          top: drag.adjustColumn ? 0 : `${(Math.min(drag.startY, drag.endY) / drag.height) * 100}%`,
                          width: `${(Math.abs(drag.end - drag.start) / drag.width) * 100}%`,
                          height: drag.adjustColumn ? '100%' : `${(Math.abs(drag.endY - drag.startY) / drag.height) * 100}%`,
                        }}
                      />
                    )}

                </div>
                <figcaption>第 {page.page} 页 {issues[`${item.filePath}:${page.page}`]}</figcaption>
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
                    />
                    技术要求列宽设为模板
                  </label>
                )}
                {(!analyses[item.filePath]?.standard || manualModes[item.filePath] ||
                  Boolean(manualRects[`${item.filePath}:${page.page}`]?.length) ||
                  rectTemplates[item.filePath] === page.page) && (
                  <>
                    <label className="cipher-preview-template">
                      <input
                        type="radio"
                        name={`rect-template-${item.filePath}`}
                        checked={rectTemplates[item.filePath] === page.page}
                        onChange={() => onSetRectTemplate(item.filePath, page.page)}
                        disabled={running || !manualRects[`${item.filePath}:${page.page}`]?.length}
                      />
                      矩形遮盖设为模板
                    </label>
                    <button className="cipher-link" onClick={() => onClearPage(item.filePath, page.page)}>
                      清除此页遮盖
                    </button>
                    {rectTemplates[item.filePath] === page.page && (
                      <button className="cipher-link" onClick={() => onSetRectTemplate(item.filePath, 0)}>取消矩形模板</button>
                    )}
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
            aria-label="预览页码"
            min={1}
            max={totalPages[item.filePath] ?? 1}
            value={pageCursors[item.filePath] ?? 1}
            onChange={(event) =>
              void onViewPage(item.filePath, Number(event.target.value))
            }
          />
        </div>
      ))}
    </fieldset>
  )
}
