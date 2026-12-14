import type { CiphertextModel } from '../useCiphertext'
import './CiphertextToolbar.css'

export default function CiphertextToolbar({ model }: { model: CiphertextModel }) {
  return (
    <header className="cipher-header">
      <div className="cipher-banner">
        自动识别报告类型并给出遮盖建议，确认预览后再开始处理
      </div>
      <div className="cipher-actions">
        <button className="cipher-btn" onClick={model.pickFiles} disabled={model.running}>
          选择文件
        </button>
        <button className="cipher-btn" onClick={model.pickFolder} disabled={model.running}>
          选择文件夹
        </button>
        <button
          className="cipher-btn"
          onClick={model.clear}
          disabled={model.running || !model.files.length}
        >
          清空
        </button>
        <button
          className="cipher-btn cipher-btn-primary"
          onClick={model.preview}
          disabled={model.running || !model.files.length}
        >
          {model.running ? '识别中…' : '自动识别并预览'}
        </button>
        <button
          className="cipher-btn cipher-btn-primary"
          onClick={model.run}
          disabled={model.running || !model.files.length}
        >
          开始处理
        </button>
        {model.running && (
          <button className="cipher-btn" onClick={model.cancel}>
            取消
          </button>
        )}
      </div>
      {model.progress && <div className="cipher-progress">{model.progress}</div>}
    </header>
  )
}
