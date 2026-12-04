import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import './ToolRail.css'
import {
  GearIcon,
  LockIcon,
  PanelIcon,
  PencilIcon,
  PrintIcon,
  StampIcon,
  ThemeIcon,
  ToolboxMark,
  WatermarkIcon,
} from './icons'
import type { ThemeName, ToolDefinition, ToolId } from '../shared/tools'
import { THEMES } from '../shared/tools'

const TOOL_ICONS: Record<ToolId, () => ReactElement> = {
  'virtual-print': PrintIcon,
  'watermark-print': WatermarkIcon,
  ciphertext: LockIcon,
  'auto-rename': PencilIcon,
  'auto-watermark': StampIcon,
}

interface ToolRailProps {
  tools: ToolDefinition[]
  activeIndex: number
  disabled: boolean
  collapsed: boolean
  theme: ThemeName
  onSelect: (index: number) => void
  onThemeChange: (theme: ThemeName) => void
  onCollapse: () => void
  onExpand: () => void
}

export default function ToolRail({
  tools,
  activeIndex,
  disabled,
  collapsed,
  theme,
  onSelect,
  onThemeChange,
  onCollapse,
  onExpand,
}: ToolRailProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)

  const activeTheme = THEMES.find((item) => item.id === theme) ?? THEMES[0]

  useEffect(() => {
    if (!settingsOpen) return
    function handleOutsideClick(event: MouseEvent) {
      if (!(event.target as Element).closest('.settings-wrap')) {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [settingsOpen])

  return (
    <aside className={`tool-rail${collapsed ? ' is-collapsed' : ''}`}>
      <div className="rail-brand">
        {collapsed ? (
          <button
            className="rail-expand-inline"
            onClick={onExpand}
            title="展开侧边栏"
            aria-label="展开侧边栏"
          >
            <PanelIcon />
          </button>
        ) : (
          <>
            <span className="rail-mark">
              <ToolboxMark />
            </span>
            <span className="rail-name">GZH · 个人工具箱</span>
            <button className="rail-collapse" onClick={onCollapse} title="收起侧边栏">
              <PanelIcon />
            </button>
          </>
        )}
      </div>

      <nav className="tool-nav" aria-label="小工具列表">
        {tools.map((tool, index) => {
          const active = index === activeIndex
          const open = tool.id === 'virtual-print'
          return (
            <button
              key={tool.id}
              className={`tool-entry${active ? ' is-active' : ''}`}
              onClick={() => onSelect(index)}
              disabled={disabled}
              aria-current={active ? 'page' : undefined}
              aria-label={collapsed ? tool.name : undefined}
              title={collapsed ? tool.name : undefined}
            >
              <span className="tool-entry-icon">{TOOL_ICONS[tool.id]()}</span>
              <span className="tool-entry-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="tool-entry-name">{tool.name}</span>
              {!open && <span className="tool-entry-state">待开放</span>}
            </button>
          )
        })}
      </nav>

      <div
        className="settings-wrap"
        onMouseEnter={() => setSettingsOpen(true)}
        onMouseLeave={() => {
          setSettingsOpen(false)
          setThemeMenuOpen(false)
        }}
      >
        <button
          className={`settings-trigger${settingsOpen ? ' is-open' : ''}`}
          onClick={() => setSettingsOpen(true)}
          aria-expanded={settingsOpen}
          title={collapsed ? '设置' : undefined}
          aria-label={collapsed ? '设置' : undefined}
        >
          <GearIcon />
          <span className="settings-label">设置</span>
        </button>

        {settingsOpen && (
          <div className="settings-menu">
            <div
              className="settings-theme"
              onMouseEnter={() => setThemeMenuOpen(true)}
              onMouseLeave={() => setThemeMenuOpen(false)}
            >
              <button
                className="settings-row"
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                aria-expanded={themeMenuOpen}
              >
                <span className="settings-row-label">
                  <ThemeIcon />
                  主题
                </span>
                <span className="settings-row-value">
                  {activeTheme.label}
                  <span
                    className={`settings-chevron${themeMenuOpen ? ' is-open' : ''}`}
                    aria-hidden="true"
                  />
                </span>
              </button>

              {themeMenuOpen && (
                <div className="settings-sub">
                  {THEMES.map((item) => (
                    <button
                      key={item.id}
                      className={`settings-option${item.id === theme ? ' is-active' : ''}`}
                      onClick={() => {
                        onThemeChange(item.id)
                        setThemeMenuOpen(false)
                      }}
                    >
                      <span>{item.label}</span>
                      {item.id === theme && <span aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
