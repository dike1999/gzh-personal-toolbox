import { shouldUseConservativeOcr } from './device.ts'
import { OCR_BOOT_SOURCE, setOcrBooting, setOcrFailed, setOcrReady } from './ocrStatus.ts'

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
export const OCR_POOL_SIZE = CONSERVATIVE_OCR ? 1 : 2
const IDLE_TIMEOUT = CONSERVATIVE_OCR ? 10 * 60_000 : 120_000
const OCR_TIMEOUT = 180_000
const CACHE_LIMIT = 128

interface PendingOperation {
  reject: (error: Error) => void
  cancel?: () => void
}

interface WorkerSlot {
  worker?: Worker
  ready: boolean
  timer?: number
  busy: boolean
  draining: boolean
  releaseRequested: boolean
  drainCleanup?: () => void
  initing?: Promise<void>
  pending?: PendingOperation
}

interface SlotWaiter {
  resolve: (slot: WorkerSlot) => void
  reject: (error: Error) => void
}

interface WorkerResponse {
  ready?: boolean
  error?: boolean
  lines?: OcrLine[]
}

const pool: WorkerSlot[] = Array.from({ length: OCR_POOL_SIZE }, () => ({
  ready: false,
  busy: false,
  draining: false,
  releaseRequested: false,
}))
const waiters: SlotWaiter[] = []
const cache = new Map<string, OcrLine[]>()
const inflight = new Map<string, Promise<OcrLine[]>>()
let assetCache: { buffers: [ArrayBuffer, ArrayBuffer]; remaining: number } | undefined
let initTail: Promise<void> = Promise.resolve()
let activeInitCount = 0
let preparePromise: Promise<void> | undefined
let warmupPromise: Promise<void> | undefined
let epoch = 0

function beginInit(): void {
  activeInitCount += 1
  setOcrBooting(OCR_BOOT_SOURCE, true)
}

function endInit(): void {
  activeInitCount = Math.max(0, activeInitCount - 1)
  if (activeInitCount === 0) setOcrBooting(OCR_BOOT_SOURCE, false)
}

function abortError(): Error {
  const error = new Error('OCR 已取消')
  error.name = 'AbortError'
  return error
}

function assertCurrent(expectedEpoch: number): void {
  if (expectedEpoch !== epoch) throw abortError()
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer
  }
  return new Uint8Array(bytes).buffer
}

function copyBuffer(buffer: ArrayBuffer): ArrayBuffer {
  return buffer.slice(0)
}

function clearAssetCache(): void {
  assetCache = undefined
}

async function acquireModelBuffers(expectedEpoch: number): Promise<[ArrayBuffer, ArrayBuffer]> {
  if (assetCache) {
    const buffers = assetCache.buffers
    assetCache.remaining -= 1
    if (assetCache.remaining > 0) {
      return [copyBuffer(buffers[0]), copyBuffer(buffers[1])]
    }
    assetCache = undefined
    return buffers
  }
  const assets = await loadAssets()
  assertCurrent(expectedEpoch)
  const buffers: [ArrayBuffer, ArrayBuffer] = [toArrayBuffer(assets[0]), toArrayBuffer(assets[1])]
  const pendingSlots = pool.filter((item) => !item.ready || !item.worker).length
  if (pendingSlots > 1) {
    assetCache = {
      buffers: [copyBuffer(buffers[0]), copyBuffer(buffers[1])],
      remaining: pendingSlots - 1,
    }
  }
  return buffers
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
  clearAssetCache()
  if (!isOcrReady()) setOcrReady(false)
}

function releaseSlot(slot: WorkerSlot): void {
  if (slot.draining) {
    slot.releaseRequested = true
    return
  }
  slot.busy = false
  const next = waiters.shift()
  if (next) {
    if (slot.timer) {
      window.clearTimeout(slot.timer)
      slot.timer = undefined
    }
    slot.busy = true
    next.resolve(slot)
    return
  }
  if (slot.worker && !slot.timer) scheduleIdle(slot)
}

function acquireSlot(): Promise<WorkerSlot> {
  const slot = pool.find((item) => !item.busy)
  if (slot) {
    slot.busy = true
    return Promise.resolve(slot)
  }
  return new Promise((resolve, reject) => waiters.push({ resolve, reject }))
}

