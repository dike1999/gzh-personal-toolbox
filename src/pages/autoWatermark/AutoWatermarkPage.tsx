import './AutoWatermarkPage.css'
import { useAutoWatermark } from './useAutoWatermark'
import WatermarkSettings from './components/WatermarkSettings'
import WatermarkViewer from './components/WatermarkViewer'

export default function AutoWatermarkPage() {
  const model = useAutoWatermark()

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
