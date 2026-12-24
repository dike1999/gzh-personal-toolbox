import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const models = path.join(root, 'node_modules/@gutenye/ocr-models/assets')
const ort = path.join(root, 'node_modules/onnxruntime-web/dist')
const tesseractDist = path.join(root, 'node_modules/tesseract.js/dist')
const tesseractCore = path.join(root, 'node_modules/tesseract.js-core')
const tesseractLang = path.join(root, 'node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int')
const publicOcr = path.join(root, 'public/ocr')
const publicOrt = path.join(root, 'src/assets/ort')
const publicTesseract = path.join(root, 'public/tesseract')

await mkdir(publicOcr, { recursive: true })
await mkdir(publicOrt, { recursive: true })
await mkdir(path.join(publicTesseract, 'core'), { recursive: true })
await mkdir(path.join(publicTesseract, 'lang'), { recursive: true })

for (const name of [
  'ch_PP-OCRv4_det_infer.onnx',
  'ch_PP-OCRv4_rec_infer.onnx',
  'ppocr_keys_v1.txt',
]) {
  await copyFile(path.join(models, name), path.join(publicOcr, name))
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

console.log('OCR assets copied to public/ocr, public/ort and public/tesseract')
