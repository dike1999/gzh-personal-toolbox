import { useEffect, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import './ToolRail.css'
import {
  ArchiveBoxIcon,
  DocumentRenameIcon,
  LockIcon,
  MailDraftIcon,
  PanelIcon,
  PencilIcon,
  PrintIcon,
  SearchIcon,
  StampIcon,
  ThemeIcon,
  ToolboxMark,
  WatermarkIcon,
} from './icons'
import settingIcon from '../assets/setting.png'
import type { ThemeName, ToolDefinition, ToolId } from '../shared/tools'
import { THEMES } from '../shared/tools'

const TOOL_ICONS: Record<ToolId, () => ReactElement> = {
  'doc-rename': DocumentRenameIcon,
  'sp-archive': ArchiveBoxIcon,
  'email-draft': MailDraftIcon,
  'app-config': () => <img className="settings-icon" src={settingIcon} alt="" />,
  'virtual-print': PrintIcon,
  'watermark-print': WatermarkIcon,
  ciphertext: LockIcon,
  'auto-rename': PencilIcon,
  'auto-watermark': StampIcon,
}

const AVAILABLE_TOOLS: ToolId[] = [
  'doc-rename',
  'sp-archive',
  'email-draft',
  'app-config',
  'virtual-print',
  'auto-rename',
  'auto-watermark',
]

interface ToolRailProps {
  tools: ToolDefinition[]
  activeToolId: ToolId
  disabled: boolean
  collapsed: boolean
  theme: ThemeName
  onSelect: (id: ToolId) => void
  onReorder: (order: ToolId[]) => void
  onThemeChange: (theme: ThemeName) => void
  onCollapse: () => void
  onExpand: () => void
  onOpenPalette: () => void
}

export default function ToolRail({
  tools,
  activeToolId,
  disabled,
  collapsed,
  theme,
  onSelect,
  onReorder,
  onThemeChange,
  onCollapse,
  onExpand,
  onOpenPalette,
}: ToolRailProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [draggingId, setDraggingId] = useState<ToolId | null>(null)
  const [dropTargetId, setDropTargetId] = useState<ToolId | null>(null)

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

  function handleDrop(targetId: ToolId) {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null)
      setDropTargetId(null)
      return
    }
    const order = tools.map((tool) => tool.id)
    const from = order.indexOf(draggingId)
    const to = order.indexOf(targetId)
    if (from < 0 || to < 0) return
    const [moved] = order.splice(from, 1)
    order.splice(to, 0, moved)
    onReorder(order)
    setDraggingId(null)
    setDropTargetId(null)
  }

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

      <button className="rail-command" onClick={onOpenPalette} title="打开命令面板">
        <SearchIcon />
        <span className="rail-command-label">搜索或跳转</span>
        <kbd>⌘K</kbd>
      </button>

      <nav className="tool-nav" aria-label="小工具列表">
        {tools.map((tool, index) => {
          const active = tool.id === activeToolId
          const open = AVAILABLE_TOOLS.includes(tool.id)
          const dragging = tool.id === draggingId
          const dropTarget = tool.id === dropTargetId && tool.id !== draggingId
          return (
            <button
              key={tool.id}
              className={`tool-entry${active ? ' is-active' : ''}${
                dragging ? ' is-dragging' : ''
              }${dropTarget ? ' is-drop-target' : ''}`}
              onClick={() => onSelect(tool.id)}
              disabled={disabled}
              aria-current={active ? 'page' : undefined}
              aria-label={collapsed ? tool.name : undefined}
              title={collapsed ? tool.name : undefined}
              style={{ '--nav-index': index } as CSSProperties}
              draggable={!disabled}
              onDragStart={(event) => {
                setDraggingId(tool.id)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', tool.id)
              }}
              onDragOver={(event) => {
                if (!draggingId || draggingId === tool.id) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTargetId(tool.id)
              }}
              onDragLeave={() => {
                if (dropTargetId === tool.id) setDropTargetId(null)
              }}
              onDrop={(event) => {
                event.preventDefault()
                handleDrop(tool.id)
              }}
              onDragEnd={() => {
                setDraggingId(null)
                setDropTargetId(null)
              }}
            >
              <span className="tool-entry-icon">{TOOL_ICONS[tool.id]()}</span>
              <span className="tool-entry-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="tool-entry-name">{tool.name}</span>
              {!open && <span className="tool-entry-state">待开放</span>}
            </button>
          )
        })}
      </nav>

      <div className="rail-live">
        <span className="rail-live-dot" />
        <span>本地工作台</span>
        <span className="rail-live-state">就绪</span>
      </div>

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
          <img className="settings-icon" src={settingIcon} alt="" />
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