function scheduleIdle(slot: WorkerSlot): void {
  if (slot.timer) window.clearTimeout(slot.timer)
  slot.timer = undefined
  if (slot.worker && !slot.draining) slot.timer = window.setTimeout(() => releaseWorker(slot), IDLE_TIMEOUT)
}

function finishDrain(slot: WorkerSlot): void {
  slot.drainCleanup?.()
  slot.drainCleanup = undefined
  slot.draining = false
  if (slot.releaseRequested) {
    slot.releaseRequested = false
    releaseSlot(slot)
  }
}

function startDrain(slot: WorkerSlot, target: Worker): void {
  if (slot.draining) return
  slot.draining = true
  slot.releaseRequested = false
  let timer = 0
  const cleanup = () => {
    window.clearTimeout(timer)
    target.onmessage = null
    target.onerror = null
    target.onmessageerror = null
    if (slot.drainCleanup === cleanup) slot.drainCleanup = undefined
  }
  slot.drainCleanup = cleanup
  timer = window.setTimeout(() => {
    releaseWorker(slot)
    finishDrain(slot)
  }, OCR_TIMEOUT)
  target.onmessage = (event) => {
    const payload = (event.data ?? {}) as WorkerResponse
    if (payload.error) releaseWorker(slot)
    finishDrain(slot)
  }
  target.onerror = target.onmessageerror = () => {
    releaseWorker(slot)
    finishDrain(slot)
  }
}

function awaitWorker<T>(
  slot: WorkerSlot,
  target: Worker,
  message: unknown,
  transfer: Transferable[],
  onMessage: (payload: WorkerResponse) => T,
  errorMessage: string,
  cancellable = false,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = window.setTimeout(() => finish(new Error(errorMessage)), OCR_TIMEOUT)
    function finish(error?: Error, value?: T): void {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (slot.pending === pending) slot.pending = undefined
      target.onerror = null
      target.onmessageerror = null
      target.onmessage = null
      if (error) reject(error)
      else resolve(value as T)
    }
    const pending: PendingOperation = { reject: (error) => finish(error) }
    if (cancellable) {
      pending.cancel = () => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (slot.pending === pending) slot.pending = undefined
        reject(abortError())
        startDrain(slot, target)
      }
    }
    slot.pending = pending
    target.onerror = target.onmessageerror = () => finish(new Error(errorMessage))
    target.onmessage = (event) => {
      try {
        const payload = (event.data ?? {}) as WorkerResponse
        if (payload.error) throw new Error(errorMessage)
        finish(undefined, onMessage(payload))
      } catch (error) {
        finish(error instanceof Error ? error : new Error(errorMessage))
      }
    }
    try {
      target.postMessage(message, transfer)
    } catch (error) {
      finish(error instanceof Error ? error : new Error(errorMessage))
    }
  })
}

async function ensureReady(slot: WorkerSlot, expectedEpoch: number): Promise<Worker> {
  while (!slot.ready || !slot.worker) {
    assertCurrent(expectedEpoch)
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
        assertCurrent(expectedEpoch)
        const buffers = await acquireModelBuffers(expectedEpoch)
        assertCurrent(expectedEpoch)
        const views = buffers.map((buffer) => new Uint8Array(buffer))
        const target = slot.worker ??= new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
        await awaitWorker<void>(
          slot,
          target,
          { assets: views, initOnly: true },
          buffers,
          (payload) => {
            if (!payload.ready) throw new Error('OCR 服务启动失败')
            slot.ready = true
          },
          'OCR 服务启动失败',
        )
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') {
          releaseWorker(slot)
          if (!isOcrReady()) setOcrFailed(true)
        }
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
  assertCurrent(expectedEpoch)
  return slot.worker as Worker
}

export function isOcrReady(): boolean {
  return pool.some((slot) => slot.ready && Boolean(slot.worker))
}

