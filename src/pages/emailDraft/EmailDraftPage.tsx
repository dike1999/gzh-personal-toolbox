import './EmailDraftPage.css'
import { useEmailDraft } from './useEmailDraft'
import EmailDraftToolbar from './components/EmailDraftToolbar'
import EmailDraftTable from './components/EmailDraftTable'
import RunTimeline from '../../components/RunTimeline'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'

const STAGE_DEFS: Array<[string, string]> = [
  ['download', '导出报表'],
  ['read', '读取业务表'],
  ['scan', '扫描文件'],
  ['match', '匹配联系人'],
  ['draft', '创建草稿'],
  ['writeback', '写出汇总'],
]

export default function EmailDraftPage() {
  const model = useEmailDraft()
  useToolShortcuts('email-draft', {
    start: model.running ? undefined : model.run,
    cancel: model.running ? model.cancel : undefined,
  })
  const stats = model.result?.stats
  const visibleStages = STAGE_DEFS.filter(([id]) => {
    if (id === 'download') return model.downloadTracking
    if (id === 'draft') return model.createOutlookDrafts || model.exportEmlBackup
    return true
  })
  const stages = visibleStages.map(([, label]) => label)
  const stageIndex =
    model.stage === 'done'
      ? stages.length
      : visibleStages.findIndex(([id]) => id === model.stage)

  return (
    <div className="ed-page">
      <EmailDraftToolbar model={model} />
      {(model.running || model.result || model.stage) && (
        <div className="ed-run-stage">
          <RunTimeline
            stages={stages}
            activeIndex={Math.max(0, stageIndex)}
            running={model.running}
            error={model.stageError}
          />
        </div>
      )}
      <EmailDraftTable model={model} />
      {model.logs.length > 0 && (
        <pre className="ed-log">{model.logs.slice(-120).join('\n')}</pre>
      )}
      <footer className="ed-foot">
        <span className="ed-foot-note">{model.createOutlookDrafts ? 'Outlook 草稿箱' : '本地汇总'}</span>
        {stats && (
          <span className="ed-stats">
            文件 {stats.records} · 草稿 {stats.jobs} · 已生成 {stats.created} · 跳过 {stats.skipped}
          </span>
        )}
        {model.result && (
          <button className="ed-btn" onClick={model.showOutput}>
            在文件夹中显示汇总
          </button>
        )}
      </footer>
    </div>
  )
}
