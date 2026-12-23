export interface OcrLine {
  text: string
  score: number
  box: Box
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

const ASSET_FILES = {
  det: 'ch_PP-OCRv4_det_infer.onnx',
  rec: 'ch_PP-OCRv4_rec_infer.onnx',
  dict: 'ppocr_keys_v1.txt',
} as const

const POOL_SIZE = 2
const IDLE_TIMEOUT = 120_000
const OCR_TIMEOUT = 180_000
const CACHE_LIMIT = 128

interface WorkerSlot {
  worker?: Worker
  ready: boolean
  timer?: number
  busy: boolean
}

const pool: WorkerSlot[] = Array.from({ length: POOL_SIZE }, () => ({ ready: false, busy: false }))
const waiters: Array<(slot: WorkerSlot) => void> = []
const cache = new Map<string, OcrLine[]>()
const inflight = new Map<string, Promise<OcrLine[]>>()
let assetsPromise: Promise<[Uint8Array, Uint8Array, Uint8Array]> | undefined

async function loadAsset(name: keyof typeof ASSET_FILES): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && window.pdfApi?.readOcrAsset) {
    return window.pdfApi.readOcrAsset(name)
  }
  const response = await fetch(`/ocr/${ASSET_FILES[name]}`)
  return new Uint8Array(await response.arrayBuffer())
}

function loadAssets(): Promise<[Uint8Array, Uint8Array, Uint8Array]> {
  assetsPromise ??= Promise.all([loadAsset('det'), loadAsset('rec'), loadAsset('dict')]).catch((error) => {
    assetsPromise = undefined
    throw error
  })
  return assetsPromise
}

function cloneLines(lines: OcrLine[]): OcrLine[] {
  return lines.map((line) => ({ ...line, box: { ...line.box } }))
}

function hashCrop(data: Uint8ClampedArray, width: number, height: number): string {
  let h1 = 2166136261
  let h2 = 0x9e3779b9
  for (let i = 0; i < data.length; i += 4) {
    const pixel = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
    h1 = Math.imul(h1 ^ pixel, 16777619) >>> 0
    h2 = (Math.imul(h2 ^ pixel, 2246822519) + 3266489917) >>> 0
  }
  return `${width}x${height}:${h1.toString(36)}:${h2.toString(36)}`
}

function cacheGet(key: string): OcrLine[] | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  cache.delete(key)
  cache.set(key, hit)
  return cloneLines(hit)
}

function cacheSet(key: string, lines: OcrLine[]): void {
  cache.delete(key)
  cache.set(key, cloneLines(lines))
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function releaseWorker(slot: WorkerSlot): void {
  if (slot.timer) window.clearTimeout(slot.timer)
  slot.timer = undefined
  slot.worker?.terminate()
  slot.worker = undefined
  slot.ready = false
}

function releaseSlot(slot: WorkerSlot): void {
  slot.busy = false
  const next = waiters.shift()
  if (next) {
    slot.busy = true
    next(slot)
  }
}

function acquireSlot(): Promise<WorkerSlot> {
  const slot = pool.find((item) => !item.busy)
  if (slot) {
    slot.busy = true
    return Promise.resolve(slot)
  }
  return new Promise((resolve) => waiters.push(resolve))
}

async function detect(slot: WorkerSlot, data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  if (slot.timer) {
    window.clearTimeout(slot.timer)
    slot.timer = undefined
  }
  try {
    const assets = slot.ready && slot.worker ? undefined : await loadAssets()
    const target = slot.worker ??= new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
    return await new Promise<OcrLine[]>((resolve, reject) => {
      const fail = () => reject(new Error('OCR 识别失败'))
      const timer = window.setTimeout(fail, OCR_TIMEOUT)
      target.onerror = target.onmessageerror = () => {
        window.clearTimeout(timer)
        fail()
      }
      target.onmessage = (event) => {
        window.clearTimeout(timer)
        if (event.data.error) fail()
        else {
          slot.ready = true
          resolve(event.data.lines)
        }
      }
      target.postMessage({ data, width, height, assets }, [data.buffer])
    })
  } catch (error) {
    releaseWorker(slot)
    throw error
  } finally {
    if (slot.worker) slot.timer = window.setTimeout(() => releaseWorker(slot), IDLE_TIMEOUT)
  }
}

async function recognizeCrop(data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  const slot = await acquireSlot()
  try {
    return await detect(slot, data, width, height)
  } finally {
    releaseSlot(slot)
  }
}

export function recognizeImage(data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  const key = hashCrop(data, width, height)
  const cached = cacheGet(key)
  if (cached) return Promise.resolve(cached)
  const existing = inflight.get(key)
  if (existing) return existing.then(cloneLines)
  const task = recognizeCrop(data, width, height)
    .then((lines) => {
      cacheSet(key, lines)
      return lines
    })
    .finally(() => {
      inflight.delete(key)
    })
  inflight.set(key, task)
  return task.then(cloneLines)
}
