import type { RenameConfig } from '../useAutoRename'

interface RenameRuleEditorProps {
  config: RenameConfig
  onChange: (next: RenameConfig) => void
}

export default function RenameRuleEditor({ config, onChange }: RenameRuleEditorProps) {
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
