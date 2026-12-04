import { dirOf, formatTime } from '../../../lib/format'
import { BellIcon } from '../../../components/icons'
import './HistoryPanel.css'
import type { VirtualPrintModel } from '../useVirtualPrint'

interface HistoryPanelProps {
  vm: VirtualPrintModel
}

export default function HistoryPanel({ vm }: HistoryPanelProps) {
  if (vm.history.length === 0) return null

  return (
    <>
      <button
        className="report-fab"
        onClick={vm.toggleHistory}
        title={`历史通知（${vm.history.length} 次）`}
      >
        <BellIcon />
        <span className="report-fab-badge">
          {vm.history.length > 99 ? '99+' : vm.history.length}
        </span>
      </button>

      {vm.historyOpen && (
        <section className="history-panel">
          <header className="history-head">
            <span>历史通知</span>
            <button className="icon-btn" onClick={vm.closeHistory} title="关闭">
              ×
            </button>
          </header>
          <ul className="history-list">
            {vm.history.map((record) => (
              <li key={record.id}>
                <button className="history-item" onClick={() => vm.openHistoryRecord(record)}>
                  <span className="history-time">{formatTime(record.at)}</span>
                  <span className="history-summary">
                    成功 {record.batch.succeeded} / {record.batch.total}
                    {record.batch.failed > 0 ? ` · 失败 ${record.batch.failed}` : ''}
                  </span>
                  <span className="history-meta">
                    {record.outputMode === 'overwrite'
                      ? '覆盖原文件'
                      : `后缀 ${record.suffix || '-xxx'}`}
                    {` · ${record.outputDir || dirOf(record.batch.items[0]?.outputPath ?? '')}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
