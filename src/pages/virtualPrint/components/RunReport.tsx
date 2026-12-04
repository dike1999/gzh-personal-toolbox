import './RunReport.css'
import type { VirtualPrintModel } from '../useVirtualPrint'

interface RunReportProps {
  vm: VirtualPrintModel
}

export default function RunReport({ vm }: RunReportProps) {
  const { batch, reportOpen } = vm
  if (!batch || !reportOpen) return null

  return (
    <section className="report">
      <header className="report-head">
        <span className="report-title">
          处理完成 · 成功 {batch.succeeded} / {batch.total}
          {batch.failed > 0 ? ` · 失败 ${batch.failed}` : ''}
        </span>
        <span className="report-meta">{batch.durationMs} ms</span>
        <div className="report-actions">
          {batch.items.length === 1 && batch.items[0].outputPath && (
            <>
              <button
                className="status-link"
                onClick={() => window.pdfApi.openPath(batch.items[0].outputPath!)}
              >
                打开 PDF
              </button>
              <button
                className="status-link"
                onClick={() => window.pdfApi.showInFolder(batch.items[0].outputPath!)}
              >
                打开文件夹
              </button>
            </>
          )}
        </div>
        <button className="icon-btn report-close" onClick={vm.closeReport} title="关闭通知">
          ×
        </button>
      </header>

      {batch.items.length === 1 && batch.items[0].ok && batch.items[0].result ? (
        <>
          <ul className="check-list">
            {batch.items[0].result.checks.map((check) => (
              <li key={check.id} className={`check ${check.status}`}>
                <span className="check-icon">
                  {check.status === 'ok'
                    ? '✓'
                    : check.status === 'warn'
                      ? '!'
                      : check.status === 'error'
                        ? '×'
                        : 'i'}
                </span>
                <span className="check-label">{check.label}</span>
                <span className="check-detail">{check.detail}</span>
              </li>
            ))}
          </ul>
          <div className="report-path">{batch.items[0].outputPath}</div>
        </>
      ) : (
        <ul className="batch-list">
          {batch.items.map((item) => (
            <li key={item.inputPath} className={`batch-item ${item.ok ? 'ok' : 'error'}`}>
              <span className="batch-icon">{item.ok ? '✓' : '×'}</span>
              <span className="batch-name" title={item.inputPath}>
                {item.inputName}
              </span>
              <span className="batch-detail">{item.ok ? item.outputPath : item.message}</span>
              {item.ok && item.outputPath && (
                <button
                  className="status-link"
                  onClick={() => window.pdfApi.showInFolder(item.outputPath!)}
                >
                  打开文件夹
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
