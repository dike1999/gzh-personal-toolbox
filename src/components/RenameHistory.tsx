import { History, Undo2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { useRenameHistory } from '../hooks/useRenameHistory'
import './RenameHistory.css'

type HistoryModel = ReturnType<typeof useRenameHistory>

export default function RenameHistory({ history, running }: { history: HistoryModel; running: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (history.open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [history.open])

  return (
    <>
      <button type="button" className="btn-clear rename-history-trigger" title={history.notice || '操作记录'}
        disabled={running || !history.ready} onClick={() => history.setOpen(true)}>
        <History size={15} />操作记录
      </button>
      <dialog className="rename-history" ref={dialog} aria-label="重命名记录"
        onCancel={event => { if (history.undoing) event.preventDefault() }}
        onClose={() => history.setOpen(false)}>
        <header>重命名记录
          <button className="icon-btn" aria-label="关闭" disabled={history.undoing}
            onClick={() => history.setOpen(false)}><X size={16}/></button>
        </header>
        {history.notice && <p role="status">{history.notice}</p>}
        {!history.entries.length && <p>暂无记录</p>}
        {history.entries.map(entry => (
          <section key={entry.at}>
            <div>
              <time>{new Date(entry.at).toLocaleString()}</time>
              <span>已恢复 {entry.restored} / {entry.restored + entry.items.length}</span>
              {entry.items.length > 0 && <button className="btn-clear" disabled={history.undoing || running}
                onClick={() => {
                  if (window.confirm(`恢复此批次的 ${entry.items.length} 个名称？已修改或有冲突的文件会跳过。`)) {
                    void history.undo(entry.at)
                  }
                }}><Undo2 size={15} />撤销</button>}
            </div>
            {!!entry.items.length && <details>
              <summary>查看改名清单</summary>
              {entry.items.map(item => (
                <p key={item.from}>{item.folder ? '目录 · ' : ''}{item.from} → {item.to.split(/[\\/]/).pop()}</p>
              ))}
            </details>}
          </section>
        ))}
      </dialog>
    </>
  )
}
