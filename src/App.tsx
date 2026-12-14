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
import { useAppConfig } from './pages/appConfig/useAppConfig'

function App() {
  const [activeToolId, setActiveToolId] = useState<ToolId>('virtual-print')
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
  }, [activeTool])

  useEffect(() => {
    localStorage.setItem('toolbox.toolOrder', JSON.stringify(toolOrder))
  }, [toolOrder])

  useEffect(() => {
    localStorage.setItem('toolbox.railCollapsed', railCollapsed ? '1' : '0')
  }, [railCollapsed])

  return (
    <div className={`app-shell${railCollapsed ? ' is-rail-collapsed' : ''}`}>
      <ToolRail
        tools={orderedTools}
        activeToolId={activeTool.id}
        disabled={virtualPrint.running}
        collapsed={railCollapsed}
        theme={theme}
        onSelect={setActiveToolId}
        onReorder={(order) => {
          setToolOrder(order)
          localStorage.setItem('toolbox.toolOrder', JSON.stringify(order))
        }}
        onThemeChange={setTheme}
        onCollapse={() => setRailCollapsed(true)}
        onExpand={() => setRailCollapsed(false)}
      />

      <main className="workspace">
        {activeTool.id === 'doc-rename' ? (
          <DocRenamePage />
        ) : activeTool.id === 'sp-archive' ? (
          <SpArchivePage />
        ) : activeTool.id === 'email-draft' ? (
          <EmailDraftPage />
        ) : activeTool.id === 'app-config' ? (
          <AppConfigPage model={appConfig} />
        ) : activeTool.id === 'auto-rename' ? (
          <AutoRenamePage />
        ) : activeTool.id === 'auto-watermark' ? (
          <AutoWatermarkPage />
        ) : isVirtualPrint ? (
          <VirtualPrintPage vm={virtualPrint} />
        ) : (
          <div className="blank-page" />
        )}
      </main>

      {isVirtualPrint && <RunReport vm={virtualPrint} />}
      {isVirtualPrint && <HistoryPanel vm={virtualPrint} />}
      {isVirtualPrint && <NotificationBar vm={virtualPrint} />}
    </div>
  )
}

export default App
