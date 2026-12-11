import './DocRenamePage.css'
import { useDocRename } from './useDocRename'
import DocRenameToolbar from './components/DocRenameToolbar'
import DocRenameTable from './components/DocRenameTable'
import DocRenameLog from './components/DocRenameLog'

export default function DocRenamePage() {
  const model = useDocRename()

  return (
    <div className="doc-rename-page">
      <DocRenameToolbar model={model} />

      {model.running && (
        <div className="doc-progress">
          <span className="doc-progress-track">
            <span
              className="doc-progress-bar"
              style={{
                width: `${model.progress.total ? (model.progress.done / model.progress.total) * 100 : 0}%`,
              }}
            />
          </span>
          <span className="doc-progress-label">
            {model.progress.done}/{model.progress.total} · {model.progress.current}
          </span>
        </div>
      )}

      <DocRenameTable
        rows={model.rows}
        running={model.running}
        current={model.progress.current}
      />

      <DocRenameLog
        logs={model.logs}
        folderPath={model.folderPath}
        lastReport={model.lastReport}
        error={model.reportError}
        onShowReport={model.showInFolder}
      />
    </div>
  )
}