export function prepareOcr(): Promise<void> {
  if (isOcrReady()) return Promise.resolve()
  if (preparePromise) return preparePromise
  const expectedEpoch = epoch
  const task = (async () => {
    setOcrFailed(false)
    const slot = await acquireSlot()
    try {
      if (slot.timer) {
        window.clearTimeout(slot.timer)
        slot.timer = undefined
      }
      await ensureReady(slot, expectedEpoch)
      scheduleIdle(slot)
    } finally {
      releaseSlot(slot)
    }
  })()
  const tracked = task.finally(() => {
    if (preparePromise === tracked) preparePromise = undefined
  })
  preparePromise = tracked
  return tracked
}

async function detect(
  slot: WorkerSlot,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  expectedEpoch: number,
): Promise<OcrLine[]> {
  if (slot.timer) {
    window.clearTimeout(slot.timer)
    slot.timer = undefined
  }
  try {
    assertCurrent(expectedEpoch)
    const target = await ensureReady(slot, expectedEpoch)
    assertCurrent(expectedEpoch)
    const lines = await awaitWorker<OcrLine[]>(
      slot,
      target,
      { data, width, height },
      [data.buffer],
      (payload) => payload.lines ?? [],
      'OCR 识别失败',
      true,
    )
    setOcrReady(true)
    assertCurrent(expectedEpoch)
    return lines
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError') {
      releaseWorker(slot)
      if (!isOcrReady()) setOcrFailed(true)
    }
    throw error
  } finally {
    scheduleIdle(slot)
  }
}

async function recognizeCrop(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  expectedEpoch: number,
): Promise<OcrLine[]> {
  const slot = await acquireSlot()
  try {
    return await detect(slot, data, width, height, expectedEpoch)
  } finally {
    releaseSlot(slot)
  }
}

export function recognizeImage(data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  const expectedEpoch = epoch
  const key = hashCrop(data, width, height)
  const cached = cacheGet(key)
  if (cached) return Promise.resolve(cached)
  const existing = inflight.get(key)
  if (existing) return existing.then(cloneLines)
  const task = recognizeCrop(data, width, height, expectedEpoch)
    .then((lines) => {
      cacheSet(key, lines)
      return lines
    })
  const tracked = task.finally(() => {
    if (inflight.get(key) === tracked) inflight.delete(key)
  })
  inflight.set(key, tracked)
  return tracked.then(cloneLines)
}

export function warmupOcr(): Promise<void> {
  if (isOcrReady()) return Promise.resolve()
  if (warmupPromise) return warmupPromise
  const expectedEpoch = epoch
  setOcrFailed(false)
  const task = (async () => {
    const slot = await acquireSlot()
    try {
      if (slot.timer) {
        window.clearTimeout(slot.timer)
        slot.timer = undefined
      }
      const width = 96
      const height = 48
      const data = new Uint8ClampedArray(width * height * 4).fill(255)
      for (let y = 14; y < 34; y += 1) {
        for (let x = 14; x < 72; x += 1) {
          const index = (y * width + x) * 4
          data[index] = 0
          data[index + 1] = 0
          data[index + 2] = 0
        }
      }
      await detect(slot, data, width, height, expectedEpoch)
    } finally {
      releaseSlot(slot)
    }
  })()
  const tracked = task.finally(() => {
    if (warmupPromise === tracked) warmupPromise = undefined
  })
  warmupPromise = tracked
  return tracked
}

export function cancelOcr(): void {
  epoch += 1
  const error = abortError()
  preparePromise = undefined
  warmupPromise = undefined
  inflight.clear()
  setOcrFailed(false)
  while (waiters.length) waiters.shift()?.reject(error)
  for (const slot of pool) {
    slot.pending?.cancel?.()
  }
}

export function disposeOcr(): void {
  epoch += 1
  const error = abortError()
  preparePromise = undefined
  warmupPromise = undefined
  inflight.clear()
  clearAssetCache()
  activeInitCount = 0
  setOcrBooting(OCR_BOOT_SOURCE, false)
  while (waiters.length) waiters.shift()?.reject(error)
  for (const slot of pool) {
    if (slot.timer) window.clearTimeout(slot.timer)
    slot.timer = undefined
    slot.drainCleanup?.()
    slot.drainCleanup = undefined
    slot.draining = false
    slot.releaseRequested = false
    const pending = slot.pending
    slot.pending = undefined
    pending?.reject(error)
    releaseWorker(slot)
    slot.busy = false
  }
  setOcrReady(false)
  setOcrFailed(false)
}
