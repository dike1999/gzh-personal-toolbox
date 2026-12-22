import { dirOf, formatTime } from '../../../lib/format'
import { History, X } from 'lucide-react'
import './HistoryPanel.css'
import type { VirtualPrintModel } from '../useVirtualPrint'

interface HistoryPanelProps {
  vm: VirtualPrintModel
}

export default function HistoryPanel({ vm }: HistoryPanelProps) {
  if (!vm.historyOpen) return null

  return (
    <div className="vp-history-layer">
      <button aria-label="关闭处理历史" className="vp-scrim" onClick={vm.closeHistory} />
      <section className="history-panel" aria-label="处理历史" onKeyDown={event => {
        if (event.key === 'Escape') vm.closeHistory()
      }}>
          <header className="history-head">
            <span>处理历史</span>
            {vm.history.length > 0 && <button className="status-link" onClick={vm.clearHistory}>清空历史</button>}
            <button className="icon-btn" autoFocus aria-label="关闭" onClick={vm.closeHistory} title="关闭">
              <X size={16} />
            </button>
          </header>
          {!vm.history.length && <div className="vp-no-history"><History size={26} />暂无处理记录</div>}
          <ul className="history-list">
            {vm.history.map((record) => (
              <li key={record.id}>
                <button className="history-item" onClick={() => vm.openHistoryRecord(record)}>
                  <span className="history-time">{formatTime(record.at)}</span>
                  <span className="history-summary">
                    成功 {record.batch.succeeded} / {record.batch.total}
                    {record.batch.cancelled ? ` · 取消 ${record.batch.cancelled}` : ''}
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
    </div>
  )
}
