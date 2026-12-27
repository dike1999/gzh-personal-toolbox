import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  OCR_BOOT_SOURCE,
  getOcrReadySnapshot,
  isOcrBooting,
  subscribeOcrBooting,
} from '../src/lib/ocrStatus.ts'

const mockState = {
  instances: [],
  assetRequests: 0,
  dataMessages: [],
  holdAssets: false,
  assetResolvers: [],
  holdInit: false,
  heldInits: [],
  holdRecognize: false,
  heldRecognizes: [],
  failNext: false,
  initDelay: 5,
  recognizeDelay: 5,
}

function defaultAsset() {
  return Promise.resolve(new Uint8Array([1, 2, 3, 4]))
}

globalThis.window = {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (handle) => clearTimeout(handle),
  pdfApi: {
    readOcrAsset: () => {
      mockState.assetRequests += 1
      if (mockState.holdAssets) {
        return new Promise((resolve) => mockState.assetResolvers.push(resolve))
      }
      return defaultAsset()
    },
  },
}

class MockWorker {
  constructor() {
    this.onmessage = null
    this.onerror = null
    this.onmessageerror = null
    this.terminated = false
    this.timers = new Set()
    mockState.instances.push(this)
  }

  schedule(ms, callback) {
    const handle = setTimeout(() => {
      this.timers.delete(handle)
      if (!this.terminated) callback()
    }, ms)
    this.timers.add(handle)
  }

  postMessage(request) {
    if (this.terminated) return
    if (request.assets) {
      if (mockState.holdInit) {
        mockState.heldInits.push(() => {
          this.onmessage?.({ data: { ready: true } })
        })
        return
      }
      this.schedule(mockState.initDelay, () => {
        this.onmessage?.({ data: { ready: true } })
      })
      return
    }
    mockState.dataMessages.push({ worker: this, request })
    const deliver = () => {
      if (this.terminated) return
      if (mockState.failNext) {
        mockState.failNext = false
        this.onmessage?.({ data: { error: true } })
        return
      }
      this.onmessage?.({
        data: {
          lines: [
            {
              text: `识别-${request.width}`,
              score: 0.98,
              box: { x0: 1, y0: 2, x1: 10, y1: 12 },
            },
          ],
        },
      })
    }
    if (mockState.holdRecognize) {
      mockState.heldRecognizes.push(deliver)
      return
    }
    this.schedule(mockState.recognizeDelay, deliver)
  }

  terminate() {
    this.terminated = true
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
  }
}

globalThis.Worker = MockWorker

const ocr = await import('../src/lib/ocr.ts')
const {
  OCR_POOL_SIZE,
  cancelOcr,
  disposeOcr,
  isOcrReady,
  prepareOcr,
  recognizeImage,
  warmupOcr,
} = ocr

const idle = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate, message, timeout = 3000) {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error(message)
    await idle(2)
  }
}

function image(width, seed, height = width) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < data.length; index += 4) {
    data[index] = seed & 0xff
    data[index + 1] = (seed * 3) & 0xff
    data[index + 2] = (seed * 7) & 0xff
    data[index + 3] = 255
  }
  return { data, width, height }
}

after(() => {
  disposeOcr()
})

test('共享 OCR 启动只初始化一个 Worker 并正确维护启动蒙层状态', async () => {
  disposeOcr()
  const transitions = []
  const unsubscribe = subscribeOcrBooting(() => {
    transitions.push(isOcrBooting(OCR_BOOT_SOURCE))
  })
  try {
    mockState.initDelay = 30
    const instancesBefore = mockState.instances.length
    const first = prepareOcr()
    const second = prepareOcr()
    assert.equal(first, second)
    await waitFor(() => isOcrBooting(OCR_BOOT_SOURCE), 'OCR startup overlay did not appear')
    await first
    assert.equal(isOcrBooting(OCR_BOOT_SOURCE), false)
    assert.equal(mockState.instances.length, instancesBefore + 1)
    assert.deepEqual(transitions, [true, false])
  } finally {
    unsubscribe()
    mockState.initDelay = 5
  }
})

test('共享 OCR 缓存结果、合并相同请求并返回独立副本', async () => {
  disposeOcr()
  mockState.dataMessages = []
  const firstImage = image(8, 1)
  const first = await recognizeImage(firstImage.data, firstImage.width, firstImage.height)
  assert.equal(first[0].text, '识别-8')
  assert.equal(mockState.dataMessages.length, 1)

  first[0].box.x0 = 999
  const cached = await recognizeImage(firstImage.data, firstImage.width, firstImage.height)
  assert.equal(cached[0].box.x0, 1)
  assert.equal(mockState.dataMessages.length, 1)

  mockState.dataMessages = []
  const concurrentA = image(9, 2)
  const concurrentB = image(9, 2)
  const [resultA, resultB] = await Promise.all([
    recognizeImage(concurrentA.data, concurrentA.width, concurrentA.height),
    recognizeImage(concurrentB.data, concurrentB.width, concurrentB.height),
  ])
  assert.equal(mockState.dataMessages.length, 1)
  assert.equal(resultA[0].text, '识别-9')
  assert.equal(resultB[0].text, '识别-9')
  resultA[0].box.x1 = 777
  assert.equal(resultB[0].box.x1, 10)
})

