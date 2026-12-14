import './RunTimeline.css'

interface RunTimelineProps {
  stages: string[]
  activeIndex: number
  running: boolean
  error?: boolean
  label?: string
}

export default function RunTimeline({
  stages,
  activeIndex,
  running,
  error = false,
  label = '任务进度',
}: RunTimelineProps) {
  return (
    <div className="run-timeline" aria-label={label}>
      {stages.map((stage, index) => {
        const done = !error && index < activeIndex
        const active = index === activeIndex
        const state = error && active ? 'error' : done ? 'done' : active && running ? 'active' : active ? 'done' : 'pending'
        return (
          <div
            key={stage}
            className={`run-stage is-${state}`}
            aria-current={active ? 'step' : undefined}
          >
            <span className="run-stage-dot" aria-hidden="true" />
            <span className="run-stage-label">{stage}</span>
          </div>
        )
      })}
    </div>
  )
}
