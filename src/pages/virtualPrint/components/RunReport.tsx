import VirtualList from '../../../components/VirtualList'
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
          {batch.cancelled ? `取消 ${batch.cancelled}` : '处理完成'} · 成功 {batch.succeeded} / {batch.total}
          {batch.failed > 0 ? ` · 失败 ${batch.failed}` : ''}
        </span>
        <span className="report-meta">{batch.durationMs} ms</span>
        <div className="report-actions">
          {batch.failed > 0 && vm.files.some(file => batch.items.some(i => !i.ok && !i.cancelled && file.path === i.inputPath)) &&
            <button className="status-link" onClick={vm.retry}>重试失败项</button>}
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
          {batch.items[0].backupPath && <div className="report-path">备份 {batch.items[0].backupPath}</div>}
        </>
      ) : (
        <VirtualList className="batch-list" items={batch.items} height={38}>{item => (
            <li key={item.inputPath} style={{ height: 38 }} className={`batch-item ${item.ok ? 'ok' : 'error'}`}>
              <span className="batch-icon">{item.cancelled ? '−' : item.ok ? '✓' : '×'}</span>
              <span className="batch-name" title={item.inputPath}>
                {item.inputName}
              </span>
              <span className="batch-detail">{item.ok ? (item.result?.hasSignature ? '签名已失效 · ' : '') + (item.verifiedPages ? '已核验 ' + item.verifiedPages + ' 页 · ' : '') + item.outputPath : item.message}</span>
              {item.ok && item.outputPath && (
                <button
                  className="status-link"
                  onClick={() => window.pdfApi.showInFolder(item.outputPath!)}
                >
                  打开文件夹
                </button>
              )}
            </li>
          )}</VirtualList>
      )}
    </section>
  )
}
