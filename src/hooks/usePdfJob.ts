import { useBatchSlot } from './useBatchSlot'
import type { PdfRecovery } from '../shared/types'
import { useEffect, useMemo, useState } from 'react'
import type { PdfBatchProgress, PdfBatchResult, WatermarkResult } from '../shared/types'
import { notify, useToolTask } from './useToolTask'

export function usePdfHistory<T extends { id: string }>(key: 'print' | 'watermark') {
  const [records, setRecords] = useState<T[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    async function load() {
      try {
        const raw = await window.workspaceApi.getHistory(key)
        const data = raw && JSON.parse(raw)
        if (live && Array.isArray(data)) {
          const valid = data.filter(row => typeof row?.id === 'string' && Array.isArray(row.batch?.items))
          setRecords(prev => [...prev, ...valid].slice(0, 20))
        }
        if (live) setReady(true)
      } catch {
        if (live) notify('无法载入处理历史')
      }
    }
    void load()
    return () => { live = false }
  }, [key])

  useEffect(() => {
    if (!ready) return
    const recent = records.slice()
    while (recent.length > 1 && JSON.stringify(recent).length > 400000) recent.pop()
    void window.workspaceApi.setHistory(key, JSON.stringify(recent)).catch(() => notify('无法保存处理历史'))
  }, [key, ready, records])
  return [records, setRecords] as const
}

export function usePdfJob(
  kind: 'print' | 'watermark', running: boolean, progress: PdfBatchProgress | null,
  result: PdfBatchResult | WatermarkResult | null, retry: () => void,
) {
  const { slot, controls } = useBatchSlot(kind)
  const [checked, setChecked] = useState<string[]>([])
  const [recovery, setRecovery] = useState<PdfRecovery | null>(null)
  useEffect(() => {
    if (running) {
      setRecovery(null)
      return
    }
    let live = true
    void window.pdfApi.recovery(kind).then(info => {
      if (live) setRecovery(info)
    }).catch(() => notify('无法读取续跑记录'))
    return () => { live = false }
  }, [kind, running])
  const discard = async () => {
    if (!window.confirm('清除这条续跑记录？已写出的文件会保留。')) return
    await window.pdfApi.discardRecovery(kind)
    setRecovery(null)
  }
  const cancel = () => {
    slot.finish()
    void window.pdfApi.cancelBatch(kind).catch(() => notify('取消请求失败'))
  }
  const warning = !progress && result?.items.some(item => ('signed' in item && item.signed) || ('result' in item && item.result?.hasSignature))
  useToolTask(kind === 'print' ? 'virtual-print' : 'auto-watermark', {
    ...controls, running, cancel, retry: result?.failed ? retry : undefined,
    done: progress?.done ?? (result ? result.total - (result.cancelled ?? 0) : 0),
    total: progress?.total ?? result?.total,
    phase: progress ? progress.phase === 'inspect' ? 'inspecting' : 'writing' : running ? 'preparing' : undefined,
    detail: progress ? formatProgress(progress, controls.queueState) + ' ' + progress.currentName : result ?
      `成功 ${result.succeeded}，失败 ${result.failed}，取消 ${result.cancelled ?? 0}` : undefined,
    outcome: !result ? 'failed' : result.cancelled ? 'cancelled' :
      result.failed ? result.succeeded ? 'partial' : 'failed' : warning ? 'warning' : 'success',
  })
  return { cancel, slot, controls, recovery, discard, checked, setChecked }
}


export function formatProgress(progress: PdfBatchProgress, state?: string) {
  if (state === 'waiting') return '排队中'
  if (state === 'paused' || progress.paused) return '已暂停'
  const phase = progress.phase === 'inspect' ? '预检' : '写入'
  const eta = progress.etaSeconds
  return phase + (eta ? ' · 约 ' + (eta >= 60 ? Math.ceil(eta / 60) + ' 分钟' : eta + ' 秒') : '')
}

export function useSelection(files: import('../shared/types').PdfFileInfo[], job: ReturnType<typeof usePdfJob>) {
  const { checked, setChecked } = job
  useEffect(() => {
    const keys = new Set(files.map(file => file.path))
    setChecked(prev => prev.every(key => keys.has(key)) ? prev : prev.filter(key => keys.has(key)))
  }, [files, setChecked])
  return useMemo(() => {
    const keys = new Set(checked)
    return keys.size ? files.filter(file => keys.has(file.path)) : files
  }, [checked, files])
}
