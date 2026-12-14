import type { DocRenameModel } from '../useDocRename'
import './DocRenameToolbar.css'

interface ToolbarProps {
  model: DocRenameModel
}

export default function DocRenameToolbar({ model }: ToolbarProps) {
  return (
    <header className="doc-rename-header">
      <div className="doc-rename-actions">
        <button className="doc-btn doc-btn-clear" onClick={model.pickFiles} disabled={model.running}>
          选择文件
        </button>
        <button className="doc-btn doc-btn-clear" onClick={model.pickFolder} disabled={model.running}>
          选择文件夹
        </button>
        <button
          className="doc-btn doc-btn-primary"
          onClick={() => model.start(false)}
          disabled={model.running || !model.files.length}
        >
          {model.running ? '正在处理…' : '开始重命名'}
        </button>
        <button
          className="doc-btn doc-btn-qr"
          onClick={() => model.start(true)}
          disabled={model.running || !model.files.length}
        >
          重命名并检查二维码
        </button>
        {model.running && (
          <button
            className="doc-btn doc-btn-stop"
            onClick={model.stop}
            disabled={model.canceling}
          >
            {model.canceling ? '正在终止…' : '终止处理'}
          </button>
        )}
        <button
          className="doc-btn doc-btn-outline"
          onClick={model.exportReport}
          disabled={model.running || !model.rows.length}
        >
          导出报告
        </button>
        <button className="doc-btn doc-btn-outline" onClick={model.clearLogs}>
          清空日志
        </button>
      </div>

      <div className="doc-rename-options">
        <label className="doc-option-field">
          <span>二维码检查文本</span>
          <input
            value={model.options.qrTargetText}
            onChange={(event) => model.setQrTargetText(event.target.value)}
            disabled={model.running}
            placeholder="没有符合条件"
          />
        </label>
        <label className="doc-option-toggle">
          <input
            type="checkbox"
            checked={model.options.useOcr}
            onChange={(event) => model.setUseOcr(event.target.checked)}
            disabled={model.running}
          />
          OCR 识别
        </label>
      </div>
    </header>
  )
}
