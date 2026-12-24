import './AutoWatermarkPage.css'
import { useAutoWatermark } from './useAutoWatermark'
import WatermarkSettings from './components/WatermarkSettings'
import WatermarkViewer from './components/WatermarkViewer'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'

export default function AutoWatermarkPage() {
  const model = useAutoWatermark()
  useToolShortcuts('auto-watermark', {
    open: model.running ? undefined : model.pickFiles,
    start: model.running ? undefined : model.run,
    cancel: model.running ? model.cancel : undefined,
  })

  return (
    <div className="watermark-page">
      <header className="wm-header">
        <div className="wm-source">
          <button className="btn-clear" onClick={model.pickFiles} disabled={model.running}>
            选择文件
          </button>
          <button className="btn-clear" onClick={model.pickFolder} disabled={model.running}>
            选择文件夹
          </button>
          {model.files.length > 0 && (
            <button className="status-link" onClick={model.clear} disabled={model.running}>
              清空
            </button>
          )}
          {model.history.length > 0 && <>
            <select value="" aria-label="处理历史" disabled={model.running} onChange={e => {
              const row = model.history.find(entry => entry.id === e.target.value)
              if (row) model.openRecord(row.batch)
              if (e.target.value === 'clear') model.clearHistory()
            }}>
              <option value="">处理历史</option>
              {model.history.map(row => <option key={row.id} value={row.id}>
                {new Date(Number(row.id)).toLocaleString()} · {row.batch.succeeded}/{row.batch.total}
              </option>)}
              <option value="clear">清空历史</option>
            </select>
          </>}
          <span className="wm-source-count">
            {model.files.length > 0
              ? `${model.files.length} 个文件${model.folderPath ? ` · ${model.folderPath}` : ''}`
              : '未选择文件'}
          </span>
        </div>
      </header>

      <div className="wm-body">
        <WatermarkViewer model={model} />
        <WatermarkSettings model={model} />
      </div>
    </div>
  )
}
