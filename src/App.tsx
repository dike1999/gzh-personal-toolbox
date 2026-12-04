import { useEffect, useState } from 'react'
import './App.css'
import ToolRail from './components/ToolRail'
import { TOOLS } from './shared/tools'
import type { ThemeName } from './shared/tools'
import VirtualPrintPage from './pages/virtualPrint/VirtualPrintPage'
import RunReport from './pages/virtualPrint/components/RunReport'
import HistoryPanel from './pages/virtualPrint/components/HistoryPanel'
import NotificationBar from './pages/virtualPrint/components/NotificationBar'
import { useVirtualPrint } from './pages/virtualPrint/useVirtualPrint'
import AutoRenamePage from './pages/autoRename/AutoRenamePage'

function App() {
  const [toolIndex, setToolIndex] = useState(0)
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

  const activeTool = TOOLS[toolIndex]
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
    localStorage.setItem('toolbox.railCollapsed', railCollapsed ? '1' : '0')
  }, [railCollapsed])

  return (
    <div className={`app-shell${railCollapsed ? ' is-rail-collapsed' : ''}`}>
      <ToolRail
        tools={TOOLS}
        activeIndex={toolIndex}
        disabled={virtualPrint.running}
        collapsed={railCollapsed}
        theme={theme}
        onSelect={setToolIndex}
        onThemeChange={setTheme}
        onCollapse={() => setRailCollapsed(true)}
        onExpand={() => setRailCollapsed(false)}
      />

      <main className="workspace">
        {activeTool.id === 'auto-rename' ? (
          <AutoRenamePage />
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
