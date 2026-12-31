import './SpArchivePage.css'
import { useSpArchive } from './useSpArchive'
import SpArchiveToolbar from './components/SpArchiveToolbar'
import SpArchiveTable from './components/SpArchiveTable'
import RunTimeline from '../../components/RunTimeline'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'

const BASE_STAGES = ['读取汇总', '本地存档', '打开浏览器', '项目上传', '回写结果']
const BASE_IDS = ['read', 'archive', 'browser', 'upload', 'writeback']

export default function SpArchivePage() {
  const model = useSpArchive()
  useToolShortcuts('sp-archive', {
    start: model.running ? undefined : model.run,
    cancel: model.running ? model.cancel : undefined,
  })
  const stats = model.result?.stats
  const stages = model.enableUpload
    ? BASE_STAGES
    : BASE_STAGES.filter((_, index) => ![2, 3].includes(index))
  const stageIds = model.enableUpload
    ? BASE_IDS
    : BASE_IDS.filter((_, index) => ![2, 3].includes(index))
  const stageIndex =
    model.stage === 'done'
      ? stages.length
      : stageIds.indexOf(model.stage)

  return (
    <div className="sp-page">
      <SpArchiveToolbar model={model} />
      {(model.running || model.result || model.stage) && (
        <div className="sp-run-stage">
          <RunTimeline
            stages={stages}
            activeIndex={Math.max(0, stageIndex)}
            running={model.running}
            error={model.stageError}
          />
        </div>
      )}
      <SpArchiveTable model={model} />
      {model.logs.length > 0 && (
        <pre className="sp-log">{model.logs.slice(-120).join('\n')}</pre>
      )}
      <footer className="sp-foot">
        <span className="sp-foot-note">{model.writeBack ? '备份并回写原表' : '另存执行结果'}</span>
        {stats && (
          <span className="sp-stats">
            存档 {stats.archived} · 跳过 {stats.skipped} · 无需存档 {stats.noArchive} · 失败 {stats.failed}
            {' · '}上传成功 {stats.uploadPlanned} · 待核对 {stats.uploadPending} · 未上传 {stats.uploadSkipped}
          </span>
        )}
        {model.result && (
          <button className="sp-btn" onClick={model.showOutput}>
            在文件夹中显示结果 Excel
          </button>
        )}
      </footer>
    </div>
  )
}
