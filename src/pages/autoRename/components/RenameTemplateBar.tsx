import type { AutoRenameModel } from '../useAutoRename'

interface RenameTemplateBarProps {
  model: AutoRenameModel
}

export default function RenameTemplateBar({ model }: RenameTemplateBarProps) {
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
