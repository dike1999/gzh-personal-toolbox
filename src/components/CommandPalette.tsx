import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CornerDownLeft, PanelLeft, Search, SunMoon, Wrench } from 'lucide-react'
import './CommandPalette.css'
import type { ThemeName, ToolDefinition, ToolId } from '../shared/tools'

interface Command {
  id: string
  label: string
  group: string
  hint?: string
  keywords?: string
  run: () => void
}

interface CommandPaletteProps {
  open: boolean
  tools: ToolDefinition[]
  activeToolId: ToolId
  theme: ThemeName
  railCollapsed: boolean
  onClose: () => void
  onSelectTool: (id: ToolId) => void
  onThemeChange: (theme: ThemeName) => void
  onToggleRail: () => void
}

export default function CommandPalette({
  open,
  tools,
  activeToolId,
  theme,
  railCollapsed,
  onClose,
  onSelectTool,
  onThemeChange,
  onToggleRail,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const commands = useMemo<Command[]>(() => {
    const result: Command[] = tools.map((tool) => ({
      id: `tool:${tool.id}`,
      label: tool.name,
      group: '工具',
      hint: tool.id === activeToolId ? '当前' : undefined,
      keywords: tool.id,
      run: () => {
        onSelectTool(tool.id)
        onClose()
      },
    }))
    const themes: Array<[ThemeName, string]> = [
      ['light', '浅色'],
      ['dark', '深色'],
      ['system', '跟随系统'],
    ]
    for (const [id, label] of themes) {
      result.push({
        id: `theme:${id}`,
        label: `切换主题：${label}`,
        group: '外观',
        hint: theme === id ? '当前' : undefined,
        keywords: 'theme appearance dark light system 主题',
        run: () => {
          onThemeChange(id)
          onClose()
        },
      })
    }
    result.push({
      id: 'rail:toggle',
      label: railCollapsed ? '展开侧边栏' : '收起侧边栏',
      group: '布局',
      keywords: 'rail sidebar layout 侧边栏',
      run: () => {
        onToggleRail()
        onClose()
      },
    })
    return result
  }, [tools, activeToolId, theme, railCollapsed, onSelectTool, onThemeChange, onToggleRail, onClose])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter((command) =>
      `${command.label} ${command.group} ${command.keywords ?? ''}`.toLowerCase().includes(q),
    )
  }, [commands, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelected(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    setSelected((current) => Math.min(current, Math.max(filtered.length - 1, 0)))
  }, [filtered.length])

  useEffect(() => {
    if (open) inputRef.current?.closest('.cmd-panel')?.querySelector('.is-selected')
      ?.scrollIntoView({ block: 'nearest' })
  }, [open, selected, query])

  if (!open) return null

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((current) => (filtered.length ? (current + 1) % filtered.length : 0))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((current) =>
        filtered.length ? (current - 1 + filtered.length) % filtered.length : 0,
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      filtered[selected]?.run()
    }
  }

  return (
    <div className="cmd-overlay" role="dialog" aria-modal="true" aria-label="命令面板">
      <button className="cmd-backdrop" onClick={onClose} aria-label="关闭命令面板" />
      <div className="cmd-panel">
        <div className="cmd-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder="搜索工具、主题或布局命令…"
            aria-label="搜索命令"
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmd-list">
          {filtered.length === 0 ? (
            <div className="cmd-empty">没有匹配的命令</div>
          ) : (
            filtered.map((command, index) => {
              const Icon = command.group === '工具' ? Wrench : command.group === '外观' ? SunMoon : PanelLeft
              const showGroup =
                index === 0 || filtered[index - 1]?.group !== command.group
              return (
                <Fragment key={command.id}>
                  {showGroup && <div className="cmd-group">{command.group}</div>}
                  <button
                    key={command.id}
                    className={`cmd-item${index === selected ? ' is-selected' : ''}`}
                    onMouseMove={() => setSelected(index)}
                    onClick={command.run}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="cmd-item-label">{command.label}</span>
                    {command.hint && <Check size={16} aria-label={command.hint} />}
                    {index === selected && <CornerDownLeft size={15} aria-hidden="true" />}
                  </button>
                </Fragment>
              )
            })
          )}
        </div>
        <footer className="cmd-foot">
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span className="cmd-foot-brand">GZH Workbench</span>
        </footer>
      </div>
    </div>
  )
}
