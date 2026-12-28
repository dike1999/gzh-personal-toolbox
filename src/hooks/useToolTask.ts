import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { TOOLS, type ToolId } from '../shared/tools'

export const taskLabels = {
  running: '进行中', success: '已完成', failed: '失败', partial: '部分成功',
  cancelled: '已取消', warning: '需检查', skipped: '已跳过',
}
export type TaskOutcome = Exclude<keyof typeof taskLabels, 'running'>
export type TaskPhase = 'preparing' | 'inspecting' | 'processing' | 'writing' | 'cancelling' | 'awaiting'
export const taskPhaseLabels: Record<TaskPhase, string> = {
  preparing: '准备输入', inspecting: '预检中', processing: '当前文件处理中',
  writing: '写出中', cancelling: '取消请求中', awaiting: '等待确认',
}
interface Controls {
  queueState?: 'active' | 'waiting' | 'paused' | 'idle'
  togglePause?: () => void
}
interface TaskState extends Controls {
  running: boolean
  done?: number
  total?: number
  detail?: string
  ref?: string
  subtitle?: string
  outcome?: TaskOutcome
  phase?: TaskPhase
  cancel?: () => void
  retry?: () => void
}
export interface Task extends Controls {
  tool: ToolId
  at: number
  state: keyof typeof taskLabels
  done?: number
  total?: number
  detail?: string
  ref?: string
  subtitle?: string
  phase?: TaskPhase
  cancel?: () => void
  retry?: () => void
}

let snapshot: Task[] = []
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => snapshot
export function useTasks() {
  return useSyncExternalStore(subscribe, getSnapshot)
}

let restore: Promise<void> | undefined
export function loadTasks() {
  return restore ??= (async () => {
    try {
      const raw = await window.workspaceApi.getHistory('tasks')
      const records = raw && JSON.parse(raw)
      if (Array.isArray(records)) {
        const valid = records.filter(row => row && Number.isFinite(row.at) && TOOLS.some(t => t.id === row.tool)
          && Object.prototype.hasOwnProperty.call(taskLabels, row.state) && row.state !== 'running')
        publish([...snapshot, ...valid.map(({ at, tool, state, ref, subtitle }) => ({
          at, tool, state,
          ...(typeof ref === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(ref) ? { ref } : {}),
          ...(typeof subtitle === 'string' && subtitle.trim() ? { subtitle: subtitle.trim().slice(0, 200) } : {}),
        }))])
      }
    } catch {
      notify('无法载入本地任务历史')
    }
  })()
}

export function notify(message: string, tool?: ToolId) {
  window.dispatchEvent(new CustomEvent('toolbox:notice', { detail: { message, tool } }))
}

function publish(next: Task[]) {
  let finished = 0
  snapshot = next.filter(row => row.state === 'running' || ++finished <= 80)
  listeners.forEach(listener => listener())
}
async function saveTasks() {
  await loadTasks()
  const records = snapshot.filter(item => item.state !== 'running').map(({ tool, at, state, ref, subtitle }) => ({
    tool, at, state,
    ...(ref ? { ref } : {}),
    ...(subtitle ? { subtitle } : {}),
  }))
  try {
    await window.workspaceApi.setHistory('tasks', JSON.stringify(records))
  } catch {
    notify('任务历史保存失败')
  }
}
export function clearTasks() {
  publish(snapshot.filter(item => item.state === 'running'))
  void saveTasks()
}

export function useToolTask(tool: ToolId, status: TaskState) {
  const { running, done, total, detail, outcome, phase, ref, subtitle } = status
  const { queueState, togglePause } = status
  const canCancel = !!status.cancel
  const canRetry = !!status.retry
  const latest = useRef(status)
  const wasRunning = useRef(false)
  useLayoutEffect(() => { latest.current = status })
  useLayoutEffect(() => {
    if (!running && !wasRunning.current) {
      if (!canRetry && snapshot.some(item => item.tool === tool && item.retry)) {
        publish(snapshot.map(item => item.tool === tool ? { ...item, retry: undefined } : item))
      }
      return
    }
    const starting = running && !wasRunning.current
    wasRunning.current = running
    const previous = snapshot.find(row => row.tool === tool && row.state === 'running')
    const state = running ? 'running' : outcome ?? 'success'
    const row: Task = {
      tool, at: previous?.at ?? Date.now(), state, done, total, detail, phase, ref, subtitle,
      queueState, togglePause: running ? togglePause : undefined,
      cancel: running && canCancel ? () => latest.current.cancel?.() : undefined,
      retry: !running && canRetry ? () => latest.current.retry?.() : undefined,
    }
    if (starting) {
      publish([row, ...snapshot.map(item => item.tool === tool ? { ...item, retry: undefined } : item)])
    } else {
      publish(snapshot.map(item => item === previous ? row : item))
    }
    if (!running) {
      void saveTasks()
      notify(TOOLS.find(t => t.id === tool)?.name + ' · ' + taskLabels[state], tool)
    }
  }, [tool, running, done, total, detail, outcome, phase, ref, subtitle, canCancel, canRetry, queueState, togglePause])
}
