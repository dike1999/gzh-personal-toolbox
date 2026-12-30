import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { isFixedSymbolDiff, isUnconfirmedCheckbox } from '../lib/report'
import type { DiffItem, DiffType } from '../types'
import type { FileCompareModel } from '../useFileCompare'
import CompareDiffContent from './CompareDiffContent'
import './CompareDiffPanel.css'
import './CompareDiffRows.css'

const TYPE_CLASS: Record<DiffType, string> = {
  漏填: 'missing',
  多填: 'extra',
  文字不符: 'text',
  空格符号不符: 'symbol',
  勾选不符: 'checkbox',
}

function orderOf(model: FileCompareModel, item: DiffItem): number {
  const index = model.reportedDiffs.findIndex((diff) => diff.id === item.id)
  return index + 1
}

export default function CompareDiffPanel({ model }: { model: FileCompareModel }) {
  const [collapsed, setCollapsed] = useState(false)
  const result = model.result
  if (!result) return null
  const total = model.reportedDiffs.length
  const visible = model.visibleDiffs

  return (
    <section className={`cmp-diff-panel${collapsed ? ' is-collapsed' : ''}`} aria-label="差异清单">
      <header className="cmp-diff-head">
        <div className="cmp-diff-title">
          <strong title="快捷键：J/K 或 Alt+↑/↓ 切换上下条差异">差异清单</strong>
          <span className="cmp-diff-stat is-filled" title="填写内容：浅蓝底行">填写内容 {model.filledCount}</span>
          <span className="cmp-diff-stat is-fixed" title="表单固定：浅灰底行">表单固定 {model.fixedCount}</span>
          {model.highlightedCount > 0 && (
            <span className="cmp-diff-stat is-highlight">标黄重点 {model.highlightedCount}</span>
          )}
          {model.suppressedCount > 0 && (
            <>
              <span className="cmp-diff-stat is-ignored">已隐藏 {model.suppressedCount} 项符号差异</span>
              <button
                type="button"
                className="cmp-reveal-btn"
                onClick={() => model.setRevealSuppressed(!model.revealSuppressed)}
              >
                {model.revealSuppressed ? '收起已隐藏' : '查看已隐藏'}
              </button>
            </>
          )}
          {model.uncertainMatchCount > 0 && (
            <span className="cmp-diff-note" title="字段或勾选框无法可靠配对，建议对照原页">匹配待确认 {model.uncertainMatchCount}</span>
          )}
          {result.ocrRegions > 0 && (
            <span
              className="cmp-diff-note"
              title={`本地 OCR 识别 ${result.ocrRegions} 行图片文字；图片识别差异 ${model.ocrCount} 项，其中待复核 ${model.pendingOcrCount} 项；双边均为图片识别的字段忽略纯空格差异`}
            >
              OCR {result.ocrRegions}{model.lowConfidenceCount ? ` · 低置信度 ${model.lowConfidenceCount}` : ''}
            </span>
          )}
        </div>
        <div className="cmp-diff-tools">
          {model.fixedSymbolCount > 0 && (
            <div className="cmp-suppress-group">
              <button
                type="button"
                className={`cmp-suppress-toggle${model.suppressFixedSymbolDiffs ? ' is-active' : ''}`}
                aria-pressed={model.suppressFixedSymbolDiffs}
                title="开启后，表单固定内容中的空格/符号差异不列入差异清单，也不在页面标记"
                onClick={() => model.setSuppressFixedSymbolDiffs(!model.suppressFixedSymbolDiffs)}
              >
                <span className="cmp-suppress-dot" aria-hidden="true" />
                <span>忽略固定空格/符号差异</span>
                <em>{model.fixedSymbolCount}</em>
                <span className="cmp-suppress-state">
                  {model.suppressFixedSymbolDiffs ? '已开启' : '未开启'}
                </span>
              </button>
              <button
                type="button"
                className={`cmp-scope-toggle${model.suppressScope === 'session' ? ' is-session' : ''}`}
                aria-pressed={model.suppressScope === 'remember'}
                title={
                  model.suppressScope === 'remember'
                    ? '当前会记住选择；点击改为仅本次生效'
                    : '当前仅本次生效；点击改为记住'
                }
                onClick={() => model.setSuppressScope(model.suppressScope === 'remember' ? 'session' : 'remember')}
              >
                {model.suppressScope === 'remember' ? '记住' : '仅本次'}
              </button>
            </div>
          )}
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
            {model.uncertainMatchCount > 0 && (
              <button
                className={model.filter === 'uncertain' ? 'is-active' : ''}
                aria-pressed={model.filter === 'uncertain'}
                title="仅看字段候选位置接近、需要人工确认的差异"
                onClick={() => model.setFilter('uncertain')}
              >
                匹配待确认 {model.uncertainMatchCount}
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
                <th className="cmp-col-meta">字段与差异</th>
                <th className="cmp-col-compare">内容对比</th>
                <th className="cmp-col-reason">疑似原因</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr className="cmp-diff-empty-row">
                  <td colSpan={4}>
                    {total === 0
                      ? model.suppressedCount > 0
                        ? `已按设置隐藏 ${model.suppressedCount} 项表单固定空格/符号差异`
                        : '内容一致，未发现差异项'
                      : model.filter === 'pending' && model.pendingOcrCount === 0
                        ? '图片识别差异已全部核对'
                        : model.filter === 'uncertain' && model.uncertainMatchCount === 0
                          ? '没有需要确认的字段匹配'
                        : '当前筛选条件下没有差异项'}
                  </td>
                </tr>
              ) : (
                visible.map((item) => {
                  const active = item.id === model.selectedId
                  const reviewed = item.hasOcr && model.reviewedIds.has(item.id)
                  const suppressed = model.suppressFixedSymbolDiffs && model.revealSuppressed && isFixedSymbolDiff(item)
                  return (
                    <tr
                      key={item.id}
                      tabIndex={0}
                      aria-selected={active}
                      className={`cmp-diff-row${active ? ' is-active' : ''}${item.isFilled ? ' is-filled' : ' is-fixed'}${reviewed ? ' is-reviewed' : ''}${suppressed ? ' is-suppressed' : ''}`}
                      onClick={() => model.selectDiff(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          model.selectDiff(item.id)
                        }
                      }}
                    >
                      <td className="cmp-col-index">{orderOf(model, item)}</td>
                      <td className="cmp-col-meta">
                        <span className="cmp-loc-text" title={item.location}>{item.location}</span>
                        <div className="cmp-meta-row">
                          <span className={`cmp-type is-${TYPE_CLASS[item.type]}`}>{isUnconfirmedCheckbox(item) ? '勾选待确认' : item.type}</span>
                          <span className={`cmp-priority${item.isFilled ? ' is-filled' : ' is-fixed'}`}>
                            {item.isFilled ? '填写内容' : '表单固定'}
                          </span>
                        </div>
                        <div className="cmp-meta-row cmp-meta-actions">
                          <button
                            type="button"
                            className={`cmp-role-btn${model.roleOverrides.has(item.id) ? ' is-overridden' : ''}`}
                            title={item.isFilled ? '人工校正为表单固定' : '人工校正为填写内容'}
                            onClick={(event) => {
                              event.stopPropagation()
                              model.toggleRole(item.id)
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            {item.isFilled ? '改为固定' : '改为填写'}
                          </button>
                          {item.highlighted && (
                            <span className="cmp-badge is-highlight" title="标黄重点">重点</span>
                          )}
                          {suppressed && <span className="cmp-badge is-suppressed">已隐藏</span>}
                          {item.hasOcr && (
                            <>
                              <span
                                className="cmp-badge is-ocr"
                                title="差异涉及图片文字 OCR 识别结果，可能为识别误差，建议对照原图确认"
                              >
                                OCR
                              </span>
                              {item.lowConfidence && <span className="cmp-badge is-ocr-low" title="OCR 置信度偏低，建议优先对照原图复核">低置信度</span>}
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
                            </>
                          )}
                          {item.matchUncertain && <span className="cmp-badge is-match-uncertain" title="无法可靠配对，建议对照原页">匹配待确认</span>}
                        </div>
                      </td>
                      <td className="cmp-col-compare">
                        <CompareDiffContent aSpans={item.aSpans} bSpans={item.bSpans} empty="（空）" />
                      </td>
                      <td className="cmp-col-reason" title={item.reason}>
                        <span className="cmp-reason-text">{item.reason}</span>
                      </td>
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
