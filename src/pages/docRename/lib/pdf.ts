import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import jsQR from 'jsqr'
import type { DocLine, OcrPage, PageData } from './types'
import { normalizeCjkText } from './cjk'
import { setOcrBooting } from '../../../lib/ocrStatus'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const OCR_DPI = 150
const QR_ZOOM = 4
const QR_CROP_RIGHT = 0.25
const QR_CROP_BOTTOM = 0.16

function isCjk(char: string): boolean {
  return /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(char)
}

function joinSpans(parts: string[]): string {
  let output = ''
  for (const part of parts) {
    if (!part) continue
    if (!output) {
      output = part
      continue
    }
    const left = output[output.length - 1]
    const right = part[0]
    if (isCjk(left) || isCjk(right)) {
      output += part
    } else {
      output += ` ${part}`
    }
  }
  return output.replace(/\s+/g, ' ').trim()
}

function buildPageData(
  width: number,
  height: number,
  items: Array<{
    str: string
    transform: number[]
    width: number
    height: number
  }>,
): PageData {
  const groups: Array<{ baseline: number; parts: string[]; x0: number; x1: number; y0: number; y1: number }> = []

  for (const item of items) {
    const text = normalizeCjkText(item.str)
    if (!text || !text.trim()) continue
    const baseline = item.transform[5]
    const itemHeight = item.height || Math.abs(item.transform[3]) || 10
    const x0 = item.transform[4]
    const x1 = x0 + (item.width || 0)
    const y0 = height - baseline - itemHeight
    const y1 = height - baseline
    const current = groups[groups.length - 1]
    if (current && Math.abs(current.baseline - baseline) <= 3) {
      current.parts.push(text)
      current.x0 = Math.min(current.x0, x0)
      current.x1 = Math.max(current.x1, x1)
      current.y0 = Math.min(current.y0, y0)
      current.y1 = Math.max(current.y1, y1)
    } else {
      groups.push({ baseline, parts: [text], x0, x1, y0, y1 })
    }
  }

  const lines: DocLine[] = groups
    .map((group) => ({
      text: joinSpans(group.parts),
      x0: group.x0,
      x1: group.x1,
      y0: group.y0,
      y1: group.y1,
      centerY: (group.y0 + group.y1) / 2,
    }))
    .filter((line) => line.text)
    .sort((a, b) => (Math.abs(a.centerY - b.centerY) < 3 ? a.x0 - b.x0 : a.centerY - b.centerY))

  const rows: string[] = []
  let currentRow: DocLine[] = []
  for (const line of lines) {
    const last = currentRow[currentRow.length - 1]
    if (!last || Math.abs(line.centerY - last.centerY) < 10) {
      currentRow.push(line)
    } else {
      rows.push(currentRow.map((item) => item.text).join(' '))
      currentRow = [line]
    }
  }
  if (currentRow.length) rows.push(currentRow.map((item) => item.text).join(' '))

  return {
    width,
    height,
    lines,
    rows,
    text: lines.map((line) => line.text).join('\n'),
  }
}

export async function loadPdfDocument(data: Uint8Array): Promise<PDFDocumentProxy> {
  return pdfjsLib.getDocument({ data, isEvalSupported: false }).promise
}

const pageCache = new WeakMap<PDFPageProxy, PageData>()

export async function readPageData(pdf: PDFDocumentProxy, pageNumber: number): Promise<PageData> {
  const page = await pdf.getPage(pageNumber)
  const cached = pageCache.get(page)
  if (cached) return cached
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const items = (
    content.items as Array<{
      str: string
      transform: number[]
      width: number
      height: number
    }>
  )
    .filter((item) => typeof item.str === 'string')
    .map((item) => ({
      str: item.str,
      transform: item.transform,
      width: item.width,
      height: item.height,
    }))
  const result = buildPageData(viewport.width, viewport.height, items)
  pageCache.set(page, result)
  return result
}

let idle: number | undefined
let ocrWorkerPromise: Promise<Awaited<ReturnType<typeof importWorker>>> | null = null

async function importWorker() {
  const { createWorker } = await import('tesseract.js')
  return createWorker('chi_sim', 1, {
    workerPath: './tesseract/worker.min.js',
    corePath: './tesseract/core',
    langPath: './tesseract/lang',
    workerBlobURL: false,
    logger: () => undefined,
  })
}

async function renderPageCanvas(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 Canvas 上下文')
  await page.render({ canvasContext: context, viewport }).promise
  return canvas
}

function withCancel<T>(promise: Promise<T>, shouldStop?: () => boolean): Promise<T> {
  if (!shouldStop) return promise
  return new Promise<T>((resolve, reject) => {
    const timer = setInterval(() => {
      if (shouldStop()) {
        clearInterval(timer)
        reject(new Error('已终止'))
      }
    }, 100)
    promise.then(
      (value) => {
        clearInterval(timer)
        resolve(value)
      },
      (error) => {
        clearInterval(timer)
        reject(error)
      },
    )
  })
}

