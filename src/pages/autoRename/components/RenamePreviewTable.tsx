import type { RenamePreviewRow } from '../useAutoRename'

function diffParts(before: string, after: string) {
  if (before === after) {
    return { beforePrefix: before, beforeChanged: '', beforeSuffix: '', afterPrefix: after, afterChanged: '', afterSuffix: '' }
  }
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1
  }
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }

  return {
    beforePrefix: before.slice(0, start),
    beforeChanged: before.slice(start, endBefore + 1),
    beforeSuffix: before.slice(endBefore + 1),
    afterPrefix: after.slice(0, start),
    afterChanged: after.slice(start, endAfter + 1),
    afterSuffix: after.slice(endAfter + 1),
  }
}

interface RenamePreviewTableProps {
  rows: RenamePreviewRow[]
  selected: Record<string, boolean>
  onToggle: (from: string) => void
  onToggleAll: (checked: boolean) => void
  onUsePrefix: (prefix: string) => void
  onUseSuffix: (suffix: string) => void
}

export default function RenamePreviewTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  onUsePrefix,
  onUseSuffix,
}: RenamePreviewTableProps) {
  const allChecked = rows.length > 0 && rows.every((row) => selected[row.from])

  return (
    <section className="rename-preview">
      <header className="preview-head">
        <label className="preview-check-all">
          <input
            type="checkbox"
            checked={allChecked}
            onChange={(event) => onToggleAll(event.target.checked)}
          />
          <span>全选</span>
        </label>
        <span className="preview-count">
          {rows.filter((row) => row.changed).length} 个文件将改名
        </span>
      </header>

      {rows.length === 0 ? (
        <div className="preview-empty">
          <span>先选择文件或文件夹</span>
          <span>规则会实时套用到文件名上</span>
        </div>
      ) : (
        <div className="preview-table">
          <ul className="preview-list">
            {rows.map((row) => {
              const diff = diffParts(row.fromName, row.toName)
              return (
              <li key={row.from} className={`preview-row${row.changed ? ' is-changed' : ''}`}>
                <input
                  type="checkbox"
                  checked={Boolean(selected[row.from])}
                  onChange={() => onToggle(row.from)}
                  disabled={!row.changed}
                />
                <div className="preview-pair">
                  <div className="preview-line">
                    <span className="preview-label">前</span>
                    <span className="preview-before" title={row.from}>
                      {diff.beforePrefix}
                      {diff.beforeChanged && <mark className="diff-before">{diff.beforeChanged}</mark>}
                      {diff.beforeSuffix}
                    </span>
                    <button
                      className="preview-prefix-btn"
                      title="先在“前”文件名中选中一段文字，再点这里作为去除前缀"
                      onClick={() => {
                        const selected = window.getSelection()?.toString().trim()
                        if (selected) onUsePrefix(selected)
                      }}
                    >
                      选为前缀
                    </button>
                    <button
                      className="preview-prefix-btn"
                      title="先在“前”文件名中选中一段文字，再点这里作为去除后缀"
                      onClick={() => {
                        const selected = window.getSelection()?.toString()
                        if (selected) onUseSuffix(selected)
                      }}
                    >
                      选为后缀
                    </button>
                  </div>
                  <span className="preview-arrow">↓</span>
                  <div className="preview-line">
                    <span className="preview-label">后</span>
                    <span className="preview-after" title={row.to}>
                      {diff.afterPrefix}
                      {diff.afterChanged && <mark className="diff-after">{diff.afterChanged}</mark>}
                      {diff.afterSuffix}
                      {row.duplicate && <span className="duplicate-tag">自动编号</span>}
                    </span>
                  </div>
                </div>
              </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
