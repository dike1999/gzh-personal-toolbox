import TaskCenter from './TaskCenter'
import { taskLabels, useTasks } from '../hooks/useToolTask'
import { useState } from 'react'
import {
  Archive, FileDiff, FilePenLine, GripVertical, Layers, LockKeyhole, Mail, Monitor, Moon,
  PanelLeftClose, PanelLeftOpen, PencilLine, Printer, Search, Settings2, Stamp, Sun,
} from 'lucide-react'
import './ToolRail.css'
import type { ThemeName, ToolDefinition, ToolId } from '../shared/tools'
import { THEMES } from '../shared/tools'

const TOOL_ICONS = {
  'doc-rename': FilePenLine,
  'sp-archive': Archive,
  'email-draft': Mail,
  'app-config': Settings2,
  'virtual-print': Printer,
  ciphertext: LockKeyhole,
  'auto-rename': PencilLine,
  'auto-watermark': Stamp,
  'file-compare': FileDiff,
}

const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor }

const AVAILABLE_TOOLS: ToolId[] = [
  'doc-rename',
  'sp-archive',
  'email-draft',
  'app-config',
  'virtual-print',
  'auto-rename',
  'auto-watermark',
  'ciphertext',
  'file-compare',
]

interface ToolRailProps {
  tools: ToolDefinition[]
  activeToolId: ToolId
  collapsed: boolean
  theme: ThemeName
  onSelect: (id: ToolId) => void
  onReorder: (order: ToolId[]) => void
  onThemeChange: (theme: ThemeName) => void
  onCollapse: () => void
  onExpand: () => void
  onOpenPalette: () => void
  onPrefetch?: (id: ToolId) => void
}

export default function ToolRail({
  tools,
  activeToolId,
  collapsed,
  theme,
  onSelect,
  onReorder,
  onThemeChange,
  onCollapse,
  onExpand,
  onOpenPalette,
  onPrefetch,
}: ToolRailProps) {
  const tasks = useTasks()
  const [draggingId, setDraggingId] = useState<ToolId | null>(null)
  const [dropTargetId, setDropTargetId] = useState<ToolId | null>(null)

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
        {!collapsed && <>
          <span className="rail-mark"><Layers size={22} /></span>
          <span className="rail-name">GZH 工具箱</span>
        </>}
        <button
          className="rail-collapse" onClick={collapsed ? onExpand : onCollapse}
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      <button className="rail-command" onClick={onOpenPalette} title="打开命令面板" aria-label="搜索工具">
        <Search size={16} />
        {!collapsed && <><span>搜索工具</span><kbd>{/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd></>}
      </button>
      {!collapsed && <div className="rail-section">全部工具<span>{tools.length}</span></div>}

      <nav className="tool-nav" aria-label="小工具列表">
        {tools.map((tool) => {
          const task = tasks.find(t => t.tool === tool.id)
          const Icon = TOOL_ICONS[tool.id]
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
              onMouseEnter={() => { if (open) onPrefetch?.(tool.id) }}
              onFocus={() => { if (open) onPrefetch?.(tool.id) }}
              disabled={!open}
              aria-current={active ? 'page' : undefined}
              aria-label={collapsed ? tool.name : undefined}
              title={collapsed ? tool.name : undefined}
              draggable={open}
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
              <Icon size={18} strokeWidth={1.8} />
              {!collapsed && <>
                <span className="tool-entry-name">{tool.name}</span>
                {task ? <span className={'rail-task is-' + task.state} title={taskLabels[task.state]}>
                  {task.state === 'running' && task.total ? Math.floor(100 * (task.done ?? 0) / task.total) + '%' : taskLabels[task.state]}
                </span> : <GripVertical className="rail-grip" size={14} aria-hidden="true" />}
              </>}
              {!open && <span className="tool-entry-state">待开放</span>}
            </button>
          )
        })}
      </nav>

      <TaskCenter collapsed={collapsed} select={onSelect} />
      <div className="rail-themes" role="group" aria-label="外观">
        {THEMES.map(({ id, label }) => {
          const Icon = THEME_ICONS[id]
          return (
            <button key={id} aria-pressed={theme === id} title={label} aria-label={label}
              onClick={() => onThemeChange(id)}>
              <Icon size={16} />
              {!collapsed && <span>{id === 'system' ? '系统' : label}</span>}
            </button>
          )
        })}
      </div>
    </aside>
  )
}
