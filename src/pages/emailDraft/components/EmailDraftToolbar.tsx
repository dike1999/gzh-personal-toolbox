import type { EmailDraftModel } from '../useEmailDraft'
import './EmailDraftToolbar.css'

export default function EmailDraftToolbar({ model }: { model: EmailDraftModel }) {
  return (
    <header className="ed-header">
      <div className="ed-banner">
        邮件草稿
      </div>
      <div className="ed-grid">
        <div className="ed-field">
          <span className="ed-path" title={model.configPath}>
            {model.config
              ? `用户：${model.config.profile.username} · 应用存储`
              : '未加载配置，请先在左侧「应用配置」导入 config.json'}
          </span>
        </div>
        <div className="ed-field">
          <button className="ed-btn" disabled={model.running} onClick={model.pickTracking}>选择业务报表 Excel</button>
          <span className="ed-path" title={model.trackingPath}>
            {model.trackingPath || '未选择'}
          </span>
        </div>
        <div className="ed-field">
          <button className="ed-btn" disabled={model.running} onClick={model.pickLookup}>选择查找关系表</button>
          <span className="ed-path" title={model.lookupPath}>
            {model.lookupPath || '未选择'}
          </span>
        </div>
        <div className="ed-field">
          <button className="ed-btn" disabled={model.running} onClick={model.pickTodayFolder}>选择当天文件目录</button>
          <span className="ed-path" title={model.todayFolder}>
            {model.todayFolder || '未选择'}
          </span>
        </div>
        <div className="ed-field">
          <button className="ed-btn" disabled={model.running} onClick={model.pickOutputDir}>选择草稿输出目录</button>
          <span className="ed-path" title={model.outputDir}>
            {model.outputDir || '未选择'}
          </span>
        </div>
      </div>
      <div className="ed-options">
        <label>
          签名名
          <input
            value={model.signatureName}
            onChange={(event) => model.setSignatureName(event.target.value)}
            disabled={model.running}
          />
        </label>
        <label className="ed-check">
          <input
            type="checkbox"
            checked={model.recursive}
            onChange={(event) => model.setRecursive(event.target.checked)}
            disabled={model.running}
          />
          递归扫描子目录
        </label>
        <label className="ed-check">
          <input
            type="checkbox"
            checked={model.downloadTracking}
            onChange={(event) => model.setDownloadTracking(event.target.checked)}
            disabled={model.running}
          />
          自动导出业务报表
        </label>
        <label className="ed-check">
          <input
            type="checkbox"
            checked={model.createOutlookDrafts}
            onChange={(event) => model.setCreateOutlookDrafts(event.target.checked)}
            disabled={model.running}
          />
          创建 Outlook 草稿
        </label>
        <label className="ed-check">
          <input
            type="checkbox"
            checked={model.exportEmlBackup}
            onChange={(event) => model.setExportEmlBackup(event.target.checked)}
            disabled={model.running}
          />
          额外导出 .eml 备份
        </label>
        <button
          className="ed-btn ed-btn-primary"
          onClick={model.run}
          disabled={
            model.running ||
            !model.configPath ||
            !model.trackingPath ||
            !model.lookupPath ||
            !model.todayFolder ||
            !model.outputDir
          }
        >
          {model.running ? '正在处理…' : model.createOutlookDrafts ? '创建草稿' : model.exportEmlBackup ? '导出 EML' : '生成汇总'}
        </button>
        {model.running && <button className="ed-btn" disabled={model.canceling} onClick={model.cancel}>
          {model.canceling ? '正在取消…' : '取消'}
        </button>}
        {model.retry && <button className="ed-btn" onClick={model.retry}>重试失败项</button>}
      </div>
    </header>
  )
}
