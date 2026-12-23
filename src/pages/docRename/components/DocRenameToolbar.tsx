import RenameHistory from '../../../components/RenameHistory'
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
          {model.files.length ? '追加文件' : '选择文件'}
        </button>
        <button className="doc-btn doc-btn-clear" onClick={model.pickFolder} disabled={model.running}>
          {model.files.length ? '追加文件夹' : '选择文件夹'}
        </button>
        {model.files.length > 0 && <button className="doc-btn doc-btn-clear"
          onClick={model.clearFiles} disabled={model.running}>清空队列</button>}
        <button
          className="doc-btn doc-btn-primary"
          onClick={() => model.start(false)}
          disabled={model.running || !model.pending || !model.history.ready}
        >
          {model.running ? '正在处理…' : `开始重命名（${model.pending}）`}
        </button>
        <button
          className="doc-btn doc-btn-qr"
          onClick={() => model.start(true)}
          disabled={model.running || !model.pending || !model.history.ready}
        >
          重命名并检查二维码
        </button>
        {!!model.failures && !model.running && <button className="doc-btn doc-btn-outline"
          onClick={model.retry}>仅重试失败项（{model.failures}）</button>}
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
        <RenameHistory history={model.history} running={model.running} />
      </div>

      <div className="doc-rename-options">
        <label className="doc-option-toggle">
          <input type="checkbox" checked={model.renameFolders}
            onChange={event => model.setRenameFolders(event.target.checked)} disabled={model.running}/>
          同时更名技术要求目录
        </label>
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
