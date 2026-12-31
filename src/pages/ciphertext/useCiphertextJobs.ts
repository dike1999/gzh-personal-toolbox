import { useBatchSlot } from '../../hooks/useBatchSlot'
import { useRef, useState } from 'react'
import { useToolTask } from '../../hooks/useToolTask'
import { cancelOcr } from '../../lib/ocr'
import { checkCancelled } from './lib/batch'
import { processPdf } from './lib/processor'
import type { CiphertextOptions } from './lib/processor'
import type { CiphertextFileItem } from './useCiphertext'

interface JobOptions {
  files: CiphertextFileItem[]
  optionsFor: (path: string) => CiphertextOptions
  updateItem: (path: string, patch: Partial<CiphertextFileItem>) => void
  outputSuffix: string
  generate: (file: CiphertextFileItem, stopped: () => boolean) => Promise<void>
}

type Outcome = 'success' | 'warning' | 'partial' | 'failed' | 'cancelled' | 'skipped'

export function useCiphertextJobs({ files, optionsFor, updateItem, outputSuffix, generate }: JobOptions) {
  const active = useRef<AbortController | null>(null)
  const { slot, controls } = useBatchSlot()
  const [running, setRunning] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [progress, setProgress] = useState('')
  const [counts, setCounts] = useState({ done: 0, total: 0 })
  const [outcome, setOutcome] = useState<Outcome>()

  function cancel() {
    if (!active.current) return
    active.current.abort()
    slot.finish()
    cancelOcr()
    setCancelling(true)
    setProgress('正在取消，已进入写出阶段的完整文件将保留')
  }

  async function execute(mode: 'run' | 'preview' | 'retry') {
    if (active.current) return
    const queue = files.filter(file => {
      if (mode === 'preview') return true
      if (mode === 'retry') return file.status === 'error'
      return ['pending', 'error', 'cancelled'].includes(file.status)
    })
    if (!queue.length) return
    const controller = new AbortController()
    active.current = controller
    const stopped = () => controller.signal.aborted
    const total = queue.length
    let done = 0
    let skipped = 0
    let warnings = 0
    let failed = 0
    setRunning(true)
    setOutcome(undefined)
    setCounts({ done, total })
    try {
      await slot.enter()
      for (const file of queue) {
        if (!await slot.checkpoint()) break
        if (stopped()) break
        const { path, name } = file
        setProgress(`正在识别 ${name}`)
        try {
          if (mode === 'preview') {
            await generate(file, stopped)
          } else {
            updateItem(path, { status: 'running', error: '', outputPath: '', pages: [] })
            const data = await window.ciphertextApi.readFile(path)
            const { pages, updates } = await processPdf(data, optionsFor(path), (page, size) => {
              if (!stopped()) setProgress(`${name} · 第 ${page} / ${size} 页`)
            }, stopped)
            checkCancelled(stopped)
            const review = pages.some(page => page.reviewItems?.length || (updates.length > 0 && (
              page.note.startsWith('OCR 失败') || (!page.modified && !page.homepage && ![
                '页码范围外，保留原页', '手动保留原页', '本页不遮盖', '手动取消本页遮盖',
              ].includes(page.note))
            )))
            let outputPath = ''
            if (updates.length) {
              setProgress(`正在写出 ${name}`)
              outputPath = (await window.ciphertextApi.assemble(path, updates, outputSuffix)).outputPath
            } else {
              skipped++
            }
            if (review) warnings++
            updateItem(path, { status: review ? 'warning' : updates.length ? 'done' : 'skipped', pages, outputPath })
          }
        } catch (error) {
          if (stopped()) {
            if (mode !== 'preview') updateItem(path, { status: 'cancelled' })
            break
          }
          failed++
          updateItem(path, {
            status: mode === 'preview' && file.outputPath ? file.status : 'error',
            error: (error as Error).message,
          })
        }
        done++
        setCounts({ done, total })
      }
      const cancelled = stopped() && done < total
      setOutcome(cancelled ? 'cancelled' : failed === total ? 'failed' : failed ? 'partial'
        : skipped === total && !warnings ? 'skipped' : warnings || skipped ? 'warning' : 'success')
      setProgress([
        cancelled ? '已取消' : mode === 'preview' ? '预览结束' : '处理结束',
        `${done} / ${total} 份`,
        skipped && `未输出 ${skipped} 份`,
        warnings && `需复核 ${warnings} 份`,
        failed && `失败 ${failed} 份`,
      ].filter(Boolean).join(' · '))
    } finally {
      active.current = null
      slot.finish()
      setRunning(false)
      setCancelling(false)
    }
  }

  const retry = () => void execute('retry')
  useToolTask('ciphertext', {
    ...controls,
    running, ...counts, detail: progress, outcome, cancel,
    phase: cancelling ? 'cancelling' : running ? 'processing' : undefined,
    retry: files.some(file => file.status === 'error') ? retry : undefined,
  })

  return {
    running, progress, cancelling, cancel, retry,
    run: () => execute('run'),
    preview: () => execute('preview'),
    reset: () => {
      setProgress('')
      setOutcome(undefined)
      setCounts({ done: 0, total: 0 })
    },
  }
}
