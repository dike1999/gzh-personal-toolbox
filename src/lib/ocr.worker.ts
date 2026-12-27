import type { OcrLine } from './ocr'
import ortMjs from '../assets/ort/ort-wasm-simd-threaded.mjs?url'
import ortWasm from '../assets/ort/ort-wasm-simd-threaded.wasm?url'
import { PaddleOCR } from '@paddleocr/paddleocr-js'
import { env } from 'onnxruntime-web'

const ortWasmPaths = {
  mjs: new URL(ortMjs, self.location.href).href,
  wasm: new URL(ortWasm, self.location.href).href,
}
env.wasm.wasmPaths = ortWasmPaths
env.wasm.numThreads = 1
env.logLevel = 'error'

function filterOrtWarnings(): void {
  const wrap = (original: (...args: unknown[]) => void) => (...args: unknown[]) => {
    if (args.some((arg) => typeof arg === 'string' && arg.includes('[W:onnxruntime:'))) return
    original(...args)
  }
  console.warn = wrap(console.warn.bind(console))
  console.error = wrap(console.error.bind(console))
}

filterOrtWarnings()

// 桌面端打包后页面为 file:// 协议，模型通过 Blob URL 读取，不依赖 HTTP 服务。
if (self.location.protocol === 'file:') {
  const href = self.location.href
  const pathname = self.location.pathname
  Object.defineProperty(self, 'location', {
    configurable: true,
    value: { protocol: 'https:', href, origin: 'https://local.ocr', pathname },
  })
}

// OpenCV 与 paddleocr-js 在 Worker 中需要 canvas 构造器与 document.createElement('canvas')。
if (typeof globalThis.HTMLCanvasElement === 'undefined') {
  Object.defineProperty(globalThis, 'HTMLCanvasElement', { configurable: true, value: class HTMLCanvasElement {} })
}
if (typeof globalThis.HTMLImageElement === 'undefined') {
  Object.defineProperty(globalThis, 'HTMLImageElement', { configurable: true, value: class HTMLImageElement {} })
}
if (typeof globalThis.document === 'undefined') {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      currentScript: null,
      createElement(tag: string) {
        if (tag !== 'canvas') throw new Error('Unsupported OCR surface')
        return new OffscreenCanvas(1, 1)
      },
    },
  })
}

let ocr: PaddleOCR | undefined

function toBlob(bytes: Uint8Array): Blob {
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer as ArrayBuffer
    : bytes.slice().buffer as ArrayBuffer
  return new Blob([buffer], { type: 'application/octet-stream' })
}

async function createOcr(detection: Uint8Array, recognition: Uint8Array): Promise<PaddleOCR> {
  const detectionUrl = URL.createObjectURL(toBlob(detection))
  const recognitionUrl = URL.createObjectURL(toBlob(recognition))
  try {
    return await PaddleOCR.create({
      textDetectionModelName: 'PP-OCRv5_mobile_det',
      textRecognitionModelName: 'PP-OCRv5_mobile_rec',
      textDetectionModelAsset: { url: detectionUrl },
      textRecognitionModelAsset: { url: recognitionUrl },
      ortOptions: { backend: 'wasm', numThreads: 1, simd: true },
      worker: false,
    }) as PaddleOCR
  } finally {
    URL.revokeObjectURL(detectionUrl)
    URL.revokeObjectURL(recognitionUrl)
  }
}

async function recognizeImage(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<OcrLine[]> {
  if (!ocr) throw new Error('OCR not initialized')
  const pixels = new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength)
  const [result] = await ocr.predict(new ImageData(pixels, width, height))
  return (result?.items ?? []).map((line) => {
    const xs = line.poly.map((point) => point[0])
    const ys = line.poly.map((point) => point[1])
    return {
      text: line.text,
      score: line.score,
      box: {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      },
    }
  })
}

self.onmessage = async ({ data: request }) => {
  try {
    if (request.assets) {
      const [detection, recognition] = request.assets as [Uint8Array, Uint8Array]
      ocr = await createOcr(detection, recognition)
      if (request.initOnly) {
        self.postMessage({ ready: true })
        return
      }
    }
    const lines = await recognizeImage(request.data, request.width, request.height)
    self.postMessage({ lines })
  } catch {
    self.postMessage({ error: true })
  }
}
