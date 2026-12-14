import type {
  LegacyConfigShape,
  LegacyUserProfileConfig,
  RaClassificationRule,
  RaProcessColumns,
  RaProcessSettings,
} from '../../../shared/types'
import { useState } from 'react'
import type { AppConfigModel } from '../useAppConfig'
import './ConfigVisualEditor.css'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <label className="cv-field">
      <span>{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  )
}

function TextArea({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  rows?: number
}) {
  return (
    <label className="cv-field cv-field-block">
      <span>{label}</span>
      <textarea rows={rows} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

export default function ConfigVisualEditor({ model }: { model: AppConfigModel }) {
  const [newArchiveKey, setNewArchiveKey] = useState('')
  const [newArchiveValue, setNewArchiveValue] = useState('')
  const [activeAnchor, setActiveAnchor] = useState('visual-profile')
  const legacy = model.legacyDraft
  const profiles = legacy.user_profiles ?? {}
  const username = model.username || Object.keys(profiles)[0] || ''
  const profile: LegacyUserProfileConfig = profiles[username] ?? {}
  const site = (legacy.site ?? {}) as Record<string, unknown>
  const keywords = legacy.keywords ?? []
  const ra = model.raDraft

  function patchLegacy(mutator: (next: LegacyConfigShape) => void) {
    const next = clone(legacy)
    mutator(next)
    model.updateLegacyDraft(next)
  }

  function patchProfile(patch: Partial<LegacyUserProfileConfig>) {
    if (!username) return
    patchLegacy((next) => {
      next.user_profiles = next.user_profiles ?? {}
      next.user_profiles[username] = { ...(next.user_profiles[username] ?? {}), ...patch }
    })
  }

  function patchSite(patch: Record<string, unknown>) {
    patchLegacy((next) => {
      next.site = { ...(next.site ?? {}), ...patch }
    })
  }

  function patchRa(patch: Partial<RaProcessSettings>) {
    if (!ra) return
    model.updateRaDraft({ ...ra, ...patch })
  }

  function patchColumns(patch: (columns: RaProcessColumns) => void) {
    if (!ra) return
    const columns = clone(ra.columns)
    patch(columns)
    model.updateRaDraft({ ...ra, columns })
  }

  function patchTemplate(key: string, value: string) {
    const templates = { ...(profile.email_templates ?? {}) }
    templates[key] = value
    patchProfile({ email_templates: templates })
  }

  const emptyRa = (): RaProcessSettings => ({
    projectUrl: '',
    trackingUrl: '',
    archiveFolderMap: {},
    fiscalYearSuffix: '',
    columns: {
      project: '',
      path: '',
      type: '',
      upload: '',
      dest: '',
      archive: '',
      exec: '',
      tracking: {
        ou: 0,
        ra: 0,
        accept: 0,
        reviewDate: 0,
        preReview: 0,
        correctionPairs: [],
        correctionNames: [],
        acceptDateKeywords: [],
        projectNoKeywords: [],
      },
      lookup: { ouSheet: '', ouKey: '', ouValues: [], raSheet: '', raKey: '', raValues: [] },
    },
    classification: [],
    summaryHeaders: [],
    trackingFileName: '',
    dateLabels: {},
    summaryFilePattern: '',
    outputFilePattern: '',
    subjectPattern: '',
    subjectCombinedPattern: '',
    paymentSuffix: '',
    matchModeLabels: {},
  })

  function patchRule(index: number, patch: Partial<RaClassificationRule>) {
    if (!ra) return
    const classification = ra.classification.map((rule, ruleIndex) =>
      ruleIndex === index ? { ...rule, ...patch } : rule,
    )
    model.updateRaDraft({ ...ra, classification })
  }

  function jump(id: string) {
    setActiveAnchor(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="cv-layout">
      <nav className="cv-nav" aria-label="配置快捷导航">
        <button className={activeAnchor === 'visual-profile' ? 'is-active' : ''} onClick={() => jump('visual-profile')}>用户与路径</button>
        <button className={activeAnchor === 'visual-general' ? 'is-active' : ''} onClick={() => jump('visual-general')}>关键词与浏览器</button>
        <button className={activeAnchor === 'visual-templates' ? 'is-active' : ''} onClick={() => jump('visual-templates')}>邮件模板</button>
        <button className={activeAnchor === 'visual-rules' ? 'is-active' : ''} onClick={() => jump('visual-rules')}>业务流程规则</button>
        {ra && (
          <>
            <span className="cv-nav-group">规则明细</span>
            <button className={`cv-nav-sub${activeAnchor === 'visual-archive' ? ' is-active' : ''}`} onClick={() => jump('visual-archive')}>归档目录映射</button>
            <button className={`cv-nav-sub${activeAnchor === 'visual-columns' ? ' is-active' : ''}`} onClick={() => jump('visual-columns')}>Excel 列设置</button>
            <button className={`cv-nav-sub${activeAnchor === 'visual-classification' ? ' is-active' : ''}`} onClick={() => jump('visual-classification')}>分类规则</button>
            <button className={`cv-nav-sub${activeAnchor === 'visual-headers' ? ' is-active' : ''}`} onClick={() => jump('visual-headers')}>汇总列</button>
          </>
        )}
      </nav>

      <div className="cv-root">
      <section className="cv-section" id="visual-profile">
        <h3>用户与路径</h3>
        <div className="cv-grid">
          <Field
            label="递交追踪路径"
            value={String(profile.submission_tracker_path ?? '')}
            onChange={(value) => patchProfile({ submission_tracker_path: value })}
          />
          <Field
            label="批件维护追踪路径"
            value={String(profile.approval_tracker_path ?? '')}
            onChange={(value) => patchProfile({ approval_tracker_path: value })}
          />
          <Field
            label="查找关系表路径"
            value={String(profile.people_mapping_path ?? '')}
            onChange={(value) => patchProfile({ people_mapping_path: value })}
          />
          <Field
            label="当天文件目录"
            value={String(profile.today_file_folder ?? '')}
            onChange={(value) => patchProfile({ today_file_folder: value })}
          />
          <Field
            label="Chrome 下载目录"
            value={String(profile.chrome_download_dir ?? '')}
            onChange={(value) => patchProfile({ chrome_download_dir: value })}
          />
          <Field
            label="存档根目录"
            value={String(profile.archive_base_prefix ?? '')}
            onChange={(value) => patchProfile({ archive_base_prefix: value })}
          />
          <Field
            label="公司子目录"
            value={String(profile.archive_company_folder ?? '')}
            onChange={(value) => patchProfile({ archive_company_folder: value })}
          />
          <Field
            label="签名名"
            value={String(profile.signature_name ?? '')}
            onChange={(value) => patchProfile({ signature_name: value })}
          />
        </div>
        <TextArea
          label="签名 HTML"
          value={String(profile.signature_html_default ?? '')}
          onChange={(value) => patchProfile({ signature_html_default: value })}
          rows={4}
        />
        {username && (
          <TextArea
            label={`专属签名 HTML（signature_html_${username.toLowerCase()}）`}
            value={String(profile[`signature_html_${username.toLowerCase()}`] ?? '')}
            onChange={(value) =>
              patchProfile({ [`signature_html_${username.toLowerCase()}`]: value })
            }
            rows={4}
          />
        )}
      </section>

      <section className="cv-section" id="visual-general">
        <h3>关键词与浏览器</h3>
        <TextArea
          label="公司关键词（每行一个）"
          value={keywords.join('\n')}
          onChange={(value) =>
            patchLegacy((next) => {
              next.keywords = value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
            })
          }
          rows={4}
        />
        <div className="cv-grid">
          <Field
            label="Chrome 可执行文件"
            value={String(site.chrome_executable ?? '')}
            onChange={(value) => patchSite({ chrome_executable: value })}
          />
          <Field
            label="Chrome 用户目录"
            value={String(site.chrome_user_data_folder ?? '')}
            onChange={(value) => patchSite({ chrome_user_data_folder: value })}
          />
        </div>
      </section>

      <section className="cv-section" id="visual-templates">
        <h3>邮件模板</h3>
        {['receipt_payment_template', 'receipt_only_template', 'single_template'].map((key) => (
          <TextArea
            key={key}
            label={key}
            value={String(profile.email_templates?.[key] ?? '')}
            onChange={(value) => patchTemplate(key, value)}
            rows={5}
          />
        ))}
      </section>

      <section className="cv-section" id="visual-rules">
        <div className="cv-section-title">
          <h3>业务流程规则</h3>
          {!ra && (
            <button className="cv-btn cv-btn-primary" onClick={() => model.updateRaDraft(emptyRa())}>
              创建空规则
            </button>
          )}
        </div>
        {!ra ? (
          <p className="cv-hint">尚未导入业务规则，可在代码模式粘贴 JSON，或创建空规则后填写。</p>
        ) : (
          <>
            <div className="cv-grid">
              <Field label="项目列表 URL" value={ra.projectUrl} onChange={(value) => patchRa({ projectUrl: value })} />
              <Field label="业务报表 URL" value={ra.trackingUrl} onChange={(value) => patchRa({ trackingUrl: value })} />
              <Field label="财年目录后缀" value={ra.fiscalYearSuffix} onChange={(value) => patchRa({ fiscalYearSuffix: value })} />
              <Field label="业务报表固定文件名" value={ra.trackingFileName} onChange={(value) => patchRa({ trackingFileName: value })} />
              <Field label="汇总文件名 pattern" value={ra.summaryFilePattern} onChange={(value) => patchRa({ summaryFilePattern: value })} />
              <Field label="输出文件名 pattern" value={ra.outputFilePattern} onChange={(value) => patchRa({ outputFilePattern: value })} />
              <Field label="主题 pattern" value={ra.subjectPattern ?? ''} onChange={(value) => patchRa({ subjectPattern: value })} />
              <Field label="合并主题 pattern" value={ra.subjectCombinedPattern ?? ''} onChange={(value) => patchRa({ subjectCombinedPattern: value })} />
              <Field label="缴费后缀" value={ra.paymentSuffix ?? ''} onChange={(value) => patchRa({ paymentSuffix: value })} />
            </div>

            <h4 id="visual-archive">归档目录映射</h4>
            {Object.entries(ra.archiveFolderMap).map(([key, value]) => (
              <div className="cv-row" key={key}>
                <input value={key} readOnly />
                <input
                  value={value}
                  onChange={(event) => {
                    const map = { ...ra.archiveFolderMap, [key]: event.target.value }
                    patchRa({ archiveFolderMap: map })
                  }}
                />
                <button
                  className="cv-btn"
                  onClick={() => {
                    const map = { ...ra.archiveFolderMap }
                    delete map[key]
                    patchRa({ archiveFolderMap: map })
                  }}
                >
                  删除
                </button>
              </div>
            ))}
            <div className="cv-row">
              <input
                value={newArchiveKey}
                placeholder="文件类型"
                onChange={(event) => setNewArchiveKey(event.target.value)}
              />
              <input
                value={newArchiveValue}
                placeholder="目标子目录"
                onChange={(event) => setNewArchiveValue(event.target.value)}
              />
              <button
                className="cv-btn"
                disabled={!newArchiveKey.trim() || !newArchiveValue.trim()}
                onClick={() => {
                  patchRa({
                    archiveFolderMap: {
                      ...ra.archiveFolderMap,
                      [newArchiveKey.trim()]: newArchiveValue.trim(),
                    },
                  })
                  setNewArchiveKey('')
                  setNewArchiveValue('')
                }}
              >
                添加映射
              </button>
            </div>

            <h4 id="visual-columns">Excel 列设置</h4>
            <div className="cv-grid">
              {(['project', 'path', 'type', 'upload', 'dest', 'archive', 'exec'] as const).map((key) => (
                <Field
                  key={key}
                  label={`列 ${key}`}
                  value={ra.columns[key]}
                  onChange={(value) => patchColumns((columns) => { columns[key] = value })}
                />
              ))}
              {(['ou', 'ra', 'accept', 'reviewDate', 'preReview'] as const).map((key) => (
                <label className="cv-field" key={key}>
                  <span>业务表列号 {key}</span>
                  <input
                    type="number"
                    value={ra.columns.tracking[key]}
                    onChange={(event) =>
                      patchColumns((columns) => {
                        columns.tracking[key] = Number(event.target.value)
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="cv-grid">
              <Field
                label="受理日期关键词（逗号分隔）"
                value={(ra.columns.tracking.acceptDateKeywords ?? []).join(',')}
                onChange={(value) =>
                  patchColumns((columns) => {
                    columns.tracking.acceptDateKeywords = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
                  })
                }
              />
              <Field
                label="项目编号关键词（逗号分隔）"
                value={(ra.columns.tracking.projectNoKeywords ?? []).join(',')}
                onChange={(value) =>
                  patchColumns((columns) => {
                    columns.tracking.projectNoKeywords = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
                  })
                }
              />
              <Field
                label="补正列对（如 41,42;47,48）"
                value={ra.columns.tracking.correctionPairs.map((pair) => pair.join(',')).join(';')}
                onChange={(value) =>
                  patchColumns((columns) => {
                    columns.tracking.correctionPairs = value
                      .split(';')
                      .map((pair) => pair.split(',').map((item) => Number(item.trim())) as [number, number])
                      .filter((pair) => pair.length === 2 && pair.every(Number.isFinite))
                  })
                }
              />
              <Field
                label="补正列名称（逗号分隔）"
                value={(ra.columns.tracking.correctionNames ?? []).join(',')}
                onChange={(value) =>
                  patchColumns((columns) => {
                    columns.tracking.correctionNames = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
                  })
                }
              />
              <Field
                label="OU 表名"
                value={ra.columns.lookup.ouSheet}
                onChange={(value) => patchColumns((columns) => { columns.lookup.ouSheet = value })}
              />
              <Field
                label="OU Key 列"
                value={ra.columns.lookup.ouKey}
                onChange={(value) => patchColumns((columns) => { columns.lookup.ouKey = value })}
              />
              <Field
                label="OU 值列（逗号分隔）"
                value={ra.columns.lookup.ouValues.join(',')}
                onChange={(value) => patchColumns((columns) => {
                  columns.lookup.ouValues = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
                })}
              />
              <Field
                label="RA 表名"
                value={ra.columns.lookup.raSheet}
                onChange={(value) => patchColumns((columns) => { columns.lookup.raSheet = value })}
              />
              <Field
                label="RA Key 列"
                value={ra.columns.lookup.raKey}
                onChange={(value) => patchColumns((columns) => { columns.lookup.raKey = value })}
              />
              <Field
                label="RA 值列（逗号分隔）"
                value={ra.columns.lookup.raValues.join(',')}
                onChange={(value) => patchColumns((columns) => {
                  columns.lookup.raValues = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
                })}
              />
              <Field label="日期标签-受理" value={ra.dateLabels?.receipt ?? ''} onChange={(value) => patchRa({ dateLabels: { ...ra.dateLabels, receipt: value } })} />
              <Field label="日期标签-审评" value={ra.dateLabels?.review ?? ''} onChange={(value) => patchRa({ dateLabels: { ...ra.dateLabels, review: value } })} />
              <Field label="日期标签-预审查" value={ra.dateLabels?.preReview ?? ''} onChange={(value) => patchRa({ dateLabels: { ...ra.dateLabels, preReview: value } })} />
              <Field label="日期标签-补正兜底" value={ra.dateLabels?.correctionFallback ?? ''} onChange={(value) => patchRa({ dateLabels: { ...ra.dateLabels, correctionFallback: value } })} />
              <Field label="匹配方式标签-受理" value={ra.matchModeLabels?.acceptance ?? ''} onChange={(value) => patchRa({ matchModeLabels: { ...ra.matchModeLabels, acceptance: value } })} />
              <Field label="匹配方式标签-补正" value={ra.matchModeLabels?.correction ?? ''} onChange={(value) => patchRa({ matchModeLabels: { ...ra.matchModeLabels, correction: value } })} />
            </div>

            <h4 id="visual-classification">分类规则</h4>
            {ra.classification.map((rule, index) => (
              <div className="cv-rule" key={`${rule.type}-${index}`}>
                <Field label="类型" value={rule.type} onChange={(value) => patchRule(index, { type: value })} />
                <label className="cv-field">
                  <span>角色</span>
                  <select
                    value={rule.role}
                    onChange={(event) => patchRule(index, { role: event.target.value as RaClassificationRule['role'] })}
                  >
                    <option value="receipt">receipt</option>
                    <option value="payment">payment</option>
                    <option value="correction">correction</option>
                    <option value="review">review</option>
                    <option value="preReview">preReview</option>
                  </select>
                </label>
                <Field
                  label="关键词（逗号分隔）"
                  value={rule.keywords.join(',')}
                  onChange={(value) => patchRule(index, { keywords: value.split(/[,，]/).map((item) => item.trim()).filter(Boolean) })}
                />
                <Field
                  label="Key 长度"
                  value={String(rule.keyLength ?? '')}
                  onChange={(value) => patchRule(index, { keyLength: value ? Number(value) : undefined })}
                />
                <button
                  className="cv-btn"
                  onClick={() => patchRa({ classification: ra.classification.filter((_, i) => i !== index) })}
                >
                  删除规则
                </button>
              </div>
            ))}
            <button
              className="cv-btn"
              onClick={() =>
                patchRa({
                  classification: [
                    ...ra.classification,
                    { type: '', role: 'receipt', keywords: [], keyMode: 'firstN', keyLength: 10 },
                  ],
                })
              }
            >
              添加规则
            </button>

            <h4 id="visual-headers">汇总列（顺序即 Excel 顺序）</h4>
            {ra.summaryHeaders.map((header, index) => (
              <div className="cv-row" key={`${header}-${index}`}>
                <input
                  value={header}
                  onChange={(event) => {
                    const headers = [...ra.summaryHeaders]
                    headers[index] = event.target.value
                    patchRa({ summaryHeaders: headers })
                  }}
                />
                <button
                  className="cv-btn"
                  onClick={() => patchRa({ summaryHeaders: ra.summaryHeaders.filter((_, i) => i !== index) })}
                >
                  删除
                </button>
              </div>
            ))}
            <button
              className="cv-btn"
              onClick={() => patchRa({ summaryHeaders: [...ra.summaryHeaders, ''] })}
            >
              添加汇总列
            </button>
          </>
        )}
      </section>
      </div>
    </div>
  )
}
