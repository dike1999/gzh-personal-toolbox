import { shouldUseConservativeOcr } from './device'
import { setOcrBooting } from './ocrStatus'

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
  det: 'PP-OCRv5_mobile_det_onnx_infer.tar',
  rec: 'PP-OCRv5_mobile_rec_onnx_infer.tar',
} as const

const CONSERVATIVE_OCR = shouldUseConservativeOcr()
const POOL_SIZE = CONSERVATIVE_OCR ? 1 : 2
const IDLE_TIMEOUT = CONSERVATIVE_OCR ? 10 * 60_000 : 120_000
const OCR_TIMEOUT = 180_000
const CACHE_LIMIT = 128

interface WorkerSlot {
  worker?: Worker
  ready: boolean
  timer?: number
  busy: boolean
  initing?: Promise<void>
}

const pool: WorkerSlot[] = Array.from({ length: POOL_SIZE }, () => ({ ready: false, busy: false }))
const waiters: Array<(slot: WorkerSlot) => void> = []
const cache = new Map<string, OcrLine[]>()
const inflight = new Map<string, Promise<OcrLine[]>>()
let initTail: Promise<void> = Promise.resolve()
let activeInitCount = 0

function beginInit(): void {
  activeInitCount += 1
  setOcrBooting('ppocr', true)
}

function endInit(): void {
  activeInitCount = Math.max(0, activeInitCount - 1)
  if (activeInitCount === 0) setOcrBooting('ppocr', false)
}

async function loadAsset(name: keyof typeof ASSET_FILES): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && window.pdfApi?.readOcrAsset) {
    return window.pdfApi.readOcrAsset(name)
  }
  const response = await fetch(`/ocr/${ASSET_FILES[name]}`)
  return new Uint8Array(await response.arrayBuffer())
}

function loadAssets(): Promise<[Uint8Array, Uint8Array]> {
  return Promise.all([loadAsset('det'), loadAsset('rec')])
}

function toTransferable(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer
  }
  return bytes.slice().buffer as ArrayBuffer
}

function cloneLines(lines: OcrLine[]): OcrLine[] {
  return lines.map((line) => ({ ...line, box: { ...line.box } }))
}

function hashCrop(data: Uint8ClampedArray, width: number, height: number): string {
  const pixels = width * height
  const step = Math.max(1, Math.floor(pixels / 4096))
  let h1 = 2166136261
  let h2 = 0x9e3779b9
  for (let pixelIndex = 0; pixelIndex < pixels; pixelIndex += step) {
    const i = pixelIndex * 4
    const pixel = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
    h1 = Math.imul(h1 ^ pixel, 16777619) >>> 0
    h2 = (Math.imul(h2 ^ pixel, 2246822519) + 3266489917) >>> 0
  }
  return `${width}x${height}:${h1.toString(36)}:${h2.toString(36)}`
}

async function waitForInitTurn(): Promise<() => void> {
  const previous = initTail
  let release = () => {}
  initTail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  return release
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

function scheduleIdle(slot: WorkerSlot): void {
  if (slot.timer) window.clearTimeout(slot.timer)
  if (slot.worker) slot.timer = window.setTimeout(() => releaseWorker(slot), IDLE_TIMEOUT)
}

async function ensureReady(slot: WorkerSlot): Promise<Worker> {
  while (!slot.ready || !slot.worker) {
    if (slot.initing) {
      await slot.initing
      continue
    }
    const showBoot = !pool.some((item) => item.ready && item.worker)
    const task = (async () => {
      if (showBoot) beginInit()
      let releaseInit: (() => void) | undefined
      try {
        releaseInit = await waitForInitTurn()
        const assets = await loadAssets()
        const transfers = [toTransferable(assets[0]), toTransferable(assets[1])]
        const views = transfers.map((buffer) => new Uint8Array(buffer))
        const target = slot.worker ??= new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
        await new Promise<void>((resolve, reject) => {
          const fail = () => reject(new Error('OCR 服务启动失败'))
          const timer = window.setTimeout(fail, OCR_TIMEOUT)
          target.onerror = target.onmessageerror = () => {
            window.clearTimeout(timer)
            fail()
          }
          target.onmessage = (event) => {
            window.clearTimeout(timer)
            if (event.data?.ready) {
              slot.ready = true
              resolve()
            } else {
              fail()
            }
          }
          target.postMessage({ assets: views, initOnly: true }, transfers)
        })
      } catch (error) {
        releaseWorker(slot)
        throw error
      } finally {
        releaseInit?.()
        if (showBoot) endInit()
      }
    })()
    slot.initing = task
    try {
      await task
    } finally {
      if (slot.initing === task) slot.initing = undefined
    }
  }
  return slot.worker
}

function isOcrReady(): boolean {
  return pool.some((slot) => slot.ready && Boolean(slot.worker))
}

let preparePromise: Promise<void> | undefined

export function prepareOcr(): Promise<void> {
  if (isOcrReady()) return Promise.resolve()
  preparePromise ??= (async () => {
    const slot = await acquireSlot()
    try {
      if (slot.timer) {
        window.clearTimeout(slot.timer)
        slot.timer = undefined
      }
      await ensureReady(slot)
      scheduleIdle(slot)
    } finally {
      releaseSlot(slot)
    }
  })().finally(() => {
    preparePromise = undefined
  })
  return preparePromise
}

async function detect(slot: WorkerSlot, data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  if (slot.timer) {
    window.clearTimeout(slot.timer)
    slot.timer = undefined
  }
  try {
    const target = await ensureReady(slot)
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
          resolve(event.data.lines)
        }
      }
      target.postMessage({ data, width, height }, [data.buffer])
    })
  } catch (error) {
    releaseWorker(slot)
    throw error
  } finally {
    scheduleIdle(slot)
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
