import './SpArchivePage.css'
import { useSpArchive } from './useSpArchive'
import SpArchiveToolbar from './components/SpArchiveToolbar'
import SpArchiveTable from './components/SpArchiveTable'

export default function SpArchivePage() {
  const model = useSpArchive()
  const stats = model.result?.stats

  return (
    <div className="sp-page">
      <SpArchiveToolbar model={model} />
      <SpArchiveTable model={model} />
      {model.logs.length > 0 && (
        <pre className="sp-log">{model.logs.slice(-120).join('\n')}</pre>
      )}
      <footer className="sp-foot">
        <span className="sp-foot-note">上传结束后自动回写 Excel，若 Excel 被占用请先关闭。</span>
        {stats && (
          <span className="sp-stats">
            存档 {stats.archived} · 跳过 {stats.skipped} · 无需存档 {stats.noArchive} · 失败 {stats.failed}
            {' · '}模拟上传 {stats.uploadPlanned} · 未上传 {stats.uploadSkipped}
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
