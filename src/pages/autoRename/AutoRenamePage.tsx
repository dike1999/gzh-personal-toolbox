import './AutoRenamePage.css'
import type { RenameConfig, RenamePreviewRow, RenameTemplate } from './useAutoRename'
import { useAutoRename } from './useAutoRename'

function DiffName({ before, after }: { before: string; after: string }) {
  if (before === after) return <span>{before}</span>

  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1
  }
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }

  return (
    <span className="rename-diff">
      {after.slice(0, start)}
      <mark>{after.slice(start, endAfter + 1)}</mark>
      {after.slice(endAfter + 1)}
    </span>
  )
}

function TemplateBar({
  model,
}: {
  model: ReturnType<typeof useAutoRename>
}) {
  const templates = model.templates
    .filter((template) => template.category === model.templateCategory)
    .sort((a, b) => b.uses - a.uses || b.updatedAt - a.updatedAt)

  return (
    <div className="template-bar">
      <div className="template-tabs">
        <button
          className={model.templateCategory === 'remove' ? 'is-active' : ''}
          onClick={() => model.setTemplateCategory('remove')}
        >
          去除模板
        </button>
        <button
          className={model.templateCategory === 'replace' ? 'is-active' : ''}
          onClick={() => model.setTemplateCategory('replace')}
        >
          替换模板
        </button>
      </div>

      <div className="template-list">
        {templates.length === 0 && <span className="template-empty">还没有模板</span>}
        {templates.map((template) => (
          <span className="template-chip" key={template.id}>
            <button
              className="template-apply"
              onClick={() => model.applyTemplate(template)}
              title={`应用 ${template.name} · 已用 ${template.uses} 次`}
            >
              {template.name}
            </button>
            <button
              className="template-delete"
              onClick={() => model.deleteTemplate(template.id)}
              title="删除模板"
            >
              ×
            </button>
          </span>
        ))}
      </div>

      <div className="template-save">
        <input
          className="template-name"
          value={model.templateName}
          onChange={(event) => model.setTemplateName(event.target.value)}
          placeholder="模板名称"
        />
        <button className="btn-clear" onClick={model.saveTemplate}>
          存为模板
        </button>
      </div>
    </div>
  )
}

