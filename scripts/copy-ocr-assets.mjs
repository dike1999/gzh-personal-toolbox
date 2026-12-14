import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const models = path.join(root, 'node_modules/@gutenye/ocr-models/assets')
const ort = path.join(root, 'node_modules/onnxruntime-web/dist')
const publicOcr = path.join(root, 'public/ocr')
const publicOrt = path.join(root, 'src/assets/ort')

await mkdir(publicOcr, { recursive: true })
await mkdir(publicOrt, { recursive: true })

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

console.log('OCR assets copied to public/ocr and public/ort')
