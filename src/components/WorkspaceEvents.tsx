import { useEffect, useState } from 'react'
import { Files, X } from 'lucide-react'
import { canDrop, importDrop } from '../hooks/useFileQueue'
import { loadTasks, notify, useTasks } from '../hooks/useToolTask'
import type { ToolId } from '../shared/tools'
import './WorkspaceEvents.css'

type Notice = { message: string; tool?: ToolId }

export default function WorkspaceEvents({ active, select }: { active: ToolId; select: (id: ToolId) => void }) {
  const [notice, setNotice] = useState<Notice>()
  const [dragging, setDragging] = useState(false)
  const [dropCount, setDropCount] = useState(0)
  const busy = useTasks().some(task => task.state === 'running')

  useEffect(() => {
    const receive = (event: Event) => setNotice((event as CustomEvent<Notice>).detail)
    window.addEventListener('toolbox:notice', receive)
    void loadTasks()
    return () => window.removeEventListener('toolbox:notice', receive)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!busy) return
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = false
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [busy])
  useEffect(() => {
    let depth = 0
    const blocked = () => document.querySelector('dialog[open], .cmd-overlay')
    function enter(event: DragEvent) {
      if (blocked()) return
      if (!event.dataTransfer?.types.includes('Files')) return
      depth++
      setDragging(true)
      setDropCount(event.dataTransfer?.items.length ?? 0)
    }
    function over(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = !blocked() && canDrop(active) ? 'copy' : 'none'
    }
    function leave() {
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    function drop(event: DragEvent) {
      depth = 0
      setDragging(false)
      setDropCount(0)
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      if (blocked()) return
      void importDrop(active, event.dataTransfer.files).then(result => {
        if (result.message) notify(result.message)
        else if (result.added || result.duplicates || result.rejected) {
          notify(`已追加 ${result.added} 个文件${result.duplicates ? ` · 跳过重复 ${result.duplicates}` : ''}${result.rejected ? ` · 拒绝 ${result.rejected}` : ''}`)
        }
      }).catch(() => notify('未导入文件，请检查目录大小和文件权限'))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [active])
  return <>
    {dragging && <div className="workspace-drop"><Files size={24} /><span>{canDrop(active) ? `释放以导入文件${dropCount ? ` · 约 ${dropCount} 项` : ''}` : '暂不可导入'}</span></div>}
    {notice && <div className="workspace-notice" role="status">
      <span>{notice.message}</span>
      {notice.tool && notice.tool !== active && <button onClick={() => { if (notice.tool) select(notice.tool); setNotice(undefined) }}>查看</button>}
      <button aria-label="关闭通知" onClick={() => setNotice(undefined)}><X size={14} /></button>
    </div>}
  </>
}