function RuleEditor({
  config,
  onChange,
}: {
  config: RenameConfig
  onChange: (next: RenameConfig) => void
}) {
  function update(patch: Partial<RenameConfig>) {
    onChange({ ...config, ...patch })
  }

  return (
    <div className="rename-rules">
      <div className="rule-block">
        <span className="rule-title">清理</span>
        <label className="rule-check">
          <span>去除数字序号前缀（如 1.4.1.4）</span>
          <input
            type="checkbox"
            checked={config.removeNumberPrefix}
            onChange={(event) => update({ removeNumberPrefix: event.target.checked })}
          />
        </label>
        <label className="rule-check">
          <span>合并多余空格</span>
          <input
            type="checkbox"
            checked={config.trimSpaces}
            onChange={(event) => update({ trimSpaces: event.target.checked })}
          />
        </label>
        <label className="rule-field">
          <span>删除文字</span>
          <input
            value={config.removeTexts}
            onChange={(event) => update({ removeTexts: event.target.value })}
            placeholder="多个用逗号分隔，如：扫描件,副本"
          />
        </label>
      </div>

      <div className="rule-block">
        <div className="rule-block-head">
          <span className="rule-title">替换</span>
          <button
            className="status-link"
            onClick={() =>
              update({
                replacements: [
                  ...config.replacements,
                  { find: '', to: '', scope: 'partial' },
                ],
              })
            }
          >
            + 添加规则
          </button>
        </div>

        {config.replacements.map((replacement, index) => (
          <div className="replace-row" key={index}>
            <input
              value={replacement.find}
              onChange={(event) => {
                const next = [...config.replacements]
                next[index] = { ...replacement, find: event.target.value }
                update({ replacements: next })
              }}
              placeholder="文件名包含"
            />
            <span className="replace-arrow">→</span>
            <input
              value={replacement.to}
              onChange={(event) => {
                const next = [...config.replacements]
                next[index] = { ...replacement, to: event.target.value }
                update({ replacements: next })
              }}
              placeholder="替换为"
            />
            <select
              value={replacement.scope}
              onChange={(event) => {
                const next = [...config.replacements]
                next[index] = {
                  ...replacement,
                  scope: event.target.value as 'partial' | 'whole',
                }
                update({ replacements: next })
              }}
            >
              <option value="partial">只替换该词</option>
              <option value="whole">整个文件名替换</option>
            </select>
            <button
              className="rule-remove"
              onClick={() =>
                update({
                  replacements: config.replacements.filter((_, i) => i !== index),
                })
              }
              title="删除规则"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="rule-block">
        <span className="rule-title">前缀 / 后缀</span>
        <div className="affix-row">
          <label className="rule-field">
            <span>前缀</span>
            <input
              value={config.prefix}
              onChange={(event) => update({ prefix: event.target.value })}
              placeholder="如：2026_"
            />
          </label>
          <label className="rule-field">
            <span>后缀</span>
            <input
              value={config.suffix}
              onChange={(event) => update({ suffix: event.target.value })}
              placeholder="如：_终稿"
            />
          </label>
        </div>
      </div>
    </div>
  )
}

function PreviewTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
}: {
  rows: RenamePreviewRow[]
  selected: Record<string, boolean>
  onToggle: (from: string) => void
  onToggleAll: (checked: boolean) => void
}) {
  const allChecked = rows.length > 0 && rows.every((row) => selected[row.from])

  return (
    <section className="rename-preview">
      <header className="preview-head">
        <label className="preview-check-all">
          <input
            type="checkbox"
            checked={allChecked}
            onChange={(event) => onToggleAll(event.target.checked)}
          />
          <span>全选</span>
        </label>
        <span className="preview-count">
          {rows.filter((row) => row.changed).length} 个文件将改名
        </span>
      </header>

      {rows.length === 0 ? (
        <div className="preview-empty">
          <span>先选择文件或文件夹</span>
          <span>规则会实时套用到文件名上</span>
        </div>
      ) : (
        <div className="preview-table">
          <div className="preview-table-head">
            <span />
            <span>重命名前</span>
            <span>重命名后</span>
          </div>
          <ul className="preview-list">
            {rows.map((row) => (
              <li
                key={row.from}
                className={`preview-row${row.changed ? ' is-changed' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(selected[row.from])}
                  onChange={() => onToggle(row.from)}
                  disabled={!row.changed}
                />
                <span className="preview-before" title={row.from}>
                  {row.fromName}
                </span>
                <span className="preview-after" title={row.to}>
                  {row.changed ? (
                    <>
                      <DiffName before={row.fromName} after={row.toName} />
                      {row.duplicate && <span className="duplicate-tag">自动编号</span>}
                    </>
                  ) : (
                    row.toName
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function SmartPanel({ templates }: { templates: RenameTemplate[] }) {
  return (
    <section className="smart-panel">
      <div className="smart-copy">
        <h3>按内容识别并重命名</h3>
        <p>
          读取 PDF 文本层，命中「注册证 / 技术要求 / 技术要求变更对比表」等关键词后，
          用规则生成文件名；也可把识别出的字段（如注册证编号、产品名称）写入文件名。
        </p>
        <ul>
          <li>识别字段：关键词、证号、产品名称、日期</li>
          <li>命名模板：{'{字段}_{日期}.pdf'}</li>
          <li>识别失败的文件保留原名并单独列出</li>
        </ul>
        <p className="smart-note">
          该模式依赖 PDF 文本提取与 OCR，正在接入。当前可先用「规则重命名」完成等价流程。
        </p>
      </div>

      <div className="smart-rules">
        <span className="rule-title">识别模板</span>
        <div className="smart-rule-row">
          <span>文件名包含「技术要求变更对比表」</span>
          <span>→</span>
          <span>技术要求变更对比表</span>
        </div>
        <div className="smart-rule-row">
          <span>文件名包含「注册证」</span>
          <span>→</span>
          <span>license</span>
        </div>
        <p className="smart-hint">
          已保存 {templates.length} 个重命名模板；智能识别会复用同一套模板与预览机制。
        </p>
      </div>
    </section>
  )
}

export default function AutoRenamePage() {
  const model = useAutoRename()
  const changedRows = model.preview.filter((row) => row.changed)
  const executable = changedRows.filter((row) => model.selected[row.from]).length

  return (
    <div className="rename-page">
      <header className="rename-header">
        <div className="submode-tabs">
          <button
            className={model.submode === 'rules' ? 'is-active' : ''}
            onClick={() => model.setSubmode('rules')}
          >
            规则重命名
          </button>
          <button
            className={model.submode === 'smart' ? 'is-active' : ''}
            onClick={() => model.setSubmode('smart')}
          >
            智能识别
          </button>
        </div>

        <div className="rename-source">
          <button className="btn-clear" onClick={model.pickFiles} disabled={model.running}>
            选择文件
          </button>
          <button className="btn-clear" onClick={model.pickFolder} disabled={model.running}>
            选择文件夹
          </button>
          {model.files.length > 0 && (
            <button className="status-link" onClick={model.clearFiles} disabled={model.running}>
              清空
            </button>
          )}
          <span className="rename-source-count">
            {model.files.length > 0
              ? `${model.files.length} 个文件${model.folderPath ? ` · ${model.folderPath}` : ''}`
              : '未选择文件'}
          </span>
        </div>
      </header>

      {model.submode === 'rules' ? (
        <>
          <TemplateBar model={model} />

          <div className="rename-body">
            <RuleEditor config={model.config} onChange={model.setConfig} />

            <PreviewTable
              rows={model.preview}
              selected={model.selected}
              onToggle={model.toggleRow}
              onToggleAll={model.toggleAll}
            />
          </div>

          <footer className="rename-foot">
            {model.error && <span className="rename-error">{model.error}</span>}
            {model.result && (
              <span className="rename-result">
                已重命名 {model.result.renamed} / {model.result.total}
                {model.result.failed > 0 ? ` · 失败 ${model.result.failed}` : ''}
              </span>
            )}
            <button
              className="btn-primary"
              onClick={model.execute}
              disabled={model.running || executable === 0}
            >
              {model.running ? '正在重命名…' : `执行重命名（${executable}）`}
            </button>
          </footer>
        </>
      ) : (
        <SmartPanel templates={model.templates} />
      )}
    </div>
  )
}
