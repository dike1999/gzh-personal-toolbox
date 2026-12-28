import { useRef } from 'react'
import { Activity, Pause, Play, RotateCcw, Square, Trash2, X } from 'lucide-react'
import { clearTasks, taskLabels, taskPhaseLabels, useTasks } from '../hooks/useToolTask'
import { requestCompareRestore } from '../lib/compareTaskRestore'
import { TOOLS, type ToolId } from '../shared/tools'
import './TaskCenter.css'

export default function TaskCenter({ collapsed, select }: { collapsed: boolean; select: (id: ToolId) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const tasks = useTasks()
  const running = tasks.filter(task => task.state === 'running')
  const history = tasks.filter(task => task.state !== 'running')
  return (
    <>
      <button className="rail-tasks" onClick={() => dialog.current?.showModal()} aria-label="任务中心" title="任务中心">
        <Activity size={18} />{!collapsed && '任务中心'}{running.length > 0 && <b>{running.length}</b>}
      </button>
      <dialog ref={dialog} className="task-center" aria-label="任务中心"
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
        <header>
          <h2>任务中心</h2>
          <button title="清除已结束的任务记录" aria-label="清除已结束的任务记录"
            disabled={!history.length} onClick={() => {
              clearTasks()
              void window.compareApi.clearRuns()
            }}><Trash2 size={16} /></button>
          <button title="关闭" aria-label="关闭任务中心" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </header>
        {!tasks.length && <p>暂无任务记录</p>}
        <ul>
          {[...running, ...history].map(row => {
            const restorable = row.tool === 'file-compare' && row.state !== 'running' && Boolean(row.ref)
            return (
            <li key={row.tool + row.at}>
              <button className="task-main" title={restorable ? '点击恢复本次比对结果' : undefined}
                onClick={() => {
                  dialog.current?.close()
                  if (restorable && row.ref) requestCompareRestore(row.ref)
                  select(row.tool)
                }}>
                <span>
                  <strong>{TOOLS.find(t => t.id === row.tool)?.name}</strong>
                  {restorable && <span className="task-restore">可回溯</span>}
                  <span className={'rail-task is-' + row.state}>{row.queueState === 'waiting' ? '排队中' : row.queueState === 'paused' ? '已暂停' : row.state === 'running' && row.phase ? taskPhaseLabels[row.phase] : taskLabels[row.state]}</span>
                </span>
                {row.subtitle && <small className="task-subtitle">{row.subtitle}</small>}
                <small>{new Date(row.at).toLocaleString('zh-CN')}{row.total ? ' · ' + (row.done ?? 0) + ' / ' + row.total : ''}</small>
                {row.state === 'running' && <>
                  <progress aria-label="进度" value={row.total ? row.done ?? 0 : undefined} max={row.total || 1} />
                  {row.detail && <small>{row.detail}</small>}
                </>}
              </button>
              {row.togglePause && row.queueState !== 'waiting' && <button onClick={row.togglePause}
                title={row.queueState === 'paused' ? '继续任务' : '暂停任务'}>
                {row.queueState === 'paused' ? <><Play size={14} />继续</> : <><Pause size={14} />暂停</>}
              </button>}
              {row.cancel && <button title="取消任务" onClick={row.cancel}><Square size={14} />取消</button>}
              {row.retry && <button title="仅重试失败项" onClick={() => {
                dialog.current?.close()
                select(row.tool)
                row.retry?.()
              }}><RotateCcw size={14} />重试</button>}
            </li>
            )
          })}
        </ul>
      </dialog>
    </>
  )
}
