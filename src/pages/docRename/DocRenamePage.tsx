import './DocRenamePage.css'
import OcrBootOverlay from '../../components/OcrBootOverlay'
import { useOcrBooting } from '../../hooks/useOcrBooting'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'
import { OCR_BOOT_SOURCE } from '../../lib/ocrStatus'
import { useDocRename } from './useDocRename'
import DocRenameToolbar from './components/DocRenameToolbar'
import DocRenameTable from './components/DocRenameTable'
import DocRenameLog from './components/DocRenameLog'
import RunTimeline from '../../components/RunTimeline'

const STAGES = ['读取文件', '解析文本', '识别类型', '匹配字段', '执行重命名']

export default function DocRenamePage() {
  const model = useDocRename()
  const bootingOcr = useOcrBooting(OCR_BOOT_SOURCE)
  useToolShortcuts('doc-rename', {
    open: model.running ? undefined : model.pickFiles,
    start: model.running ? undefined : () => model.start(false),
    cancel: model.running ? model.stop : undefined,
  })
  const stageIndex =
    model.stage === 'done'
      ? STAGES.length
      : model.stage === 'qr'
        ? 3
        : ['read', 'extract', 'detect', 'fields', 'rename'].indexOf(model.stage)

  return (
    <div className="doc-rename-page">
      <DocRenameToolbar model={model} />

      {model.cancelled && <div className="doc-run-stage" role="status">已取消，保留已完成的文件</div>}
      {!model.cancelled && (model.running || model.rows.length > 0) && (
        <div className="doc-run-stage">
          <RunTimeline
            stages={STAGES}
            activeIndex={Math.max(0, stageIndex)}
            running={model.running}
            error={model.stageError}
          />
        </div>
      )}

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
        pending={model.pending}
        running={model.running}
        current={model.progress.current}
        onPickFiles={model.pickFiles}
      />

      <DocRenameLog
        logs={model.logs}
        folderPath={model.folderPath}
        lastReport={model.lastReport}
        error={model.reportError}
        onShowReport={model.showInFolder}
      />
      {bootingOcr && model.running && <OcrBootOverlay />}
    </div>
  )
}
