const active = new Set<string>()
const listeners = new Set<() => void>()

export const OCR_BOOT_SOURCE = 'ppocr'

export interface OcrReadyState {
  ready: boolean
  readyAt: number | null
  failed: boolean
}

let readyState: OcrReadyState = { ready: false, readyAt: null, failed: false }
let readySnapshot: OcrReadyState = readyState
const readyListeners = new Set<() => void>()

function notifyReady(): void {
  readySnapshot = { ...readyState }
  for (const listener of readyListeners) listener()
}

export function setOcrBooting(source: string, booting: boolean): void {
  if (booting) {
    if (active.has(source)) return
    active.add(source)
  } else if (!active.delete(source)) {
    return
  }
  for (const listener of listeners) listener()
}

export function isOcrBooting(source?: string): boolean {
  return source ? active.has(source) : active.size > 0
}

export function subscribeOcrBooting(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setOcrReady(ready: boolean): void {
  if (ready === readyState.ready) return
  readyState = {
    ready,
    readyAt: ready ? Date.now() : null,
    failed: ready ? false : readyState.failed,
  }
  notifyReady()
}

export function setOcrFailed(failed: boolean): void {
  if (failed === readyState.failed && !(failed && readyState.ready)) return
  readyState = {
    ready: failed ? false : readyState.ready,
    readyAt: failed ? null : readyState.readyAt,
    failed,
  }
  notifyReady()
}

export function getOcrReadySnapshot(): OcrReadyState {
  return readySnapshot
}

export function subscribeOcrReady(listener: () => void): () => void {
  readyListeners.add(listener)
  return () => {
    readyListeners.delete(listener)
  }
}
