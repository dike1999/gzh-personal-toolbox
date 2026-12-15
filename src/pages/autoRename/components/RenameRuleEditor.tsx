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
        <div className="rule-block-head">
          <span className="rule-title">去除</span>
          <label className="rule-enable">
            <input
              type="checkbox"
              checked={config.enableClean}
              onChange={(event) => update({ enableClean: event.target.checked })}
            />
            启用
          </label>
        </div>
        <label className="rule-check">
          <span>去除数字序号前缀</span>
          <input
            type="checkbox"
            checked={config.removeNumberPrefix}
            onChange={(event) => update({ removeNumberPrefix: event.target.checked })}
            disabled={!config.enableClean}
          />
        </label>
        <label className="rule-field">
          <span>去除指定前缀</span>
          <input
            value={config.removePrefix}
            onChange={(event) => update({ removePrefix: event.target.value })}
            disabled={!config.enableClean}
            placeholder="如：4. CH3.4.2.5 或 空格前的文字"
          />
        </label>
        <label className="rule-field">
          <span>去除指定后缀</span>
          <input
            value={config.removeSuffix}
            onChange={(event) => update({ removeSuffix: event.target.value })}
            disabled={!config.enableClean}
            placeholder="如：空格后的文字"
          />
        </label>
        <label className="rule-check">
          <span>合并多余空格</span>
          <input
            type="checkbox"
            checked={config.trimSpaces}
            onChange={(event) => update({ trimSpaces: event.target.checked })}
            disabled={!config.enableClean}
          />
        </label>
        <label className="rule-field">
          <span>删除文字</span>
          <input
            value={config.removeTexts}
            onChange={(event) => update({ removeTexts: event.target.value })}
            disabled={!config.enableClean}
            placeholder="多个用逗号分隔，如：扫描件,副本"
          />
        </label>
      </div>

      <div className="rule-block">
        <div className="rule-block-head">
          <span className="rule-title">替换</span>
          <div className="rule-block-actions">
            <label className="rule-enable">
              <input
                type="checkbox"
                checked={config.enableReplace}
                onChange={(event) => update({ enableReplace: event.target.checked })}
              />
            启用
            </label>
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
              disabled={!config.enableReplace}
            >
              + 添加规则
            </button>
          </div>
        </div>

        {config.replacements.map((replacement, index) => (
          <div className="replace-row" key={index}>
            <input
              value={replacement.find}
              disabled={!config.enableReplace}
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
              disabled={!config.enableReplace}
              onChange={(event) => {
                const next = [...config.replacements]
                next[index] = { ...replacement, to: event.target.value }
                update({ replacements: next })
              }}
              placeholder="替换为"
            />
            <select
              value={replacement.scope}
              disabled={!config.enableReplace}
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
              disabled={!config.enableReplace}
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
        <div className="rule-block-head">
          <span className="rule-title">增加</span>
          <label className="rule-enable">
            <input
              type="checkbox"
              checked={config.enableAffix}
              onChange={(event) => update({ enableAffix: event.target.checked })}
            />
            启用
          </label>
        </div>
        <div className="affix-row">
          <label className="rule-field">
            <span>前缀</span>
            <input
              value={config.prefix}
              onChange={(event) => update({ prefix: event.target.value })}
              disabled={!config.enableAffix}
              placeholder="如：2026_"
            />
          </label>
          <label className="rule-field">
            <span>后缀</span>
            <input
              value={config.suffix}
              onChange={(event) => update({ suffix: event.target.value })}
              disabled={!config.enableAffix}
              placeholder="如：_终稿"
            />
          </label>
        </div>
      </div>
    </div>
  )
}
