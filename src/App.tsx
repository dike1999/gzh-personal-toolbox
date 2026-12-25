import WorkspaceEvents from './components/WorkspaceEvents'
import TaskFeedbackBridge from './components/TaskFeedbackBridge'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import './App.css'
import ToolRail from './components/ToolRail'
import { TOOLS } from './shared/tools'
import type { ThemeName, ToolId } from './shared/tools'
import VirtualPrintPage from './pages/virtualPrint/VirtualPrintPage'
import RunReport from './pages/virtualPrint/components/RunReport'
import HistoryPanel from './pages/virtualPrint/components/HistoryPanel'
import NotificationBar from './pages/virtualPrint/components/NotificationBar'
import { useVirtualPrint } from './pages/virtualPrint/useVirtualPrint'
import { useAppConfig } from './pages/appConfig/useAppConfig'
import CommandPalette from './components/CommandPalette'
import { Maximize2, Minimize2 } from 'lucide-react'
import { isEditableTarget } from './hooks/useToolShortcuts'

const PAGE_LOADERS = {
  'auto-rename': () => import('./pages/autoRename/AutoRenamePage'),
  'auto-watermark': () => import('./pages/autoWatermark/AutoWatermarkPage'),
  'doc-rename': () => import('./pages/docRename/DocRenamePage'),
  'sp-archive': () => import('./pages/spArchive/SpArchivePage'),
  'email-draft': () => import('./pages/emailDraft/EmailDraftPage'),
  'app-config': () => import('./pages/appConfig/AppConfigPage'),
  ciphertext: () => import('./pages/ciphertext/CiphertextPage'),
  'file-compare': () => import('./pages/fileCompare/FileComparePage'),
} as const

const AutoRenamePage = lazy(PAGE_LOADERS['auto-rename'])
const AutoWatermarkPage = lazy(PAGE_LOADERS['auto-watermark'])
const DocRenamePage = lazy(PAGE_LOADERS['doc-rename'])
const SpArchivePage = lazy(PAGE_LOADERS['sp-archive'])
const EmailDraftPage = lazy(PAGE_LOADERS['email-draft'])
const AppConfigPage = lazy(PAGE_LOADERS['app-config'])
const CiphertextPage = lazy(PAGE_LOADERS['ciphertext'])
const FileComparePage = lazy(PAGE_LOADERS['file-compare'])

const activeToolKey = 'toolbox.activeTool'
const focusPosKey = 'toolbox.focusTogglePosition'

interface FocusPosition {
  x: number
  y: number
}

