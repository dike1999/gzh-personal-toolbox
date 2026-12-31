import type { SpArchiveModel } from '../useSpArchive'
import './SpArchiveToolbar.css'

export default function SpArchiveToolbar({ model }: { model: SpArchiveModel }) {
  return (
    <header className="sp-header">
      <div className="sp-banner">
        SP 存档
      </div>
      <div className="sp-path-row">
        <span className="sp-path" title={model.configPath}>
          {model.config
            ? `用户：${model.config.profile.username} · 应用存储`
            : '未加载配置，请先在左侧「应用配置」导入 config.json'}
        </span>
        <button className="sp-btn" onClick={model.pickExcel} disabled={model.running || model.loading}>
          选择汇总 Excel
        </button>
        <span className="sp-path" title={model.excelPath}>
          {model.excelPath || '未选择汇总 Excel'}
        </span>
        {model.config && (
          <button className="sp-btn" onClick={model.autoFindSummary} disabled={model.running || model.loading}>
            自动查找当天汇总
          </button>
        )}
        <button className="sp-btn" onClick={model.pickArchiveBase} disabled={model.running}>
          选择存档根目录
        </button>
        <span className="sp-path" title={model.archiveBase}>
          {model.archiveBase || '未选择存档根目录'}
        </span>
      </div>
      <div className="sp-options">
        <label>
          公司文件夹
          <input
            value={model.companyFolder}
            onChange={(event) => model.setCompanyFolder(event.target.value)}
            placeholder="如：公司名称"
            disabled={model.running}
          />
        </label>
        <label className="sp-check">
          <input
            type="checkbox"
            checked={model.writeBack}
            onChange={(event) => model.setWriteBack(event.target.checked)}
            disabled={model.running}
          />
          直接回写原 Excel（默认另存执行结果）
        </label>
        <label className="sp-check">
          <input
            type="checkbox"
            checked={model.enableArchive}
            onChange={(event) => model.setEnableArchive(event.target.checked)}
            disabled={model.running}
          />
          执行存档
        </label>
        <label className="sp-check">
          <input
            type="checkbox"
            checked={model.enableUpload}
            onChange={(event) => model.setEnableUpload(event.target.checked)}
            disabled={model.running}
          />
          执行上传
        </label>
        <button
          className="sp-btn sp-btn-primary"
          onClick={model.run}
          disabled={model.loading || model.running || !model.preview || !model.excelPath || !model.archiveBase || !model.configPath || (!model.enableArchive && !model.enableUpload)}
        >
          {model.running ? '正在执行…' : model.enableUpload ? (model.enableArchive ? '存档并上传' : '上传') : '本地存档'}
        </button>
        {model.running && <button className="sp-btn" disabled={model.canceling} onClick={model.cancel}>
          {model.canceling ? '正在取消…' : '取消'}
        </button>}
        {model.retry && <button className="sp-btn" onClick={model.retry}>复查 / 重试异常项</button>}
      </div>
    </header>
  )
}
