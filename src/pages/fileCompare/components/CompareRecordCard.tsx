import { Check, Trash2 } from 'lucide-react'
import type { CompareIdentityFields, FieldSourceMode } from '../types'
import {
  chosenVersion,
  formatVersionTime,
  resolveComboIdentity,
  summarizeVersion,
  type CompareComboRecord,
} from '../lib/records'
import type { CompareRecordsModel } from '../useCompareRecords'
import './CompareRecordCard.css'

const FIELD_ITEMS: Array<{ key: keyof CompareIdentityFields; label: string; placeholder: string }> = [
  { key: 'date', label: '日期', placeholder: '未识别' },
  { key: 'verifyCode', label: '校验码', placeholder: '未识别' },
  { key: 'certNo', label: '注册证号', placeholder: '留空' },
  { key: 'productName', label: '产品名称', placeholder: '未识别' },
]

const SOURCE_OPTIONS: Array<{ value: FieldSourceMode; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'a', label: '文件 A' },
  { value: 'b', label: '文件 B' },
  { value: 'manual', label: '手动' },
]

export default function CompareRecordCard({
  combo,
  seq,
  records,
}: {
  combo: CompareComboRecord
  seq: number
  records: CompareRecordsModel
}) {
  const chosen = chosenVersion(combo)
  const resolved = resolveComboIdentity(combo)
  const fields = resolved.fields
  const files = chosen?.version.files
  const identityA = chosen?.version.result.identityA
  const identityB = chosen?.version.result.identityB
  const sameDate = Boolean(identityA?.date && identityB?.date && identityA.date === identityB.date)
  const sameName = Boolean(files && files.a.name === files.b.name)
  const sourceSide = resolved.source === 'a' ? 'A' : resolved.source === 'b' ? 'B' : ''
  const sourceHint = combo.fieldSource === 'manual'
    ? '手动填写'
    : combo.fieldSource === 'auto'
      ? `自动 · 取文件 ${sourceSide}${sameDate ? '（两份日期相同）' : ''}`
      : `取文件 ${sourceSide}`
  const headline = `${fields.date || '日期未识别'} · ${fields.verifyCode || '校验码未识别'}`

  return (
    <section className={`cmp-rec-card${combo.selected ? ' is-selected' : ''}`} aria-label={`组合 ${seq}`}>
      <header className="cmp-rec-card-head">
        <label className="cmp-rec-check" title="勾选后参与导出">
          <input
            type="checkbox"
            checked={combo.selected}
            onChange={() => records.toggleSelected(combo.id)}
          />
          <strong>组合 {seq}</strong>
        </label>
        <span className="cmp-rec-ident" title={headline}>{headline}</span>
        <button
          type="button"
          className="cmp-rec-icon-btn"
          title="删除该组合"
          aria-label={`删除组合 ${seq}`}
          onClick={() => records.deleteCombo(combo.id)}
        >
          <Trash2 size={13} />
        </button>
      </header>

      {files && (
        <div className="cmp-rec-files">
          {(['a', 'b'] as const).map((side) => {
            const file = files[side]
            return (
              <div className="cmp-rec-file" key={side}>
                <span className={`cmp-rec-side is-${side}`}>{side.toUpperCase()}</span>
                <span className="cmp-rec-name" title={file.path}>{file.name}</span>
                {file.folderHint && (
                  <span className="cmp-rec-folder" title={file.path}>{file.folderHint}</span>
                )}
              </div>
            )
          })}
          {sameName && (
            <span className="cmp-rec-same" title="两个文件同名，请按所在文件夹和组合字段区分">
              两个文件同名
            </span>
          )}
        </div>
      )}

      <div className="cmp-rec-versions-head">
        <span>比对版本（{combo.versions.length}）</span>
        {chosen && (
          <span className="cmp-rec-export-ver">
            导出使用 V{chosen.index + 1}{chosen.isBest ? ' · 最佳导出版' : ' · 最新版（未标最佳）'}
          </span>
        )}
      </div>

      <div className="cmp-rec-versions">
        {combo.versions.map((version, index) => {
          const stats = summarizeVersion(version)
          const isBest = combo.bestVersionId === version.id
          const isChosen = chosen?.version.id === version.id
          const breakdown = `漏填 ${stats.missed} · 多填 ${stats.extra} · 文字不符 ${stats.text} · 空格符号不符 ${stats.symbol} · 勾选不符 ${stats.checkbox}`
            + (stats.checkboxPending ? ` · 勾选待确认 ${stats.checkboxPending}` : '')
          return (
            <div className={`cmp-rec-version${isBest ? ' is-best' : ''}`} key={version.id}>
              <div className="cmp-rec-version-main">
                <span className="cmp-rec-vlabel">V{index + 1}</span>
                <time>{formatVersionTime(version.createdAt)}</time>
                <span className="cmp-rec-vstat" title={breakdown}>
                  {stats.total ? `差异 ${stats.total}` : '内容一致'}
                  {stats.ocrPending ? ` · OCR 待复核 ${stats.ocrPending}` : ''}
                </span>
                {isChosen && !isBest && <span className="cmp-rec-using">导出用</span>}
              </div>
              <div className="cmp-rec-version-actions">
                <button
                  type="button"
                  className={`cmp-rec-best-btn${isBest ? ' is-on' : ''}`}
                  title={isBest ? '点击取消最佳导出版标记' : '设为最佳导出版'}
                  onClick={() => records.setBest(combo.id, isBest ? null : version.id)}
                >
                  {isBest && <Check size={11} />}
                  {isBest ? '最佳导出版' : '设为最佳'}
                </button>
                <button
                  type="button"
                  className="cmp-rec-icon-btn"
                  title={`删除 V${index + 1}`}
                  aria-label={`删除 V${index + 1}`}
                  onClick={() => records.deleteVersion(combo.id, version.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="cmp-rec-fields">
        <div className="cmp-rec-fields-head">
          <span>组合字段（导出到 Excel 末尾四列）</span>
          <label className="cmp-rec-source">
            字段来源
            <select
              value={combo.fieldSource}
              onChange={(event) => records.setFieldSource(combo.id, event.target.value as FieldSourceMode)}
            >
              {SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <em>{sourceHint}</em>
          </label>
        </div>
        <div className="cmp-rec-field-grid">
          {FIELD_ITEMS.map((item) => (
            <label key={item.key} className="cmp-rec-field">
              <span>{item.label}</span>
              <input
                value={fields[item.key]}
                placeholder={item.placeholder}
                title="修改任意一项后，字段来源会切换为手动"
                onChange={(event) => records.updateManualField(combo.id, item.key, event.target.value)}
              />
            </label>
          ))}
        </div>
      </div>
    </section>
  )
}
