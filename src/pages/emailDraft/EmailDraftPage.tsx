import './EmailDraftPage.css'
import { useEmailDraft } from './useEmailDraft'
import EmailDraftToolbar from './components/EmailDraftToolbar'
import EmailDraftTable from './components/EmailDraftTable'

export default function EmailDraftPage() {
  const model = useEmailDraft()
  const stats = model.result?.stats

  return (
    <div className="ed-page">
      <EmailDraftToolbar model={model} />
      <EmailDraftTable model={model} />
      {model.logs.length > 0 && (
        <pre className="ed-log">{model.logs.slice(-120).join('\n')}</pre>
      )}
      <footer className="ed-foot">
        <span className="ed-foot-note">草稿创建完成后请在 Outlook「草稿箱」中检查。</span>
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
