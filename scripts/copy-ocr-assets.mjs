import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const bundledOcr = path.join(root, 'resources/ocr')
const ort = path.join(root, 'node_modules/onnxruntime-web/dist')
const tesseractDist = path.join(root, 'node_modules/tesseract.js/dist')
const tesseractCore = path.join(root, 'node_modules/tesseract.js-core')
const tesseractLang = path.join(root, 'node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int')
const publicOcr = path.join(root, 'public/ocr')
const publicOrt = path.join(root, 'src/assets/ort')
const publicTesseract = path.join(root, 'public/tesseract')

const MODEL_BASE = 'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0'
const V5_MODELS = [
  {
    name: 'PP-OCRv5_mobile_det_onnx_infer.tar',
    sha256: '781056046c9ed77a15c94681605db6a0f62317c2e9cce6931c71da2478d4bc30',
  },
  {
    name: 'PP-OCRv5_mobile_rec_onnx_infer.tar',
    sha256: 'f7e792bc836f36e7ef895ad47c426d75b0b75b1650caa6d63fe9418441ffba8c',
  },
]
const STALE_V4_FILES = [
  'ch_PP-OCRv4_det_infer.onnx',
  'ch_PP-OCRv4_rec_infer.onnx',
  'ppocr_keys_v1.txt',
]

async function sizeOf(file) {
  try {
    return (await stat(file)).size
  } catch {
    return 0
  }
}

async function sha256Of(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

async function downloadModel(model) {
  const target = path.join(bundledOcr, model.name)
  const temp = target + '.download'
  const url = `${MODEL_BASE}/${model.name}`
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(180_000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      const digest = createHash('sha256').update(bytes).digest('hex')
      if (digest !== model.sha256) throw new Error(`sha256 不匹配（${digest}）`)
      await writeFile(temp, bytes)
      await rename(temp, target)
      console.log(`已下载 ${model.name}`)
      return
    } catch (error) {
      await unlink(temp).catch(() => {})
      if (attempt === 3) throw new Error(`下载 ${model.name} 失败：${error.message}`)
      console.warn(`下载 ${model.name} 第 ${attempt} 次失败，重试中`)
    }
  }
}

async function ensureV5Model(model) {
  const source = path.join(bundledOcr, model.name)
  if ((await sizeOf(source)) > 0 && (await sha256Of(source)) === model.sha256) return source
  await mkdir(bundledOcr, { recursive: true })
  console.log(`缺少 ${model.name}，从 Paddle 官方地址下载`)
  await downloadModel(model)
  return source
}

async function copyV5Model(model) {
  const source = await ensureV5Model(model)
  const target = path.join(publicOcr, model.name)
  if ((await sizeOf(target)) === (await sizeOf(source))) return
  await copyFile(source, target)
}

await mkdir(publicOcr, { recursive: true })
await mkdir(publicOrt, { recursive: true })
await mkdir(path.join(publicTesseract, 'core'), { recursive: true })
await mkdir(path.join(publicTesseract, 'lang'), { recursive: true })

for (const model of V5_MODELS) {
  await copyV5Model(model)
}
for (const name of STALE_V4_FILES) {
  await unlink(path.join(publicOcr, name)).catch(() => {})
}

for (const name of [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.wasm',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.jsep.mjs',
]) {
  await copyFile(path.join(ort, name), path.join(publicOrt, name))
}

await copyFile(path.join(tesseractDist, 'worker.min.js'), path.join(publicTesseract, 'worker.min.js'))
for (const name of [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
]) {
  await copyFile(path.join(tesseractCore, name), path.join(publicTesseract, 'core', name))
}
await copyFile(
  path.join(tesseractLang, 'chi_sim.traineddata.gz'),
  path.join(publicTesseract, 'lang', 'chi_sim.traineddata.gz'),
)

console.log('OCR assets prepared in public/ocr, public/ort and public/tesseract')
