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

let ocrPromise: Promise<import('@gutenye/ocr-browser').default> | null = null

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

async function getOcr() {
  if (!ocrPromise) {
    const ort = await import('onnxruntime-web')
    ort.env.wasm.wasmPaths = { mjs: ortMjs, wasm: ortWasm }
    const { default: Ocr } = await import('@gutenye/ocr-browser')
    const [detection, recognition, dictionary] = await Promise.all([
      loadAsset('det'),
      loadAsset('rec'),
      loadAsset('dict'),
    ])
    const dictionaryText = new TextDecoder().decode(dictionary)
    const dictionaryBinary = Array.from(new TextEncoder().encode(dictionaryText))
      .map((byte) => String.fromCharCode(byte))
      .join('')
    ocrPromise = Ocr.create({
      models: {
        detectionPath: detection as unknown as string,
        recognitionPath: recognition as unknown as string,
        dictionaryPath: `data:text/plain;base64,${btoa(dictionaryBinary)}`,
      },
    })
  }
  try {
    return await ocrPromise
  } catch (error) {
    ocrPromise = null
    throw error
  }
}

export async function recognizeImage(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<OcrLine[]> {
  const ocr = await getOcr()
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
import ortMjs from '../../../assets/ort/ort-wasm-simd-threaded.jsep.mjs?url'
import ortWasm from '../../../assets/ort/ort-wasm-simd-threaded.jsep.wasm?url'