test('共享 OCR 按池大小并发，超出请求排队并在槽位释放后执行', async () => {
  disposeOcr()
  mockState.dataMessages = []
  mockState.heldRecognizes = []
  mockState.holdRecognize = true
  try {
    const requests = Array.from({ length: OCR_POOL_SIZE + 1 }, (_, index) => {
      const sample = image(20 + index, 10 + index)
      return recognizeImage(sample.data, sample.width, sample.height)
    })
    await waitFor(
      () => mockState.dataMessages.length === OCR_POOL_SIZE,
      'concurrent OCR requests did not fill the pool',
    )
    assert.equal(mockState.heldRecognizes.length, OCR_POOL_SIZE)
    mockState.heldRecognizes.shift()()
    await waitFor(
      () => mockState.dataMessages.length === OCR_POOL_SIZE + 1,
      'queued OCR request did not start after a slot was released',
    )
    while (mockState.heldRecognizes.length) mockState.heldRecognizes.shift()()
    const results = await Promise.all(requests)
    assert.deepEqual(
      results.map((lines) => lines[0].text).sort(),
      Array.from({ length: OCR_POOL_SIZE + 1 }, (_, index) => `识别-${20 + index}`).sort(),
    )
  } finally {
    mockState.holdRecognize = false
    mockState.heldRecognizes = []
  }
})

test('识别失败会释放 Worker，后续请求可重新初始化并成功', async () => {
  disposeOcr()
  const instancesBefore = mockState.instances.length
  mockState.failNext = true
  const sample = image(11, 5)
  await assert.rejects(
    recognizeImage(sample.data, sample.width, sample.height),
    /OCR 识别失败/,
  )
  assert.equal(mockState.instances.length, instancesBefore + 1)
  assert.equal(mockState.instances.at(-1).terminated, true)
  const recovered = await recognizeImage(sample.data, sample.width, sample.height)
  assert.equal(recovered[0].text, '识别-11')
  assert.equal(mockState.instances.length, instancesBefore + 2)
  assert.equal(isOcrBooting(OCR_BOOT_SOURCE), false)
})

test('加载模型资产期间取消会中止启动且不会创建多余 Worker', async () => {
  disposeOcr()
  await idle()
  mockState.holdAssets = true
  mockState.assetRequests = 0
  mockState.assetResolvers = []
  const instancesBefore = mockState.instances.length
  try {
    const prepare = prepareOcr()
    await waitFor(() => mockState.assetResolvers.length === 2, 'assets were not requested')
    assert.equal(isOcrBooting(OCR_BOOT_SOURCE), true)
    cancelOcr()
    for (const resolve of mockState.assetResolvers) resolve(new Uint8Array([9, 8, 7, 6]))
    await assert.rejects(prepare, { name: 'AbortError' })
    await waitFor(() => !isOcrBooting(OCR_BOOT_SOURCE), 'OCR startup state did not clear')
    assert.equal(mockState.instances.length, instancesBefore)
  } finally {
    mockState.holdAssets = false
    mockState.assetResolvers = []
  }
})

test('多个 Worker 只读取一次模型资产', async () => {
  disposeOcr()
  await idle()
  mockState.assetRequests = 0
  mockState.dataMessages = []
  mockState.heldRecognizes = []
  mockState.holdRecognize = true
  const instancesBefore = mockState.instances.length
  try {
    const requests = Array.from({ length: OCR_POOL_SIZE }, (_, index) => {
      const sample = image(40 + index, 30 + index)
      return recognizeImage(sample.data, sample.width, sample.height)
    })
    await waitFor(
      () => mockState.dataMessages.length === OCR_POOL_SIZE,
      'OCR workers were not initialized',
    )
    assert.equal(mockState.assetRequests, 2)
    assert.equal(mockState.instances.length, instancesBefore + OCR_POOL_SIZE)
    while (mockState.heldRecognizes.length) mockState.heldRecognizes.shift()()
    await Promise.all(requests)
  } finally {
    mockState.holdRecognize = false
    mockState.heldRecognizes = []
  }
})

