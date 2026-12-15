import './AutoRenamePage.css'
import { useAutoRename } from './useAutoRename'
import RenamePreviewTable from './components/RenamePreviewTable'
import RenameRuleEditor from './components/RenameRuleEditor'
import RenameSmartPanel from './components/RenameSmartPanel'
import RenameTemplateBar from './components/RenameTemplateBar'

export default function AutoRenamePage() {
  const model = useAutoRename()
  const changedRows = model.preview.filter((row) => row.changed)
  const executable = changedRows.filter((row) => model.selected[row.from]).length

  return (
    <div className="rename-page">
      <header className="rename-header">
        <div className="submode-tabs">
          <button
            className={model.submode === 'rules' ? 'is-active' : ''}
            onClick={() => model.setSubmode('rules')}
          >
            规则重命名
          </button>
          <button
            className={model.submode === 'smart' ? 'is-active' : ''}
            onClick={() => model.setSubmode('smart')}
          >
            智能识别
          </button>
        </div>

        <div className="rename-source">
          <button className="btn-clear" onClick={model.pickFiles} disabled={model.running}>
            选择文件
          </button>
          <button className="btn-clear" onClick={model.pickFolder} disabled={model.running}>
            选择文件夹
          </button>
          {model.files.length > 0 && (
            <button className="status-link" onClick={model.clearFiles} disabled={model.running}>
              清空
            </button>
          )}
          <span className="rename-source-count">
            {model.files.length > 0
              ? `${model.files.length} 个文件${model.folderPath ? ` · ${model.folderPath}` : ''}`
              : '未选择文件'}
          </span>
        </div>
      </header>

      {model.submode === 'rules' ? (
        <>
          <RenameTemplateBar model={model} />

          <div className="rename-body">
            <RenameRuleEditor config={model.config} onChange={model.setConfig} />

            <RenamePreviewTable
              rows={model.preview}
              selected={model.selected}
              onToggle={model.toggleRow}
              onToggleAll={model.toggleAll}
              onUsePrefix={(prefix) =>
                model.setConfig({ ...model.config, enableClean: true, removePrefix: prefix })
              }
              onUseSuffix={(suffix) =>
                model.setConfig({ ...model.config, enableClean: true, removeSuffix: suffix })
              }
            />
          </div>

          <footer className="rename-foot">
            {model.error && <span className="rename-error">{model.error}</span>}
            {model.result && (
              <span className="rename-result">
                已重命名 {model.result.renamed} / {model.result.total}
                {model.result.failed > 0 ? ` · 失败 ${model.result.failed}` : ''}
              </span>
            )}
            <button
              className="btn-primary"
              onClick={model.execute}
              disabled={model.running || executable === 0}
            >
              {model.running ? '正在重命名…' : `执行重命名（${executable}）`}
            </button>
          </footer>
        </>
      ) : (
        <RenameSmartPanel templates={model.templates} />
      )}
    </div>
  )
}
