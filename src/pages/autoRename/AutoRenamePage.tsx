import RenameHistory from '../../components/RenameHistory'
import './components/RenameTemplateBar.css'
import './components/RenameRuleEditor.css'
import './components/RenameSmartPanel.css'
import './AutoRenamePage.css'
import { useAutoRename } from './useAutoRename'
import RenamePreviewTable from './components/RenamePreviewTable'
import RenameRuleEditor from './components/RenameRuleEditor'
import RenameSmartPanel from './components/RenameSmartPanel'
import RenameTemplateBar from './components/RenameTemplateBar'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'

export default function AutoRenamePage() {
  const model = useAutoRename()
  useToolShortcuts('auto-rename', {
    open: model.running ? undefined : model.pickFiles,
    start: model.running || model.checking ? undefined : model.execute,
    cancel: model.running ? model.cancel : undefined,
  })
  const changedRows = model.preview.filter((row) => row.changed)
  const executable = changedRows.filter((row) => model.selected[row.from] && !model.conflicts[row.from]).length

  return (
    <div className="rename-page">
      <header className="rename-header">
        <div className="submode-tabs">
          <button
            disabled={model.running}
            className={model.submode === 'rules' ? 'is-active' : ''}
            onClick={() => model.setSubmode('rules')}
          >
            规则重命名
          </button>
          <button
            disabled={model.running}
            className={model.submode === 'smart' ? 'is-active' : ''}
            onClick={() => model.setSubmode('smart')}
          >
            智能识别
          </button>
        </div>

        <div className="rename-source">
          <RenameHistory history={model.history} running={model.running} />
          <button className="btn-clear" onClick={model.pickFiles} disabled={model.running}>
            {model.files.length ? '追加文件' : '选择文件'}
          </button>
          <button className="btn-clear" onClick={model.pickFolder} disabled={model.running}>
            {model.files.length ? '追加文件夹' : '选择文件夹'}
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
              conflicts={model.conflicts}
              running={model.running}
              checking={model.checking}
              recheck={model.recheck}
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
            {model.running && <>
              <span className="rename-result" role="status">{model.progress}</span>
              <button className="btn-clear" onClick={model.cancel}>取消</button>
            </>}
            {!!model.result?.failed && !model.running && <button className="btn-clear" onClick={model.retry}>重试失败项</button>}
            {model.error && <span className="rename-error">{model.error}</span>}
            {model.result && (
              <span className="rename-result">
                {model.result.total > model.result.items.length && '已取消 · '}已重命名 {model.result.renamed} / {model.result.total}
                {model.result.failed > 0 ? ` · 失败 ${model.result.failed}` : ''}
              </span>
            )}
            <button
              className="btn-primary"
              onClick={model.execute}
              disabled={model.running || model.checking || executable === 0 || !model.history.ready || model.history.undoing}
            >
              {model.running ? '正在重命名…' : model.checking ? '正在预检…' : `执行重命名（${executable}）`}
            </button>
          </footer>
        </>
      ) : (
        <RenameSmartPanel templates={model.templates} />
      )}
    </div>
  )
}
