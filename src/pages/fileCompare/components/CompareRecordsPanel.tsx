import { Download, FileSpreadsheet, Trash2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { CompareRecordsModel } from '../useCompareRecords'
import CompareRecordCard from './CompareRecordCard'
import './CompareRecordsPanel.css'

export default function CompareRecordsPanel({ records }: { records: CompareRecordsModel }) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (records.panelOpen) {
      if (!element.open) element.showModal()
    } else if (element.open) {
      element.close()
    }
  }, [records.panelOpen])

  const total = records.combos.length
  const selected = records.combos.filter((combo) => combo.selected).length
  const allSelected = total > 0 && selected === total
  const notice = records.exportError || records.exportMessage

  return (
    <dialog
      className="cmp-records-dialog"
      ref={dialog}
      aria-label="比对记录"
      onClose={() => records.setPanelOpen(false)}
    >
      <header className="cmp-records-head">
        <div className="cmp-records-title">
          <strong>比对记录</strong>
          <span className={`cmp-records-status${records.recording ? ' is-on' : ''}`}>
            <span className="cmp-records-dot" aria-hidden="true" />
            {records.recording ? '正在记录每次比对' : '已停止记录'}
          </span>
        </div>
        <button
          type="button"
          className="cmp-records-close"
          aria-label="关闭"
          onClick={() => records.setPanelOpen(false)}
        >
          <X size={17} />
        </button>
      </header>

      {notice && (
        <div
          className={`cmp-records-notice${records.exportError ? ' is-error' : ' is-ok'}`}
          role={records.exportError ? 'alert' : 'status'}
        >
          <span>{notice}</span>
          <div className="cmp-records-notice-actions">
            {!records.exportError && records.exportPath && (
              <button type="button" onClick={records.showExportInFolder}>在文件夹中显示</button>
            )}
            <button type="button" aria-label="关闭提示" onClick={records.dismissExportNotice}>
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      <div className="cmp-records-body">
        {!total && (
          <div className="cmp-records-empty">
            <FileSpreadsheet size={24} />
            <p>还没有比对记录</p>
            <span>
              点击顶部「开始记录」后，每次比对完成会自动收进这里；同一对文件重复比对会记为多个版本，可标记最佳导出版。
            </span>
          </div>
        )}
        {records.combos.map((combo, index) => (
          <CompareRecordCard key={combo.id} combo={combo} seq={index + 1} records={records} />
        ))}
      </div>

      <footer className="cmp-records-foot">
        <label className="cmp-records-all">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={!total}
            onChange={() => records.setAllSelected(!allSelected)}
          />
          全选
        </label>
        <span className="cmp-records-count">已选 {selected} / {total} 组</span>
        <div className="cmp-records-foot-actions">
          <button
            type="button"
            className="cmp-records-btn is-danger"
            disabled={!total || records.exporting}
            onClick={() => {
              if (window.confirm('清空全部比对记录？')) records.clearAll()
            }}
          >
            <Trash2 size={13} />
            清空记录
          </button>
          <button
            type="button"
            className="cmp-records-btn is-primary"
            disabled={!selected || records.exporting}
            onClick={() => void records.exportSelected()}
          >
            <Download size={13} />
            {records.exporting ? '正在导出…' : `导出 Excel（${selected} 组）`}
          </button>
        </div>
      </footer>
    </dialog>
  )
}
