import './AppConfigPage.css'
import type { AppConfigModel } from './useAppConfig'
import ConfigVisualEditor from './components/ConfigVisualEditor'

function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3 12s3.2-5 9-5 9 5 9 5-3.2 5-9 5S3 12 3 12Z" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

function CodeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="m9 5-5 7 5 7" />
      <path d="m15 5 5 7-5 7" />
    </svg>
  )
}

export default function AppConfigPage({ model }: { model: AppConfigModel }) {
  const profiles = model.result?.profiles ?? []

  return (
    <div className="cfg-page">
      <header className="cfg-header">
        <div className="cfg-banner">
          敏感配置只保存在本机应用存储，不写入源码、不随安装包分发
        </div>
        <div className="cfg-storage">
          <span>应用存储</span>
          <code>{model.result?.storagePath || '加载中…'}</code>
          <button className="cfg-btn" onClick={model.importAll}>导入完整配置</button>
          <button className="cfg-btn" onClick={model.exportSettings}>导出配置</button>
          <button className="cfg-btn" onClick={model.reload}>重新读取</button>
          <div className="cfg-mode" role="tablist" aria-label="配置视图">
            <button
              className={model.viewMode === 'json' ? 'is-active' : ''}
              onClick={() => model.setViewMode('json')}
              title="配置模式"
              aria-label="配置模式"
            >
              <CodeIcon />
              <span>配置</span>
            </button>
            <button
              className={model.viewMode === 'visual' ? 'is-active' : ''}
              onClick={() => model.setViewMode('visual')}
              title="可视化模式"
              aria-label="可视化模式"
            >
              <EyeIcon />
              <span>可视化</span>
            </button>
          </div>
        </div>
        <div className="cfg-row">
          <button className="cfg-btn cfg-btn-primary" onClick={model.importLegacy}>
            导入 config.json
          </button>
          <label className="cfg-user">
            当前用户
            <select
              value={model.username}
              onChange={(event) => model.setUsername(event.target.value)}
              disabled={!profiles.length}
            >
              <option value="">自动匹配</option>
              {profiles.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button className="cfg-btn" onClick={model.importRaProcess}>导入规则 JSON</button>
          <button className="cfg-btn cfg-btn-primary" onClick={model.save} disabled={model.saving}>
            {model.saving ? '保存中…' : '保存到应用存储'}
          </button>
          {model.message && <span className="cfg-ok">{model.message}</span>}
          {model.error && <span className="cfg-error">{model.error}</span>}
        </div>
      </header>

      {model.viewMode === 'visual' ? (
        <ConfigVisualEditor model={model} />
      ) : (
        <>
          <section className="cfg-section cfg-grow">
            <div className="cfg-section-head">
              <h3>用户与路径 JSON</h3>
              <span>{model.result?.settings.legacyConfig ? '已导入' : '未导入'}</span>
            </div>
            <textarea
              className="cfg-json"
              value={model.legacyText}
              onChange={(event) => model.setLegacyText(event.target.value)}
              placeholder='{ "user_profiles": { "username": { ... } } }'
              spellCheck={false}
            />
          </section>
          <section className="cfg-section cfg-grow">
            <div className="cfg-section-head">
              <h3>业务流程规则 JSON</h3>
              <span>{model.result?.settings.raProcess ? '已配置' : '未配置'}</span>
            </div>
            <textarea
              className="cfg-json"
              value={model.raText}
              onChange={(event) => model.setRaText(event.target.value)}
              placeholder='{ "projectUrl": "...", "trackingUrl": "...", "columns": {}, "classification": [], "summaryHeaders": [] }'
              spellCheck={false}
            />
          </section>
        </>
      )}
    </div>
  )
}
