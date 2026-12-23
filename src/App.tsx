import WorkspaceEvents from './components/WorkspaceEvents'
import { useEffect, useState } from 'react'
import './App.css'
import ToolRail from './components/ToolRail'
import { TOOLS } from './shared/tools'
import type { ThemeName, ToolId } from './shared/tools'
import VirtualPrintPage from './pages/virtualPrint/VirtualPrintPage'
import RunReport from './pages/virtualPrint/components/RunReport'
import HistoryPanel from './pages/virtualPrint/components/HistoryPanel'
import NotificationBar from './pages/virtualPrint/components/NotificationBar'
import { useVirtualPrint } from './pages/virtualPrint/useVirtualPrint'
import AutoRenamePage from './pages/autoRename/AutoRenamePage'
import AutoWatermarkPage from './pages/autoWatermark/AutoWatermarkPage'
import DocRenamePage from './pages/docRename/DocRenamePage'
import SpArchivePage from './pages/spArchive/SpArchivePage'
import EmailDraftPage from './pages/emailDraft/EmailDraftPage'
import AppConfigPage from './pages/appConfig/AppConfigPage'
import CiphertextPage from './pages/ciphertext/CiphertextPage'
import FileComparePage from './pages/fileCompare/FileComparePage'
import { useAppConfig } from './pages/appConfig/useAppConfig'
import CommandPalette from './components/CommandPalette'

const activeToolKey = 'toolbox.activeTool'

function initialToolId(): ToolId {
  try {
    const saved = sessionStorage.getItem(activeToolKey)
    return TOOLS.find(tool => tool.id === saved)?.id ?? 'virtual-print'
  } catch {
    return 'virtual-print'
  }
}

function App() {
  const [activeToolId, setActiveToolId] = useState<ToolId>(initialToolId)
  const [visited, setVisited] = useState<ToolId[]>(() => [activeToolId])
  const [toolOrder, setToolOrder] = useState<ToolId[]>(() => {
    try {
      const raw = localStorage.getItem('toolbox.toolOrder')
      const saved = raw ? (JSON.parse(raw) as ToolId[]) : []
      const known = TOOLS.map((tool) => tool.id)
      const valid = saved.filter((id, index) => known.includes(id) && saved.indexOf(id) === index)
      const preferred: ToolId[] = ['doc-rename', 'sp-archive', 'email-draft', 'app-config']
      const ordered: ToolId[] = preferred.every((id) => valid.includes(id))
        ? valid
        : [...preferred, ...valid.filter((id) => !preferred.includes(id))]
      return [...ordered, ...known.filter((id) => !ordered.includes(id))]
    } catch {
      return TOOLS.map((tool) => tool.id)
    }
  })
  const [theme, setTheme] = useState<ThemeName>(() => {
    const saved = localStorage.getItem('toolbox.theme')
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved
    if (saved === 'warm') return 'light'
    return 'light'
  })
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const [railCollapsed, setRailCollapsed] = useState(
    () => localStorage.getItem('toolbox.railCollapsed') === '1',
  )
  const [paletteOpen, setPaletteOpen] = useState(false)
  const virtualPrint = useVirtualPrint()
  const appConfig = useAppConfig()

  const orderedTools = toolOrder
    .map((id) => TOOLS.find((tool) => tool.id === id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
  const activeTool = TOOLS.find((tool) => tool.id === activeToolId) ?? TOOLS[0]
  const isVirtualPrint = activeTool.id === 'virtual-print'
  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    localStorage.setItem('toolbox.theme', theme)
  }, [theme, resolvedTheme])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function handleChange(event: MediaQueryListEvent) {
      setSystemDark(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    document.title = activeTool.name
    try {
      sessionStorage.setItem(activeToolKey, activeTool.id)
    } catch {
      // Navigation still works when session storage is unavailable.
    }
  }, [activeTool])

  useEffect(() => {
    localStorage.setItem('toolbox.toolOrder', JSON.stringify(toolOrder))
  }, [toolOrder])

  useEffect(() => {
    localStorage.setItem('toolbox.railCollapsed', railCollapsed ? '1' : '0')
  }, [railCollapsed])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
      if (event.key === 'Escape') setPaletteOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  const pages = {
    'doc-rename': <DocRenamePage />,
    'sp-archive': <SpArchivePage />,
    'email-draft': <EmailDraftPage />,
    'app-config': <AppConfigPage model={appConfig} />,
    'auto-rename': <AutoRenamePage />,
    'auto-watermark': <AutoWatermarkPage />,
    ciphertext: <CiphertextPage />,
    'file-compare': <FileComparePage />,
    'virtual-print': <VirtualPrintPage vm={virtualPrint} />,
  }
  function selectTool(id: ToolId) {
    setVisited(prev => prev.includes(id) ? prev : [...prev, id])
    setActiveToolId(id)
  }

  return (
    <div className={`app-shell${railCollapsed ? ' is-rail-collapsed' : ''}`}>
      <ToolRail
        tools={orderedTools}
        activeToolId={activeTool.id}
        collapsed={railCollapsed}
        theme={theme}
        onSelect={selectTool}
        onReorder={(order) => {
          setToolOrder(order)
          localStorage.setItem('toolbox.toolOrder', JSON.stringify(order))
        }}
        onThemeChange={setTheme}
        onCollapse={() => setRailCollapsed(true)}
        onExpand={() => setRailCollapsed(false)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      {visited.map(id => (
        <main key={id} hidden={activeToolId !== id} className="workspace" data-tool={id}>
          {pages[id]}
        </main>
      ))}
      <WorkspaceEvents active={activeToolId} select={selectTool} />

      {isVirtualPrint && <RunReport vm={virtualPrint} />}
      {isVirtualPrint && <HistoryPanel vm={virtualPrint} />}
      {isVirtualPrint && <NotificationBar vm={virtualPrint} />}

      <CommandPalette
        open={paletteOpen}
        tools={orderedTools}
        activeToolId={activeTool.id}
        theme={theme}
        railCollapsed={railCollapsed}
        onClose={() => setPaletteOpen(false)}
        onSelectTool={selectTool}
        onThemeChange={setTheme}
        onToggleRail={() => setRailCollapsed((collapsed) => !collapsed)}
      />
    </div>
  )
}

export default App
