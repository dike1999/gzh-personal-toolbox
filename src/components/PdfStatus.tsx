import { Pause, Play, RotateCcw, X } from 'lucide-react'
import type { PdfBatchProgress } from '../shared/types'
import { formatProgress, type usePdfJob } from '../hooks/usePdfJob'
import './PdfStatus.css'

interface Props {
  job: ReturnType<typeof usePdfJob>
  progress: PdfBatchProgress | null
  resume: () => void
}

export default function PdfStatus({ job, progress, resume }: Props) {
  const { controls, recovery } = job
  const paused = controls.queueState === 'paused'
  if (progress) return (
    <div className="pdf-progress" role="status">
      <div>
        <span title={progress.currentName}>{formatProgress(progress, controls.queueState)}</span>
        <small>{progress.done} / {progress.total}</small>
        <progress aria-label="处理进度" max={progress.total || 1} value={progress.done} />
      </div>
      {controls.queueState !== 'waiting' && <button title={paused ? '继续任务' : '暂停任务'} onClick={controls.togglePause}>
        {paused ? <Play size={15} /> : <Pause size={15} />}
      </button>}
    </div>
  )
  if (!recovery) return null
  return <div className="pdf-resume">
    <button onClick={resume} disabled={!recovery.pending} title="按上次配置继续未完成的文件">
      <RotateCcw size={14}/>续跑 {recovery.pending} 份
    </button>
    {recovery.skipped > 0 && <span title="源文件已变化或输出已存在">跳过 {recovery.skipped}</span>}
    <button title="清除续跑记录" onClick={job.discard}><X size={14}/></button>
  </div>
}
