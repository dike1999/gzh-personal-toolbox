import { useEffect, useState } from 'react'
import './AppConfigPage.css'
import type { AppConfigModel } from './useAppConfig'
import ConfigVisualEditor from './components/ConfigVisualEditor'
import JsonModuleEditor from './components/JsonModuleEditor'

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
  const [moduleErrors, setModuleErrors] = useState<Record<string, string>>({})
  const [activeCodeAnchor, setActiveCodeAnchor] = useState('cfg-user')
  const legacy = model.legacyDraft
  const ra = model.raDraft
  const currentProfile = legacy.user_profiles?.[model.username] ?? {}

  useEffect(() => {
    setModuleErrors({})
  }, [model.result?.settings])

  const hasModuleError = Object.values(moduleErrors).some(Boolean)

  function setModuleError(key: string, message: string) {
    setModuleErrors((current) => ({ ...current, [key]: message }))
  }

  function patchLegacy(key: string, next: unknown) {
    model.updateLegacyDraft({ ...legacy, [key]: next })
  }

  const {
    site: _site,
    keywords: _keywords,
    user_profiles: _profiles,
    ...legacyOther
  } = legacy
  void _site
  void _keywords
  void _profiles

  function patchLegacyOther(next: unknown) {
    model.updateLegacyDraft({
      ...(next && typeof next === 'object' ? (next as Record<string, unknown>) : {}),
      site: legacy.site,
      keywords: legacy.keywords,
      user_profiles: legacy.user_profiles,
    })
  }

  function patchCurrentProfile(next: unknown) {
    if (!model.username || !next || typeof next !== 'object') return
    patchLegacy('user_profiles', {
      ...(legacy.user_profiles ?? {}),
      [model.username]: next,
    })
  }

  function patchCurrentEmailTemplates(next: unknown) {
    if (!model.username || !next || typeof next !== 'object') return
    patchCurrentProfile({
      ...currentProfile,
      email_templates: next,
    })
  }

  function patchRa(patch: Record<string, unknown>) {
    if (!ra) return
    model.updateRaDraft({ ...ra, ...patch })
  }

  const raUrls = ra
    ? {
        projectUrl: ra.projectUrl,
        trackingUrl: ra.trackingUrl,
        fiscalYearSuffix: ra.fiscalYearSuffix,
        trackingFileName: ra.trackingFileName,
        summaryFilePattern: ra.summaryFilePattern,
        outputFilePattern: ra.outputFilePattern,
        subjectPattern: ra.subjectPattern,
        subjectCombinedPattern: ra.subjectCombinedPattern,
        paymentSuffix: ra.paymentSuffix,
      }
    : {}

  function patchRaUrls(next: unknown) {
    if (!ra || !next || typeof next !== 'object') return
    patchRa(next as Record<string, unknown>)
  }

  function jumpCode(id: string) {
    setActiveCodeAnchor(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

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
          <button
            className="cfg-btn cfg-btn-primary"
            onClick={model.save}
            disabled={model.saving || (model.viewMode === 'json' && hasModuleError)}
          >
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
          <div className="cv-layout cfg-code-layout">
            <nav className="cv-nav" aria-label="配置模块导航">
              {[
                ['cfg-user', '用户与路径'],
                ['cfg-general', '关键词与浏览器'],
                ['cfg-templates', '邮件模板'],
                ['cfg-rules', '业务流程规则'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  className={activeCodeAnchor === id ? 'is-active' : ''}
                  onClick={() => jumpCode(id)}
                >
                  {label}
                </button>
              ))}
              {ra && (
                <>
                  <span className="cv-nav-group">规则明细</span>
                  {[
                    ['cfg-archive', '归档目录映射'],
                    ['cfg-columns', 'Excel 列设置'],
                    ['cfg-classification', '分类规则'],
                    ['cfg-headers', '汇总列'],
                    ['cfg-labels', '日期与标签'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      className={`cv-nav-sub${activeCodeAnchor === id ? ' is-active' : ''}`}
                      onClick={() => jumpCode(id)}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}
              <span className="cv-nav-group">高级</span>
              <button
                className={`cv-nav-sub${activeCodeAnchor === 'cfg-advanced' ? ' is-active' : ''}`}
                onClick={() => jumpCode('cfg-advanced')}
              >
                高级配置
              </button>
            </nav>

            <div className="cv-root cfg-code-sections">
              <section id="cfg-user" className="cfg-code-section">
                <header>
                  <h3>用户与路径</h3>
                  <p>当前用户的路径、签名与联系人配置</p>
                </header>
                <JsonModuleEditor
                  title={`用户配置 · ${model.username || '自动匹配'}`}
                  description="user_profiles[当前用户]"
                  value={currentProfile}
                  rows={18}
                  onChange={patchCurrentProfile}
                  onError={(message) => setModuleError('currentProfile', message)}
                />
              </section>

              <section id="cfg-general" className="cfg-code-section">
                <header>
                  <h3>关键词与浏览器</h3>
                  <p>公司关键词与 Chrome 启动参数</p>
                </header>
                <div className="cfg-module-grid">
                  <JsonModuleEditor
                    title="公司关键词"
                    description="config.keywords"
                    value={legacy.keywords ?? []}
                    rows={7}
                    onChange={(next) => patchLegacy('keywords', next)}
                    onError={(message) => setModuleError('keywords', message)}
                  />
                  <JsonModuleEditor
                    title="站点与浏览器"
                    description="config.site"
                    value={legacy.site ?? {}}
                    rows={11}
                    onChange={(next) => patchLegacy('site', next)}
                    onError={(message) => setModuleError('site', message)}
                  />
                </div>
              </section>

              <section id="cfg-templates" className="cfg-code-section">
                <header>
                  <h3>邮件模板</h3>
                  <p>当前用户的 subject / body 模板</p>
                </header>
                <JsonModuleEditor
                  title="邮件模板"
                  description="user_profiles[当前用户].email_templates"
                  value={currentProfile.email_templates ?? {}}
                  rows={12}
                  onChange={patchCurrentEmailTemplates}
                  onError={(message) => setModuleError('templates', message)}
                />
              </section>

              <section id="cfg-rules" className="cfg-code-section">
                <header>
                  <h3>业务流程规则</h3>
                  <p>页面地址、列位置、分类与汇总格式</p>
                </header>
                {ra ? (
                  <div className="cfg-module-grid">
                    <div id="cfg-urls" className="cfg-code-block">
                      <JsonModuleEditor
                        title="业务地址与文件名"
                        description="raProcess · URL / patterns"
                        value={raUrls}
                        rows={11}
                        onChange={patchRaUrls}
                        onError={(message) => setModuleError('raUrls', message)}
                      />
                    </div>
                    <div id="cfg-archive" className="cfg-code-block">
                      <JsonModuleEditor
                        title="归档目录映射"
                        description="raProcess.archiveFolderMap"
                        value={ra.archiveFolderMap}
                        rows={2}
                        onChange={(next) => patchRa({ archiveFolderMap: next })}
                        onError={(message) => setModuleError('raArchive', message)}
                      />
                    </div>
                    <div id="cfg-columns" className="cfg-code-block">
                      <JsonModuleEditor
                        title="Excel 列配置"
                        description="raProcess.columns"
                        value={ra.columns}
                        rows={18}
                        onChange={(next) => patchRa({ columns: next })}
                        onError={(message) => setModuleError('raColumns', message)}
                      />
                    </div>
                    <div id="cfg-classification" className="cfg-code-block">
                      <JsonModuleEditor
                        title="分类规则"
                        description="raProcess.classification"
                        value={ra.classification}
                        rows={15}
                        onChange={(next) => patchRa({ classification: next })}
                        onError={(message) => setModuleError('raClassification', message)}
                      />
                    </div>
                    <div id="cfg-headers" className="cfg-code-block">
                      <JsonModuleEditor
                        title="汇总列"
                        description="raProcess.summaryHeaders · 顺序即 Excel 顺序"
                        value={ra.summaryHeaders}
                        rows={10}
                        onChange={(next) => patchRa({ summaryHeaders: next })}
                        onError={(message) => setModuleError('raHeaders', message)}
                      />
                    </div>
                    <div id="cfg-labels" className="cfg-code-block">
                      <JsonModuleEditor
                        title="日期与匹配标签"
                        description="raProcess.dateLabels / matchModeLabels"
                        value={{
                          dateLabels: ra.dateLabels ?? {},
                          matchModeLabels: ra.matchModeLabels ?? {},
                        }}
                        rows={12}
                        onChange={(next) => {
                          if (!next || typeof next !== 'object') return
                          const labels = next as Record<string, unknown>
                          patchRa({
                            dateLabels: labels.dateLabels,
                            matchModeLabels: labels.matchModeLabels,
                          })
                        }}
                        onError={(message) => setModuleError('raLabels', message)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="cfg-modules-empty">
                    <strong>尚未导入业务流程规则</strong>
                    <p>可视化模式可创建空规则，或使用顶部「导入规则 JSON」。</p>
                  </div>
                )}
              </section>

              <section id="cfg-advanced" className="cfg-code-section">
                <header>
                  <h3>高级配置</h3>
                  <p>全部用户与其他顶层字段；通常无需修改</p>
                </header>
                <div className="cfg-module-grid">
                  <JsonModuleEditor
                    title="全部用户配置"
                    description="config.user_profiles"
                    value={legacy.user_profiles ?? {}}
                    rows={20}
                    onChange={(next) => patchLegacy('user_profiles', next)}
                    onError={(message) => setModuleError('userProfiles', message)}
                  />
                  <JsonModuleEditor
                    title="其它顶层配置"
                    description="除 site / keywords / user_profiles 外的字段"
                    value={legacyOther}
                    rows={12}
                    onChange={patchLegacyOther}
                    onError={(message) => setModuleError('legacyOther', message)}
                  />
                </div>
              </section>
            </div>
          </div>
          <p className="cfg-modules-note">
            导入 / 导出仍使用完整 <code>sensitive-settings.json</code>；这里的模块保存时会合并回同一个大 JSON。
          </p>
          {hasModuleError && <p className="cfg-error">存在格式错误的 JSON 模块，修正后才能保存。</p>}
        </>
      )}
    </div>
  )
}
