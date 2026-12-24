import { useEffect, useRef } from 'react'
import { taskLabels, useTasks } from '../hooks/useToolTask'
import { TOOLS, type ToolId } from '../shared/tools'

export default function TaskFeedbackBridge() {
  const tasks = useTasks()
  const runningRef = useRef(new Map<ToolId, number>())
  const lastSentRef = useRef<string | null>(null)

  useEffect(() => {
    const active = tasks.find((task) => task.state === 'running')
    const progress = active
      ? active.total && active.total > 0 && active.done !== undefined
        ? Math.max(0, Math.min(1, active.done / active.total))
        : null
      : null
    const key = active ? `${active.tool}:${active.at}:${progress ?? 'x'}` : ''
    if (key !== lastSentRef.current) {
      lastSentRef.current = key
      void window.workspaceApi?.setTaskFeedback({ running: Boolean(active), progress }).catch(() => {})
    }

    const previous = runningRef.current
    const current = new Map(tasks.filter((task) => task.state === 'running').map((task) => [task.tool, task.at]))
    for (const [tool, at] of previous) {
      if (current.get(tool) === at) continue
      const finished = tasks.find((task) => task.tool === tool && task.at === at && task.state !== 'running')
      if (!finished || Date.now() - at < 1500) continue
      const name = TOOLS.find((item) => item.id === tool)?.name ?? tool
      void window.workspaceApi?.notifyTaskComplete({
        title: `${name} · ${taskLabels[finished.state]}`,
        body: finished.detail ?? '',
      }).catch(() => {})
    }
    runningRef.current = current
  }, [tasks])

  return null
}
