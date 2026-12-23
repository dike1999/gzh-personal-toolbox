import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import type { DiffItem, DiffType } from '../types'
import type { FileCompareModel } from '../useFileCompare'
import CompareDiffContent from './CompareDiffContent'
import './CompareDiffPanel.css'

const TYPE_CLASS: Record<DiffType, string> = {
  漏填: 'missing',
  多填: 'extra',
  文字不符: 'text',
  空格符号不符: 'symbol',
  勾选不符: 'checkbox',
}

function orderOf(model: FileCompareModel, item: DiffItem): number {
  const index = model.result?.diffs.findIndex((diff) => diff.id === item.id) ?? -1
  return index + 1
}

export default function CompareDiffPanel({ model }: { model: FileCompareModel }) {
  const [collapsed, setCollapsed] = useState(false)
  const result = model.result
  if (!result) return null
  const total = result.diffs.length
  const visible = model.visibleDiffs

  return (
    <section className={`cmp-diff-panel${collapsed ? ' is-collapsed' : ''}`} aria-label="差异清单">
      <header className="cmp-diff-head">
        <div className="cmp-diff-title">
          <strong>差异清单</strong>
          <span className="cmp-diff-summary">共 {total} 项</span>
          <span className="cmp-diff-stat is-filled">填写内容 {model.filledCount}</span>
          <span className="cmp-diff-stat">表单固定 {model.fixedCount}</span>
          {model.highlightedCount > 0 && (
            <span className="cmp-diff-stat is-highlight">标黄重点 {model.highlightedCount}</span>
          )}
          {result.ocrRegions > 0 && (
            <span
              className="cmp-diff-note"
              title="图片字段由本地 OCR 识别，英文空格与标点可能存在识别误差；双边均为图片识别的字段忽略纯空格差异，其余差异请对照原图复核"
            >
              本地 OCR {result.ocrRegions} 行
              {model.ocrCount > 0
                ? ` · 图片识别 ${model.ocrCount} 项（待复核 ${model.pendingOcrCount}）`
                : ''}
              （双边图片字段忽略纯空格）
            </span>
          )}
        </div>
        <div className="cmp-diff-tools">
          <div className="segmented cmp-diff-filter" role="group" aria-label="差异筛选">
            <button
              className={model.filter === 'all' ? 'is-active' : ''}
              aria-pressed={model.filter === 'all'}
              onClick={() => model.setFilter('all')}
            >
              全部 {total}
            </button>
            <button
              className={model.filter === 'filled' ? 'is-active' : ''}
              aria-pressed={model.filter === 'filled'}
              onClick={() => model.setFilter('filled')}
            >
              填写内容 {model.filledCount}
            </button>
            <button
              className={model.filter === 'fixed' ? 'is-active' : ''}
              aria-pressed={model.filter === 'fixed'}
              onClick={() => model.setFilter('fixed')}
            >
              表单固定 {model.fixedCount}
            </button>
            <button
              className={model.filter === 'exact' ? 'is-active' : ''}
              aria-pressed={model.filter === 'exact'}
              title="仅看不涉及图片 OCR 的差异"
              onClick={() => model.setFilter('exact')}
            >
              精确文本 {model.exactCount}
            </button>
            {model.ocrCount > 0 && (
              <button
                className={model.filter === 'pending' ? 'is-active' : ''}
                aria-pressed={model.filter === 'pending'}
                title="仅看尚未标记已核对的图片识别差异"
                onClick={() => model.setFilter('pending')}
              >
                待复核 {model.pendingOcrCount}
              </button>
            )}
          </div>
          <button
            className="cmp-collapse-btn"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
      </header>

      {!collapsed && (
        <div className="cmp-diff-scroll">
          <table className="cmp-diff-table">
            <thead>
              <tr>
                <th className="cmp-col-index">#</th>
                <th className="cmp-col-loc">字段位置</th>
                <th className="cmp-col-type">差异类型</th>
                <th className="cmp-col-priority">优先级</th>
                <th className="cmp-col-content">文件 A 内容</th>
                <th className="cmp-col-content">文件 B 内容</th>
                <th className="cmp-col-reason">疑似原因</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr className="cmp-diff-empty-row">
                  <td colSpan={7}>
                    {total === 0
                      ? '内容一致，未发现差异项'
                      : model.filter === 'pending' && model.pendingOcrCount === 0
                        ? '图片识别差异已全部核对'
                        : '当前筛选条件下没有差异项'}
                  </td>
                </tr>
              ) : (
                visible.map((item) => {
                  const active = item.id === model.selectedId
                  const reviewed = item.hasOcr && model.reviewedIds.has(item.id)
                  return (
                    <tr
                      key={item.id}
                      tabIndex={0}
                      aria-selected={active}
                      className={`cmp-diff-row${active ? ' is-active' : ''}${item.isFilled ? ' is-filled' : ''}${reviewed ? ' is-reviewed' : ''}`}
                      onClick={() => model.selectDiff(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          model.selectDiff(item.id)
                        }
                      }}
                    >
                      <td className="cmp-col-index">{orderOf(model, item)}</td>
                      <td className="cmp-col-loc">
                        <span className="cmp-loc-text">{item.location}</span>
                        {item.highlighted && <span className="cmp-badge is-highlight">标黄重点</span>}
                      </td>
                      <td className="cmp-col-type">
                        <span className={`cmp-type is-${TYPE_CLASS[item.type]}`}>{item.type}</span>
                      </td>
                      <td className="cmp-col-priority">
                        <span className={`cmp-priority${item.isFilled ? ' is-filled' : ''}`}>
                          {item.isFilled ? '填写内容' : '表单固定'}
                        </span>
                        {item.hasOcr && (
                          <div className="cmp-ocr-actions">
                            <span
                              className="cmp-badge is-ocr"
                              title="差异涉及图片文字 OCR 识别结果，可能为识别误差，建议对照原图确认"
                            >
                              含图片识别
                            </span>
                            <button
                              type="button"
                              className={`cmp-review-btn${reviewed ? ' is-done' : ''}`}
                              aria-pressed={reviewed}
                              aria-label={reviewed ? '恢复为待复核' : '标记为已核对'}
                              title={reviewed ? '已核对，点击恢复为待复核' : '对照原图确认后标记为已核对'}
                              onClick={(event) => {
                                event.stopPropagation()
                                model.toggleReviewed(item.id)
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              {reviewed && <Check size={11} />}
                              {reviewed ? '已核对' : '核对'}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="cmp-col-content">
                        <div className="cmp-cell-text">
                          <CompareDiffContent spans={item.aSpans} empty="（空）" />
                        </div>
                      </td>
                      <td className="cmp-col-content">
                        <div className="cmp-cell-text">
                          <CompareDiffContent spans={item.bSpans} empty="（空）" />
                        </div>
                      </td>
                      <td className="cmp-col-reason">{item.reason}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
