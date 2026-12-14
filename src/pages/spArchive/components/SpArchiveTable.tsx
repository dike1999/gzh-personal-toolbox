import type { SpArchiveModel } from '../useSpArchive'
import EmptyState from '../../../components/EmptyState'
import './SpArchiveTable.css'

export default function SpArchiveTable({ model }: { model: SpArchiveModel }) {
  const resultRows = model.result?.items ?? []
  const rows = resultRows.length
    ? resultRows.map((item) => ({
        row: item.row,
        project: item.project,
        type: item.fileType,
        source: item.sourcePath,
        archive: item.status,
        upload: item.uploadStatus,
        dest: item.dest,
      }))
    : (model.preview?.rows ?? []).map((item) => ({
        row: item.row,
        project: item.project,
        type: item.type,
        source: item.path,
        archive: '待处理',
        upload: '待上传',
        dest: item.dest,
      }))

  return (
    <section className="sp-table-wrap">
      <div className="sp-table-head">
        <span>{model.result ? '执行结果' : '汇总表预览'}</span>
        <span>{model.loading ? '正在读取…' : `${rows.length} 行`}</span>
      </div>
      {model.error && <div className="sp-error">{model.error}</div>}
      <div className="sp-table-scroll">
        <table className="sp-table">
          <thead>
            <tr>
              <th>Excel 行</th>
              <th>项目编号</th>
              <th>文件类型</th>
              <th>源文件</th>
              <th>存档状态</th>
              <th>上传</th>
              <th>复制目标路径</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="sp-empty">
                  <EmptyState
                    title="等待选择汇总表"
                    description="读取当天的汇总 Excel，预览待存档与待上传记录。"
                    actionLabel="选择汇总 Excel"
                    onAction={model.pickExcel}
                  />
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={`${row.row}-${row.project}`}
                  style={{ animationDelay: `${index * 10}ms` }}
                >
                  <td>{row.row}</td>
                  <td>{row.project || '—'}</td>
                  <td>{row.type || '—'}</td>
                  <td className="sp-cell-path" title={row.source}>{row.source || '—'}</td>
                  <td>{row.archive}</td>
                  <td>{row.upload}</td>
                  <td className="sp-cell-path" title={row.dest}>{row.dest || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