function readFocusPosition(): FocusPosition | null {
  try {
    const raw = localStorage.getItem(focusPosKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<FocusPosition>
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null
    if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null
    return { x: parsed.x, y: parsed.y }
  } catch {
    return null
  }
}

function clampFocusPosition(x: number, y: number, width: number, height: number): FocusPosition {
  const margin = 6
  return {
    x: Math.min(Math.max(margin, x), Math.max(margin, window.innerWidth - width - margin)),
    y: Math.min(Math.max(margin, y), Math.max(margin, window.innerHeight - height - margin)),
  }
}

function persistFocusPosition(position: FocusPosition): void {
  try {
    localStorage.setItem(focusPosKey, JSON.stringify(position))
  } catch {
    return
  }
}

function PageLoading() {
  return (
    <div className="workspace-loading" role="status" aria-live="polite">
      <span className="workspace-loading-spinner" aria-hidden="true" />
      <span>正在加载工具…</span>
    </div>
  )
}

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
  const [focusMode, setFocusMode] = useState(false)
  const [focusPos, setFocusPos] = useState<FocusPosition | null>(readFocusPosition)
  const [focusDragging, setFocusDragging] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const virtualPrint = useVirtualPrint()
  const appConfig = useAppConfig()
  const prefetchedRef = useRef(new Set<string>())
  const focusBtnRef = useRef<HTMLButtonElement>(null)
  const focusPosRef = useRef<FocusPosition | null>(focusPos)
  const focusDragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const suppressFocusClickRef = useRef(false)

  const prefetchTool = useCallback((id: ToolId) => {
    if (id === 'virtual-print' || prefetchedRef.current.has(id)) return
    prefetchedRef.current.add(id)
    const load = PAGE_LOADERS[id]
    if (!load) return
    void load().catch(() => prefetchedRef.current.delete(id))
  }, [])

  const orderedTools = toolOrder
    .map((id) => TOOLS.find((tool) => tool.id === id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
  const activeTool = TOOLS.find((tool) => tool.id === activeToolId) ?? TOOLS[0]
  const isVirtualPrint = activeTool.id === 'virtual-print'
  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  const clampFocusToViewport = useCallback((position: FocusPosition): FocusPosition => {
    const button = focusBtnRef.current
    return clampFocusPosition(
      position.x,
      position.y,
      button?.offsetWidth ?? 72,
      button?.offsetHeight ?? 30,
    )
  }, [])

  useEffect(() => {
    function clampCurrent() {
      const current = focusPosRef.current
      if (!current) return
      const next = clampFocusToViewport(current)
      if (next.x === current.x && next.y === current.y) return
      focusPosRef.current = next
      setFocusPos(next)
      persistFocusPosition(next)
    }
    clampCurrent()
    window.addEventListener('resize', clampCurrent)
    return () => window.removeEventListener('resize', clampCurrent)
  }, [clampFocusToViewport])

  useEffect(() => {
    const current = focusPosRef.current
    if (!current) return
    const next = clampFocusToViewport(current)
    if (next.x === current.x && next.y === current.y) return
    focusPosRef.current = next
    setFocusPos(next)
    persistFocusPosition(next)
  }, [focusMode, clampFocusToViewport])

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
  }, [activeToolId])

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
    let cancelled = false
    let timer: number | undefined
    let idleId: number | undefined
    const ids = Object.keys(PAGE_LOADERS) as Array<Exclude<ToolId, 'virtual-print'>>
    let index = 0
    const schedule = () => {
      if (cancelled || index >= ids.length) return
      const run = () => {
        if (cancelled) return
        prefetchTool(ids[index])
        index += 1
        timer = window.setTimeout(schedule, 120)
      }
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(run, { timeout: 1500 })
      } else {
        timer = window.setTimeout(run, 800)
      }
    }
    timer = window.setTimeout(schedule, 500)
    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId)
    }
  }, [prefetchTool])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
      if (event.key === 'Escape') setPaletteOpen(false)
      if (isEditableTarget(event.target)) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && !event.altKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        window.dispatchEvent(new CustomEvent(event.shiftKey ? 'toolbox:redo' : 'toolbox:undo', { detail: { scope: activeToolId } }))
      } else if (event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        window.dispatchEvent(new CustomEvent('toolbox:redo', { detail: { scope: activeToolId } }))
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [activeToolId])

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
  function handleFocusPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    const origin = focusPosRef.current ?? { x: rect.left, y: rect.top }
    focusDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
      moved: false,
    }
    suppressFocusClickRef.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function handleFocusPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = focusDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return
      drag.moved = true
      setFocusDragging(true)
    }
    const next = clampFocusPosition(
      drag.originX + dx,
      drag.originY + dy,
      event.currentTarget.offsetWidth,
      event.currentTarget.offsetHeight,
    )
    focusPosRef.current = next
    setFocusPos(next)
  }
  function handleFocusPointerEnd(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = focusDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    focusDragRef.current = null
    setFocusDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (!drag.moved) return
    suppressFocusClickRef.current = true
    window.setTimeout(() => {
      suppressFocusClickRef.current = false
    }, 60)
    const current = focusPosRef.current
    if (!current) return
    const next = clampFocusPosition(
      current.x,
      current.y,
      event.currentTarget.offsetWidth,
      event.currentTarget.offsetHeight,
    )
    focusPosRef.current = next
    setFocusPos(next)
    persistFocusPosition(next)
  }
  function handleFocusClick() {
    if (suppressFocusClickRef.current) return
    setFocusMode((value) => !value)
  }

  return (
    <div className={`app-shell${railCollapsed ? ' is-rail-collapsed' : ''}${focusMode ? ' is-focus-mode' : ''}`}>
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
        onPrefetch={prefetchTool}
      />

      {visited.map(id => (
        <main key={id} hidden={activeToolId !== id} className="workspace" data-tool={id}>
          <Suspense fallback={<PageLoading />}>{pages[id]}</Suspense>
        </main>
      ))}
      <WorkspaceEvents active={activeToolId} select={selectTool} />
      <TaskFeedbackBridge />

      <button
        ref={focusBtnRef}
        className={`focus-toggle${focusDragging ? ' is-dragging' : ''}`}
        type="button"
        onClick={handleFocusClick}
        onPointerDown={handleFocusPointerDown}
        onPointerMove={handleFocusPointerMove}
        onPointerUp={handleFocusPointerEnd}
        onPointerCancel={handleFocusPointerEnd}
        style={focusPos ? { left: focusPos.x, top: focusPos.y, right: 'auto', bottom: 'auto' } : undefined}
        aria-pressed={focusMode}
        title={focusMode ? '退出专注模式（可拖动）' : '进入专注模式（可拖动）'}
      >
        {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        <span>{focusMode ? '退出专注' : '专注'}</span>
      </button>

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
