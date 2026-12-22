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

async function loadAsset(name: keyof typeof ASSET_FILES): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && window.ciphertextApi) {
    return window.ciphertextApi.readOcrAsset(name)
  }
  const response = await fetch(`/ocr/${ASSET_FILES[name]}`)
  return new Uint8Array(await response.arrayBuffer())
}

let worker: Worker | undefined
let idle: number | undefined
let queue = Promise.resolve()

function release() {
  window.clearTimeout(idle)
  worker?.terminate()
  worker = undefined
}

async function detect(data: Uint8ClampedArray, width: number, height: number) {
  window.clearTimeout(idle)
  try {
    const assets = worker ? undefined : await Promise.all([loadAsset('det'), loadAsset('rec'), loadAsset('dict')])
    const target = worker ??= new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
    return await new Promise<OcrLine[]>((resolve, reject) => {
      const fail = () => reject(new Error('OCR 识别失败'))
      const timer = window.setTimeout(fail, 180000)
      target.onerror = target.onmessageerror = () => { window.clearTimeout(timer); fail() }
      target.onmessage = event => {
        window.clearTimeout(timer)
        if (event.data.error) fail()
        else resolve(event.data.lines)
      }
      target.postMessage({ data, width, height, assets }, [data.buffer])
    })
  } catch (error) {
    release()
    throw error
  } finally {
    idle = window.setTimeout(release, 120000)
  }
}

export function recognizeImage(data: Uint8ClampedArray, width: number, height: number): Promise<OcrLine[]> {
  const result = queue.then(() => detect(data, width, height))
  queue = result.then(() => {}, () => {})
  return result
}

