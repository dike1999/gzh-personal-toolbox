import { useEffect, useState } from 'react'
import './App.css'
import VirtualPrintPage from './pages/virtualPrint/VirtualPrintPage'
import RunReport from './pages/virtualPrint/components/RunReport'
import HistoryPanel from './pages/virtualPrint/components/HistoryPanel'
import NotificationBar from './pages/virtualPrint/components/NotificationBar'
import { useVirtualPrint } from './pages/virtualPrint/useVirtualPrint'

type ThemeName = 'light' | 'dark' | 'system'

function readTheme(): ThemeName {
  const saved = localStorage.getItem('toolbox.theme')
  if (saved === 'dark' || saved === 'light' || saved === 'system') return saved
  return 'light'
}

function App() {
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const virtualPrint = useVirtualPrint()

  const theme = readTheme()
  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
  }, [resolvedTheme])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function handleChange(event: MediaQueryListEvent) {
      setSystemDark(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    document.title = '虚拟打印工具'
  }, [])

  return (
    <div className="app-shell">
      <main className="workspace">
        <VirtualPrintPage vm={virtualPrint} />
      </main>

      <RunReport vm={virtualPrint} />
      <HistoryPanel vm={virtualPrint} />
      <NotificationBar vm={virtualPrint} />
    </div>
  )
}

export default App
