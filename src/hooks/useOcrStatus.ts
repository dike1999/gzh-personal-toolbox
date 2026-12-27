import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { warmupOcr } from '../lib/ocr'
import {
  OCR_BOOT_SOURCE,
  getOcrReadySnapshot,
  isOcrBooting,
  subscribeOcrBooting,
  subscribeOcrReady,
} from '../lib/ocrStatus'

export type OcrPhase = 'ready' | 'booting' | 'idle' | 'error'

export interface OcrStatusModel {
  phase: OcrPhase
  readyAt: number | null
  retry: () => void
}

export function useOcrStatus(): OcrStatusModel {
  const ready = useSyncExternalStore(subscribeOcrReady, getOcrReadySnapshot)
  const booting = useSyncExternalStore(subscribeOcrBooting, () => isOcrBooting(OCR_BOOT_SOURCE))
  const retry = useCallback(() => {
    void warmupOcr().catch(() => undefined)
  }, [])

  useEffect(() => {
    retry()
  }, [retry])

  const phase: OcrPhase = ready.ready
    ? 'ready'
    : ready.failed
      ? 'error'
      : booting
        ? 'booting'
        : 'idle'

  return { phase, readyAt: ready.readyAt, retry }
}
