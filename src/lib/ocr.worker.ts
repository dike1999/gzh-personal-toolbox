import type { OcrLine } from './ocr'
import ortMjs from '../assets/ort/ort-wasm-simd-threaded.mjs?url'
import ortWasm from '../assets/ort/ort-wasm-simd-threaded.wasm?url'
import Ocr from '@gutenye/ocr-browser'
import { env } from 'onnxruntime-web'

// ImageRaw only uses createElement('canvas') for raw image input and resizing.
Object.defineProperty(globalThis, 'document', { value: {
  createElement(tag: string) {
    if (tag !== 'canvas') throw new Error('Unsupported OCR surface')
    return new OffscreenCanvas(1, 1)
  },
} })
env.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }
env.wasm.numThreads = 1
let ocr: Ocr

async function recognizeImage(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<OcrLine[]> {
  const result = await ocr.detect({ data, width, height })
  const scaleX = width / result.resizedImageWidth
  const scaleY = height / result.resizedImageHeight
  return result.texts.map((line) => {
    const points = line.box ?? []
    const xs = points.map((point) => point[0])
    const ys = points.map((point) => point[1])
    return {
      text: line.text,
      score: line.mean,
      box: {
        x0: Math.min(...xs) * scaleX,
        y0: Math.min(...ys) * scaleY,
        x1: Math.max(...xs) * scaleX,
        y1: Math.max(...ys) * scaleY,
      },
    }
  })
}

self.onmessage = async ({ data: request }) => {
  try {
    if (request.assets) {
      const [detection, recognition, dictionary] = request.assets
      const binary = Array.from(dictionary as Uint8Array, n => String.fromCharCode(n)).join('')
      ocr = await Ocr.create({ models: {
        detectionPath: detection,
        recognitionPath: recognition,
        dictionaryPath: 'data:text/plain;base64,' + btoa(binary),
      } })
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