test('Worker 初始化等待期间取消会保留 Worker 并在初始化完成后复用', async () => {
  disposeOcr()
  await idle()
  mockState.holdInit = true
  mockState.heldInits = []
  const instancesBefore = mockState.instances.length
  try {
    const prepare = prepareOcr()
    await waitFor(() => mockState.heldInits.length === 1, 'worker initialization was not sent')
    assert.equal(isOcrBooting(OCR_BOOT_SOURCE), true)
    cancelOcr()
    assert.equal(isOcrBooting(OCR_BOOT_SOURCE), true)
    mockState.heldInits.shift()()
    await assert.rejects(prepare, { name: 'AbortError' })
    await waitFor(() => !isOcrBooting(OCR_BOOT_SOURCE), 'OCR startup state did not clear')
    assert.equal(mockState.instances.length, instancesBefore + 1)
    assert.equal(mockState.instances.at(-1).terminated, false)
    assert.equal(isOcrReady(), true)
    const sample = image(14, 8)
    const lines = await recognizeImage(sample.data, sample.width, sample.height)
    assert.equal(lines[0].text, '识别-14')
    assert.equal(mockState.instances.length, instancesBefore + 1)
  } finally {
    mockState.holdInit = false
    mockState.heldInits = []
  }
})

test('识别中取消会立即拒绝在途与排队请求，保留 Worker 并在排空后复用', async () => {
  disposeOcr()
  mockState.dataMessages = []
  mockState.heldRecognizes = []
  mockState.holdRecognize = true
  const instancesBefore = mockState.instances.length
  try {
    const requests = Array.from({ length: OCR_POOL_SIZE + 1 }, (_, index) => {
      const sample = image(30 + index, 20 + index)
      return recognizeImage(sample.data, sample.width, sample.height)
    })
    await waitFor(
      () => mockState.dataMessages.length === OCR_POOL_SIZE,
      'in-flight OCR requests were not sent',
    )
    cancelOcr()
    const settled = await Promise.allSettled(requests)
    assert.equal(settled.length, OCR_POOL_SIZE + 1)
    assert.ok(settled.every((item) => item.status === 'rejected'))
    assert.ok(settled.every((item) => item.reason?.name === 'AbortError'))
    assert.equal(mockState.instances.length, instancesBefore + OCR_POOL_SIZE)
    assert.ok(mockState.instances.slice(instancesBefore).every((worker) => !worker.terminated))
    assert.equal(isOcrReady(), true)
    assert.equal(isOcrBooting(OCR_BOOT_SOURCE), false)
    while (mockState.heldRecognizes.length) mockState.heldRecognizes.shift()()
    await idle()
  } finally {
    mockState.holdRecognize = false
    mockState.heldRecognizes = []
  }

  const recovered = image(12, 6)
  const lines = await recognizeImage(recovered.data, recovered.width, recovered.height)
  assert.equal(lines[0].text, '识别-12')
  assert.equal(mockState.instances.length, instancesBefore + OCR_POOL_SIZE)
  assert.equal(isOcrBooting(OCR_BOOT_SOURCE), false)
})

test('取消后缓存仍有效，不必立刻重建 Worker', async () => {
  disposeOcr()
  const cachedImage = image(13, 7)
  const first = await recognizeImage(cachedImage.data, cachedImage.width, cachedImage.height)
  assert.equal(first[0].text, '识别-13')
  const instancesBefore = mockState.instances.length
  cancelOcr()
  assert.equal(isOcrReady(), true)
  const cached = await recognizeImage(cachedImage.data, cachedImage.width, cachedImage.height)
  assert.equal(cached[0].text, '识别-13')
  assert.equal(mockState.instances.length, instancesBefore)
})

test('预热会完成一次真实推理并维护就绪/失败状态', async () => {
  disposeOcr()
  assert.equal(isOcrReady(), false)
  assert.equal(getOcrReadySnapshot().ready, false)
  mockState.dataMessages = []
  await warmupOcr()
  assert.equal(isOcrReady(), true)
  assert.equal(getOcrReadySnapshot().ready, true)
  assert.equal(getOcrReadySnapshot().failed, false)
  assert.equal(typeof getOcrReadySnapshot().readyAt, 'number')
  assert.ok(mockState.dataMessages.some((item) => item.request.width === 96 && item.request.height === 48))

  cancelOcr()
  assert.equal(isOcrReady(), true)
  assert.equal(getOcrReadySnapshot().ready, true)
  disposeOcr()
  assert.equal(isOcrReady(), false)
  assert.equal(getOcrReadySnapshot().ready, false)
  mockState.failNext = true
  await assert.rejects(warmupOcr(), /OCR 识别失败/)
  assert.equal(getOcrReadySnapshot().ready, false)
  assert.equal(getOcrReadySnapshot().failed, true)

  await warmupOcr()
  assert.equal(isOcrReady(), true)
  assert.equal(getOcrReadySnapshot().ready, true)
  assert.equal(getOcrReadySnapshot().failed, false)
})
