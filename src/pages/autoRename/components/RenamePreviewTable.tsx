import type { RenamePreviewRow } from '../useAutoRename'

function DiffName({ before, after }: { before: string; after: string }) {
  if (before === after) return <span>{before}</span>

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

  return (
    <span className="rename-diff">
      {after.slice(0, start)}
      <mark>{after.slice(start, endAfter + 1)}</mark>
      {after.slice(endAfter + 1)}
    </span>
  )
}

interface RenamePreviewTableProps {
  rows: RenamePreviewRow[]
  selected: Record<string, boolean>
  onToggle: (from: string) => void
  onToggleAll: (checked: boolean) => void
}

export default function RenamePreviewTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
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
          <div className="preview-table-head">
            <span />
            <span>重命名前</span>
            <span>重命名后</span>
          </div>
          <ul className="preview-list">
            {rows.map((row) => (
              <li key={row.from} className={`preview-row${row.changed ? ' is-changed' : ''}`}>
                <input
                  type="checkbox"
                  checked={Boolean(selected[row.from])}
                  onChange={() => onToggle(row.from)}
                  disabled={!row.changed}
                />
                <span className="preview-before" title={row.from}>
                  {row.fromName}
                </span>
                <span className="preview-after" title={row.to}>
                  {row.changed ? (
                    <>
                      <DiffName before={row.fromName} after={row.toName} />
                      {row.duplicate && <span className="duplicate-tag">自动编号</span>}
                    </>
                  ) : (
                    row.toName
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
