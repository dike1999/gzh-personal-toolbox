import { History, Printer } from 'lucide-react'
import './VirtualPrintPage.css'
import PrintPreview from './components/PrintPreview'
import PrintSettings from './components/PrintSettings'
import type { VirtualPrintModel } from './useVirtualPrint'
import { useToolShortcuts } from '../../hooks/useToolShortcuts'

export default function VirtualPrintPage({ vm }: { vm: VirtualPrintModel }) {
  useToolShortcuts('virtual-print', {
    open: vm.running ? undefined : vm.handlePickFiles,
    start: vm.running ? undefined : vm.handleStart,
    cancel: vm.running ? vm.cancel : undefined,
  })
  return (
    <div className="vp-workspace">
      <header className="vp-top">
        <Printer size={21} />
        <h1>虚拟打印</h1>
        <button aria-expanded={vm.historyOpen} onClick={vm.toggleHistory} disabled={vm.running}>
          <History size={17} />处理历史{vm.history.length > 0 && <b>{vm.history.length}</b>}
        </button>
      </header>
      <div
        className={`workspace-body${vm.draggingSplit ? ' is-resizing' : ''}`}
        style={{ '--settings-width': `${vm.settingsWidth}px` } as React.CSSProperties}
      >
        <PrintPreview vm={vm} />
        <div
          className={`splitter${vm.draggingSplit ? ' is-dragging' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整设置面板宽度"
          tabIndex={0}
          onPointerDown={vm.handleSplitterPointerDown}
          onKeyDown={vm.handleSplitterKeyDown}
          onLostPointerCapture={vm.stopDraggingSplit}
          onDoubleClick={vm.resetSplit}
        />
        <PrintSettings vm={vm} />
      </div>
    </div>
  )
}
