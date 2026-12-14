import type { EmailDraftModel } from '../useEmailDraft'
import './EmailDraftTable.css'

export default function EmailDraftTable({ model }: { model: EmailDraftModel }) {
  const jobs = model.result?.jobs ?? []
  return (
    <section className="ed-table-wrap">
      <div className="ed-table-head">
        <span>草稿预览</span>
        <span>{model.result ? `${jobs.length} 封草稿` : '尚未生成'}</span>
      </div>
      {model.error && <div className="ed-error">{model.error}</div>}
      {model.result?.warnings.length ? (
        <div className="ed-warnings">
          {model.result.warnings.map((warning) => (
            <div key={warning}>{warning}</div>
          ))}
        </div>
      ) : null}
      <div className="ed-table-scroll">
        <table className="ed-table">
          <thead>
            <tr>
              <th>类型</th>
              <th>主题</th>
              <th>To</th>
              <th>CC</th>
              <th>附件</th>
              <th>状态</th>
              <th>草稿文件</th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={7} className="ed-empty">
                  加载 config.json 后点击「执行并生成草稿」，草稿会写入 Outlook 草稿箱
                </td>
              </tr>
            ) : (
              jobs.map((job, index) => (
                <tr key={`${job.subject}-${index}`}>
                  <td>{job.type}</td>
                  <td className="ed-cell-name" title={job.subject}>{job.subject}</td>
                  <td className="ed-cell-mail" title={job.to}>{job.to || '—'}</td>
                  <td className="ed-cell-mail" title={job.cc}>{job.cc || '—'}</td>
                  <td>{job.attachments.length}</td>
                  <td>{job.status}</td>
                  <td>
                    {job.emlPath ? (
                      <button className="ed-link" onClick={() => model.showDraft(job.emlPath!)}>
                        .eml
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