export async function ocrPdfPages(
  pdf: PDFDocumentProxy,
  maxPages: number,
  onProgress?: (message: string) => void,
  shouldStop?: () => boolean,
): Promise<OcrPage[]> {
  window.clearTimeout(idle)
  const scale = OCR_DPI / 72
  if (!ocrWorkerPromise) {
    setOcrBooting('tesseract', true)
    ocrWorkerPromise = importWorker()
      .catch((error) => {
        ocrWorkerPromise = null
        throw error
      })
      .finally(() => {
        setOcrBooting('tesseract', false)
      })
  }
  const worker = await withCancel(ocrWorkerPromise, shouldStop)
  const results: OcrPage[] = []
  const pageCount = Math.min(pdf.numPages, maxPages)
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    if (shouldStop?.()) throw new Error('已终止')
    onProgress?.(`OCR 识别第 ${pageNumber}/${pageCount} 页`)
    const page = await pdf.getPage(pageNumber)
    const canvas = await renderPageCanvas(page, scale)
    const result = await withCancel(worker.recognize(canvas, {}, { blocks: true }), shouldStop)
      .finally(() => { canvas.width = canvas.height = 0; page.cleanup() })
    if (shouldStop?.()) throw new Error('已终止')
    const data = result.data as unknown as {
      text?: string
      blocks?: Array<{
        paragraphs?: Array<{
          lines?: Array<{
            text?: string
            bbox?: { x0: number; y0: number; x1: number; y1: number }
          }>
        }>
      }>
    }
    const lines: DocLine[] = []
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          const text = (line.text ?? '').trim()
          if (!text || !line.bbox) continue
          lines.push({
            text,
            x0: line.bbox.x0 / scale,
            x1: line.bbox.x1 / scale,
            y0: line.bbox.y0 / scale,
            y1: line.bbox.y1 / scale,
            centerY: (line.bbox.y0 + line.bbox.y1) / 2 / scale,
          })
        }
      }
    }
    if (!lines.length && data.text) {
      data.text.split(/\r?\n/).forEach((text, index) => {
        const value = text.trim()
        if (!value) return
        const y = index * 20
        lines.push({ text: value, x0: 0, x1: 1000, y0: y, y1: y + 18, centerY: y + 9 })
      })
    }
    lines.sort((a, b) => a.centerY - b.centerY || a.x0 - b.x0)
    results.push({ lines, text: lines.map((line) => line.text).join('\n') })
  }
  return results
}

export async function terminateOcrWorker(): Promise<void> {
  window.clearTimeout(idle)
  const pending = ocrWorkerPromise
  ocrWorkerPromise = null
  if (!pending) return
  try {
    const worker = await pending
    await worker.terminate()
  } catch {
    // worker already failed
  }
}

export function releaseOcrWhenIdle() {
  window.clearTimeout(idle)
  idle = window.setTimeout(() => void terminateOcrWorker(), 120000)
}

function clonePixels(source: Uint8ClampedArray): Uint8ClampedArray {
  return new Uint8ClampedArray(source)
}

function toGray(pixels: Uint8ClampedArray): Uint8ClampedArray {
  const output = clonePixels(pixels)
  for (let index = 0; index < output.length; index += 4) {
    const gray = Math.round(0.299 * output[index] + 0.587 * output[index + 1] + 0.114 * output[index + 2])
    output[index] = gray
    output[index + 1] = gray
    output[index + 2] = gray
  }
  return output
}

function toThreshold(pixels: Uint8ClampedArray): Uint8ClampedArray {
  const gray = toGray(pixels)
  for (let index = 0; index < gray.length; index += 4) {
    const value = gray[index] > 160 ? 255 : 0
    gray[index] = value
    gray[index + 1] = value
    gray[index + 2] = value
  }
  return gray
}

function toSharpen(pixels: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const gray = toGray(pixels)
  const output = clonePixels(gray)
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      for (let ky = -1; ky <= 1; ky += 1) {
        for (let kx = -1; kx <= 1; kx += 1) {
          const sx = Math.min(width - 1, Math.max(0, x + kx))
          const sy = Math.min(height - 1, Math.max(0, y + ky))
          const index = (sy * width + sx) * 4
          sum += gray[index] * kernel[(ky + 1) * 3 + (kx + 1)]
        }
      }
      const index = (y * width + x) * 4
      const value = Math.min(255, Math.max(0, sum))
      output[index] = value
      output[index + 1] = value
      output[index + 2] = value
    }
  }
  return output
}

export async function decodePdfQr(pdf: PDFDocumentProxy): Promise<string[]> {
  if (!pdf.numPages) return []
  const page = await pdf.getPage(1)
  const canvas = await renderPageCanvas(page, QR_ZOOM)
  const context = canvas.getContext('2d')
  if (!context) return []
  const width = Math.max(1, Math.floor(canvas.width * QR_CROP_RIGHT))
  const height = Math.max(1, Math.floor(canvas.height * QR_CROP_BOTTOM))
  const image = context.getImageData(0, 0, width, height)
  canvas.width = canvas.height = 0
  const variants = [
    image.data,
    toGray(image.data),
    toThreshold(image.data),
    toSharpen(image.data, width, height),
  ]
  for (const pixels of variants) {
    const decoded = jsQR(pixels, width, height, { inversionAttempts: 'attemptBoth' })
    if (decoded?.data) return [decoded.data]
  }
  return []
}

let mammothPromise: Promise<typeof import('mammoth')> | null = null

export async function extractDocxText(data: Uint8Array): Promise<string> {
  if (!mammothPromise) mammothPromise = import('mammoth')
  const mammoth = await mammothPromise
  const arrayBuffer = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer
  const result = await mammoth.extractRawText({ arrayBuffer })
  return normalizeCjkText(result.value).trim()
}
