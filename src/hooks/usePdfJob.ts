import { useEffect, useState } from 'react'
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
  const cancel = () => { void window.pdfApi.cancelBatch(kind).catch(() => notify('取消请求失败')) }
  const inspecting = progress?.phase === 'inspect'
  const warning = result?.items.some(item => ('signed' in item && item.signed) || ('result' in item && item.result?.hasSignature))
  const phase = inspecting ? '预检' : '处理'
  useToolTask(kind === 'print' ? 'virtual-print' : 'auto-watermark', {
    running, cancel, retry: result?.failed ? retry : undefined,
    done: progress?.done ?? (result ? result.total - (result.cancelled ?? 0) : 0),
    total: progress?.total ?? result?.total,
    detail: progress ? phase + ' ' + progress.currentName : result ?
      `成功 ${result.succeeded}，失败 ${result.failed}，取消 ${result.cancelled ?? 0}` : undefined,
    outcome: !result ? 'failed' : result.cancelled ? 'cancelled' :
      result.failed ? result.succeeded ? 'partial' : 'failed' : warning ? 'warning' : 'success',
  })
  return cancel
}
