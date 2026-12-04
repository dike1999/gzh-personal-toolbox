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

function App() {
  const [toolIndex, setToolIndex] = useState(0)
  const [theme, setTheme] = useState<ThemeName>(() =>
    localStorage.getItem('toolbox.theme') === 'warm' ? 'warm' : 'dark',
  )
  const virtualPrint = useVirtualPrint()

  const activeTool = TOOLS[toolIndex]
  const isVirtualPrint = activeTool.id === 'virtual-print'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('toolbox.theme', theme)
  }, [theme])

  useEffect(() => {
    document.title = activeTool.name
  }, [activeTool])

  return (
    <div className="app-shell">
      <ToolRail
        tools={TOOLS}
        activeIndex={toolIndex}
        disabled={virtualPrint.running}
        theme={theme}
        onSelect={setToolIndex}
        onThemeChange={setTheme}
      />

      <main className="workspace">
        {isVirtualPrint ? (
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
