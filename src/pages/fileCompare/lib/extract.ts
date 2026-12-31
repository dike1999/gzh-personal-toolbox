import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { shouldUseConservativeOcr } from '../../../lib/device'
import { prepareOcr, recognizeImage } from '../../../lib/ocr'
import type { OcrLine } from '../../../lib/ocr'
import { compareDocuments } from './align.ts'
import {
  CHECKBOX_PAD, CHECKBOX_REVIEW_SCALE, compareCheckboxPatches, singleSidedCheckbox,
  type CheckboxPatch, type CheckboxReview,
} from './checkboxReview.ts'
import { sharedOcrPages, similarPageSize } from './pageLayout.ts'
import type {
  Box,
  CheckboxModel,
  DocumentData,
  HLine,
  ImageRegion,
  PageData,
  TextRun,
} from '../types'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const OCR_SCALE = 4
const MAX_OCR_PIXELS = 12_000_000
const CROP_INK_LUMA = 190
const CONSERVATIVE_OCR = shouldUseConservativeOcr()
const OCR_CONCURRENCY = CONSERVATIVE_OCR ? 1 : 2

const STROKE_OPS = new Set([
  pdfjsLib.OPS.stroke,
  pdfjsLib.OPS.closeStroke,
  pdfjsLib.OPS.fillStroke,
  pdfjsLib.OPS.eoFillStroke,
  pdfjsLib.OPS.closeFillStroke,
  pdfjsLib.OPS.closeEOFillStroke,
])
const STATE_OPS = new Set([
  pdfjsLib.OPS.setGState,
  pdfjsLib.OPS.setLineWidth,
  pdfjsLib.OPS.setLineCap,
  pdfjsLib.OPS.setLineJoin,
  pdfjsLib.OPS.setMiterLimit,
  pdfjsLib.OPS.setDash,
  pdfjsLib.OPS.setStrokeRGBColor,
  pdfjsLib.OPS.setFillRGBColor,
  pdfjsLib.OPS.setStrokeGray,
  pdfjsLib.OPS.setFillGray,
  pdfjsLib.OPS.setStrokeColor,
  pdfjsLib.OPS.setFillColor,
  pdfjsLib.OPS.setStrokeColorN,
  pdfjsLib.OPS.setFillColorN,
])
const PAINT_STOP_OPS = new Set([
  pdfjsLib.OPS.fill,
  pdfjsLib.OPS.eoFill,
  pdfjsLib.OPS.eoClip,
  pdfjsLib.OPS.clip,
  pdfjsLib.OPS.endPath,
])

export interface ExtractProgress {
  phase: 'read' | 'ocr' | 'compare'
  done: number
  total: number
  label: string
}

interface PageDraft {
  page: number
  width: number
  height: number
  runs: TextRun[]
  highlights: Box[]
  hLines: HLine[]
  imageRegions: ImageRegion[]
  checkboxCandidates: Array<{ box: Box; source: 'vector' | 'image'; darkCenter?: boolean }>
}

interface ImageInkStats {
  hasInk: boolean
  darkCenter: boolean
}

function readImageInkStats(page: PDFPageProxy, objectId: string): ImageInkStats | undefined {
  if (!objectId) return undefined
  let image: { width?: number; height?: number; kind?: number; data?: Uint8Array } | undefined
  try {
    if (page.objs.has(objectId)) image = page.objs.get(objectId) as typeof image
    else if (page.commonObjs?.has(objectId)) image = page.commonObjs.get(objectId) as typeof image
  } catch {
    return undefined
  }
  if (!image?.width || !image.height || !image.data) return undefined
  const channels = image.kind === 3 ? 4 : image.kind === 2 ? 3 : 0
  if (!channels) return undefined
  const { width, height, data } = image
  if (data.length < width * height * channels) return undefined
  const step = Math.max(1, Math.floor((width * height) / 120_000))
  let ink = 0
  let total = 0
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const offset = (y * width + x) * channels
      const luma = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
      total += 1
      if (luma < 170) ink += 1
    }
  }
  const insetX = Math.max(1, Math.round(width * 0.22))
  const insetY = Math.max(1, Math.round(height * 0.22))
  let dark = 0
  let centerTotal = 0
  for (let y = insetY; y < height - insetY; y += step) {
    for (let x = insetX; x < width - insetX; x += step) {
      const offset = (y * width + x) * channels
      const luma = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
      centerTotal += 1
      if (luma < 140) dark += 1
    }
  }
  return {
    hasInk: total > 0 && ink / total > 0.002,
    darkCenter: centerTotal > 0 && dark / centerTotal > 0.03,
  }
}

function normalizeBox(x0: number, y0: number, x1: number, y1: number): Box {
  return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) }
}

function boxArea(box: Box): number {
  return Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0)
}

function intersectionRatio(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const h = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  const area = boxArea(a)
  return area > 0 ? (w * h) / area : 0
}

function centerInside(inner: Box, outer: Box, pad = 1): boolean {
  const cx = (inner.x0 + inner.x1) / 2
  const cy = (inner.y0 + inner.y1) / 2
  return cx >= outer.x0 - pad && cx <= outer.x1 + pad && cy >= outer.y0 - pad && cy <= outer.y1 + pad
}

function mapPoint(ctm: number[], x: number, y: number): [number, number] {
  return [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]
}

function toPagePoint(ctm: number[], pageHeight: number, x: number, y: number): [number, number] {
  const [px, py] = mapPoint(ctm, x, y)
  return [px, pageHeight - py]
}

type PdfOperatorList = Awaited<ReturnType<PDFPageProxy['getOperatorList']>>

function isStrokedPath(ops: PdfOperatorList, index: number): boolean {
  for (let i = index + 1; i < Math.min(ops.fnArray.length, index + 14); i++) {
    const fn = ops.fnArray[i]
    if (STROKE_OPS.has(fn)) return true
    if (PAINT_STOP_OPS.has(fn) || fn === pdfjsLib.OPS.constructPath) return false
    if (!STATE_OPS.has(fn)) return false
  }
  return false
}

function appendSegment(hLines: HLine[], a: [number, number], b: [number, number]): void {
  const dx = Math.abs(b[0] - a[0])
  const dy = Math.abs(b[1] - a[1])
  if (dy < 0.6 && dx >= 24) {
    hLines.push({ y: (a[1] + b[1]) / 2, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) })
  }
}

function scanStrokedPath(
  ops: PdfOperatorList,
  index: number,
  ctm: number[],
  pageHeight: number,
  pageWidth: number,
  hLines: HLine[],
  boxCandidates: Box[],
): void {
  const [opList, args] = ops.argsArray[index] as [number[], number[], number[]]
  const points: Array<[number, number]> = []
  let cursor = 0
  let current: [number, number] | null = null
  let start: [number, number] | null = null
  let isRectangle = false
  const push = (from: [number, number], to: [number, number]) => {
    const a = toPagePoint(ctm, pageHeight, from[0], from[1])
    const b = toPagePoint(ctm, pageHeight, to[0], to[1])
    appendSegment(hLines, a, b)
  }
  for (const op of opList) {
    if (op === pdfjsLib.OPS.moveTo || op === 13) {
      current = [args[cursor], args[cursor + 1]]
      start = current
      points.push(toPagePoint(ctm, pageHeight, current[0], current[1]))
      cursor += 2
    } else if (op === 14) {
      const next: [number, number] = [args[cursor], args[cursor + 1]]
      cursor += 2
      if (current) {
        push(current, next)
        points.push(toPagePoint(ctm, pageHeight, next[0], next[1]))
      }
      current = next
    } else if (op === 18) {
      if (current && start) push(current, start)
      current = start
    } else if (op === 19) {
      isRectangle = true
      const [x, y, w, h] = args.slice(cursor, cursor + 4)
      cursor += 4
      const corners: Array<[number, number]> = [
        toPagePoint(ctm, pageHeight, x, y),
        toPagePoint(ctm, pageHeight, x + w, y),
        toPagePoint(ctm, pageHeight, x + w, y + h),
        toPagePoint(ctm, pageHeight, x, y + h),
      ]
      for (let i = 0; i < 4; i++) {
        appendSegment(hLines, corners[i], corners[(i + 1) % 4])
        points.push(corners[i])
      }
      current = null
    } else if (op === 15 || op === 16 || op === 17) {
      cursor += 6
      current = cursor >= 2 ? [args[cursor - 2], args[cursor - 1]] : current
    }
  }
  if (points.length < 4) return
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const box = normalizeBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
  const bw = box.x1 - box.x0
  const bh = box.y1 - box.y0
  if (bw < 7 || bh < 7 || bw > 28 || bh > 28) return
  const aspect = bw / Math.max(bh, 0.1)
  if (aspect < 0.6 || aspect > 1.65) return
  if (!isRectangle && points.length < 4) return
  if (box.x0 <= 0 || box.y0 <= 0 || box.x1 >= pageWidth - 1 || box.y1 >= pageHeight - 1) return
  boxCandidates.push(box)
}

function dedupeBoxes(boxes: Box[], tolerance = 2): Box[] {
  const result: Box[] = []
  for (const box of boxes) {
    const cx = (box.x0 + box.x1) / 2
    const cy = (box.y0 + box.y1) / 2
    const duplicate = result.some((other) => {
      const ox = (other.x0 + other.x1) / 2
      const oy = (other.y0 + other.y1) / 2
      return Math.abs(cx - ox) <= tolerance && Math.abs(cy - oy) <= tolerance
    })
    if (!duplicate) result.push(box)
  }
  return result
}
function extractPageGeometry(page: PDFPageProxy, pageNo: number, width: number, height: number) {
  const hLines: HLine[] = []
  const vectorBoxes: Box[] = []
  const imageRegions: ImageRegion[] = []
  const imageCheckboxes: Array<{ box: Box; objectId: string }> = []
  return page.getOperatorList().then((ops) => {
    let ctm = [1, 0, 0, 1, 0, 0]
    const stack: number[][] = []
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i]
      if (fn === pdfjsLib.OPS.save) stack.push(ctm.slice())
      else if (fn === pdfjsLib.OPS.restore) ctm = stack.pop() ?? ctm
      else if (fn === pdfjsLib.OPS.transform) ctm = pdfjsLib.Util.transform(ctm, ops.argsArray[i])
      else if (fn === pdfjsLib.OPS.paintFormXObjectBegin) {
        stack.push(ctm.slice())
        const matrix = ops.argsArray[i]?.[0]
        if (Array.isArray(matrix)) ctm = pdfjsLib.Util.transform(ctm, matrix)
      } else if (fn === pdfjsLib.OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm
      else if (fn === pdfjsLib.OPS.constructPath && isStrokedPath(ops, i)) {
        scanStrokedPath(ops, i, ctm, height, width, hLines, vectorBoxes)
      } else if (
        fn === pdfjsLib.OPS.paintImageXObject ||
        fn === pdfjsLib.OPS.paintImageMaskXObject ||
        fn === pdfjsLib.OPS.paintInlineImageXObject
      ) {
        const args = ops.argsArray[i] ?? []
        const objectId = typeof args[0] === 'string' ? args[0] : ''
        const imageWidth = typeof args[1] === 'number' ? args[1] : 0
        const imageHeight = typeof args[2] === 'number' ? args[2] : 0
        const p1 = toPagePoint(ctm, height, 0, 0)
        const p2 = toPagePoint(ctm, height, 1, 1)
        const box = normalizeBox(p1[0], p1[1], p2[0], p2[1])
        if (box.x1 - box.x0 < 1 || box.y1 - box.y0 < 1) continue
        const bw = box.x1 - box.x0
        const bh = box.y1 - box.y0
        const aspect = bw / Math.max(bh, 0.1)
        if (bw >= 8 && bh >= 8 && bw <= 26 && bh <= 26 && aspect >= 0.65 && aspect <= 1.55) {
          imageCheckboxes.push({ box, objectId })
        }
        if (bw > width * 0.95 && bh > height * 0.95) continue
        imageRegions.push({ box, imageWidth, imageHeight, objectId })
      }
    }
    const lineY = new Map<number, HLine[]>()
    for (const line of hLines) {
      if (line.x1 - line.x0 < 24) continue
      const key = Math.round(line.y * 2) / 2
      const list = lineY.get(key) ?? []
      list.push(line)
      lineY.set(key, list)
    }
    const mergedLines: HLine[] = []
    for (const list of lineY.values()) {
      const sorted = list.slice().sort((a, b) => a.x0 - b.x0)
      let current = { ...sorted[0] }
      for (let i = 1; i < sorted.length; i++) {
        const next = sorted[i]
        if (next.x0 <= current.x1 + 3) current.x1 = Math.max(current.x1, next.x1)
        else {
          mergedLines.push(current)
          current = { ...next }
        }
      }
      mergedLines.push(current)
    }
    const vectorUnique = dedupeBoxes(vectorBoxes, 2.5)
    const statsCache = new Map<string, ImageInkStats | undefined>()
    const statsOf = (objectId: string): ImageInkStats | undefined => {
      if (!objectId) return undefined
      if (!statsCache.has(objectId)) statsCache.set(objectId, readImageInkStats(page, objectId))
      return statsCache.get(objectId)
    }
    for (const image of imageRegions) {
      const stats = statsOf(image.objectId)
      if (stats) image.hasInk = stats.hasInk
    }
    const imageCheckboxUnique: Array<{ box: Box; objectId: string }> = []
    for (const item of imageCheckboxes) {
      const cx = (item.box.x0 + item.box.x1) / 2
      const cy = (item.box.y0 + item.box.y1) / 2
      const duplicate = imageCheckboxUnique.some((other) => {
        const ox = (other.box.x0 + other.box.x1) / 2
        const oy = (other.box.y0 + other.box.y1) / 2
        return Math.abs(cx - ox) <= 2.5 && Math.abs(cy - oy) <= 2.5
      })
      if (!duplicate) imageCheckboxUnique.push(item)
    }
    const mergedCandidates: PageDraft['checkboxCandidates'] = [
      ...vectorUnique.map((box) => ({ box, source: 'vector' as const })),
      ...imageCheckboxUnique.map((item) => ({
        box: item.box,
        source: 'image' as const,
        darkCenter: statsOf(item.objectId)?.darkCenter,
      })),
    ]
    const checkboxCandidates: PageDraft['checkboxCandidates'] = []
    for (const candidate of mergedCandidates) {
      const cx = (candidate.box.x0 + candidate.box.x1) / 2
      const cy = (candidate.box.y0 + candidate.box.y1) / 2
      const exists = checkboxCandidates.some((other) => {
        const ox = (other.box.x0 + other.box.x1) / 2
        const oy = (other.box.y0 + other.box.y1) / 2
        return Math.abs(cx - ox) <= 2.5 && Math.abs(cy - oy) <= 2.5
      })
      if (!exists) checkboxCandidates.push(candidate)
    }
    return {
      page: pageNo,
      width,
      height,
      runs: [] as TextRun[],
      highlights: [] as Box[],
      hLines: mergedLines,
      imageRegions,
      checkboxCandidates,
    } satisfies PageDraft
  })
}

async function renderPageCanvas(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  const baseViewport = page.getViewport({ scale: 1 })
  const basePixels = Math.max(1, baseViewport.width * baseViewport.height)
  const adaptiveScale = Math.max(0.75, Math.min(scale, Math.sqrt(MAX_OCR_PIXELS / basePixels)))
  const viewport = page.getViewport({ scale: adaptiveScale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('画布不可用')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({
    canvasContext: context,
    viewport,
    annotationMode: pdfjsLib.AnnotationMode.DISABLE,
  }).promise
  return canvas
}

function darknessRatio(canvas: HTMLCanvasElement, box: Box, pageWidth: number, pageHeight: number): number {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return 0
  const sx = canvas.width / pageWidth
  const sy = canvas.height / pageHeight
  const x0 = Math.max(0, Math.floor(box.x0 * sx))
  const y0 = Math.max(0, Math.floor(box.y0 * sy))
  const x1 = Math.min(canvas.width, Math.ceil(box.x1 * sx))
  const y1 = Math.min(canvas.height, Math.ceil(box.y1 * sy))
  const w = x1 - x0
  const h = y1 - y0
  if (w < 4 || h < 4) return 0
  const inset = Math.max(1, Math.round(Math.min(w, h) * 0.22))
  const data = context.getImageData(x0 + inset, y0 + inset, w - inset * 2, h - inset * 2).data
  let dark = 0
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const luma = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    if (luma < 140) dark += 1
    total += 1
  }
  return total ? dark / total : 0
}

function regionInkRatio(canvas: HTMLCanvasElement, box: Box, pageWidth: number, pageHeight: number): number {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return 0
  const sx = canvas.width / pageWidth
  const sy = canvas.height / pageHeight
  const x0 = Math.max(0, Math.floor(box.x0 * sx))
  const y0 = Math.max(0, Math.floor(box.y0 * sy))
  const x1 = Math.min(canvas.width, Math.ceil(box.x1 * sx))
  const y1 = Math.min(canvas.height, Math.ceil(box.y1 * sy))
  const w = x1 - x0
  const h = y1 - y0
  if (w < 2 || h < 2) return 0
  const data = context.getImageData(x0, y0, w, h).data
  let dark = 0
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const luma = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    if (luma < 170) dark += 1
    total += 1
  }
  return total ? dark / total : 0
}

function cropRegion(
  canvas: HTMLCanvasElement,
  box: Box,
  pageWidth: number,
  pageHeight: number,
  pad: number,
): { data: ImageData; region: Box } | null {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  const sx = canvas.width / pageWidth
  const sy = canvas.height / pageHeight
  const region = {
    x0: Math.max(0, box.x0 - pad),
    y0: Math.max(0, box.y0 - pad),
    x1: Math.min(pageWidth, box.x1 + pad),
    y1: Math.min(pageHeight, box.y1 + pad),
  }
  const x0 = Math.max(0, Math.floor(region.x0 * sx))
  const y0 = Math.max(0, Math.floor(region.y0 * sy))
  const x1 = Math.min(canvas.width, Math.ceil(region.x1 * sx))
  const y1 = Math.min(canvas.height, Math.ceil(region.y1 * sy))
  const w = x1 - x0
  const h = y1 - y0
  if (w < 4 || h < 4) return null
  return { data: context.getImageData(x0, y0, w, h), region }
}

function cleanCropBorders(image: ImageData): void {
  const { width, height, data } = image
  if (width < 12 || height < 12) return
  const darkRows = new Uint32Array(height)
  const darkCols = new Uint32Array(width)
  let total = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      const luma = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
      if (luma < CROP_INK_LUMA) {
        darkRows[y] += 1
        darkCols[x] += 1
        total += 1
      }
    }
  }
  if (total === 0 || total / (width * height) > 0.35) return
  const removeCols = new Uint8Array(width)
  const removeRows = new Uint8Array(height)
  let colCount = 0
  let rowCount = 0
  for (let x = 0; x < width; x += 1) {
    if (darkCols[x] > height * 0.75) {
      removeCols[x] = 1
      colCount += 1
    }
  }
  for (let y = 0; y < height; y += 1) {
    if (darkRows[y] > width * 0.75) {
      removeRows[y] = 1
      rowCount += 1
    }
  }
  if (!colCount && !rowCount) return
  if (colCount > width * 0.12 || rowCount > height * 0.12) return
  const whiten = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const offset = (y * width + x) * 4
    data[offset] = 255
    data[offset + 1] = 255
    data[offset + 2] = 255
  }
  for (let x = 0; x < width; x += 1) {
    if (!removeCols[x]) continue
    for (let y = 0; y < height; y += 1) {
      for (let dx = -1; dx <= 1; dx += 1) whiten(x + dx, y)
    }
  }
  for (let y = 0; y < height; y += 1) {
    if (!removeRows[y]) continue
    for (let x = 0; x < width; x += 1) {
      for (let dy = -1; dy <= 1; dy += 1) whiten(x, y + dy)
    }
  }
}

function hasUncoveredInk(image: ImageData, region: Box, knownBoxes: readonly Box[]): boolean {
  const { data, width, height } = image
  const sx = width / (region.x1 - region.x0)
  const sy = height / (region.y1 - region.y0)
  const boxes = knownBoxes.map(box => ({
    x0: Math.max(0, Math.floor((box.x0 - region.x0) * sx)),
    y0: Math.max(0, Math.floor((box.y0 - region.y0) * sy)),
    x1: Math.min(width, Math.ceil((box.x1 - region.x0) * sx)),
    y1: Math.min(height, Math.ceil((box.y1 - region.y0) * sy)),
  })).filter(box => box.x0 < box.x1 && box.y0 < box.y1)
  const covered = new Uint8Array(width)
  for (let y = 0; y < height; y++) {
    covered.fill(0)
    for (const box of boxes) {
      if (y >= box.y0 && y < box.y1) covered.fill(1, box.x0, box.x1)
    }
    for (let x = 0; x < width; x++) {
      if (covered[x]) continue
      const offset = (y * width + x) * 4
      const luma = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
      if (luma < CROP_INK_LUMA) return true
    }
  }
  return false
}

function overlapsAny(box: Box, others: Box[], ratio = 0.35): boolean {
  return others.some((other) => intersectionRatio(box, other) >= ratio || centerInside(box, other))
}

function throwIfStopped(shouldStop?: () => boolean): void {
  if (shouldStop?.()) throw new DOMException('已取消比对', 'AbortError')
}

interface OcrRegionPlan {
  box: Box
  hasInk?: boolean
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function canvasHasInk(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const step = Math.max(1, Math.floor(canvas.height / 128))
  for (let y = 0; y < canvas.height; y += step) {
    const row = context.getImageData(0, y, canvas.width, 1).data
    for (let i = 0; i < row.length; i += 4) {
      const luma = row[i] * 0.299 + row[i + 1] * 0.587 + row[i + 2] * 0.114
      if (luma < 220) return true
    }
  }
  return false
}

function detectRenderIssue(
  canvas: HTMLCanvasElement,
  draft: PageDraft,
  regions: OcrRegionPlan[],
): boolean {
  const expectsInk =
    draft.runs.length > 0 ||
    draft.imageRegions.some((image) => image.hasInk === true) ||
    draft.checkboxCandidates.some((candidate) => candidate.darkCenter === true)
  if (expectsInk && !canvasHasInk(canvas)) return true
  for (const candidate of draft.checkboxCandidates) {
    if (candidate.source !== 'image' || candidate.darkCenter !== true) continue
    if (darknessRatio(canvas, candidate.box, draft.width, draft.height) <= 0.03) return true
  }
  for (const region of regions) {
    if (region.hasInk !== true) continue
    if (regionInkRatio(canvas, region.box, draft.width, draft.height) <= 0.002) return true
  }
  return false
}

function dedupeOcrRegions(regions: OcrRegionPlan[]): OcrRegionPlan[] {
  const result: OcrRegionPlan[] = []
  for (const region of regions) {
    const duplicate = result.find(
      (other) =>
        intersectionRatio(region.box, other.box) > 0.75 &&
        intersectionRatio(other.box, region.box) > 0.75,
    )
    if (duplicate) {
      if (region.hasInk === true) duplicate.hasInk = true
      continue
    }
    result.push({ ...region })
  }
  return result
}

interface PreparedDocument {
  doc: PDFDocumentProxy
  meta: { name: string; path: string }
  drafts: PageDraft[]
  ocrPlan: OcrRegionPlan[][]
}

export interface ExtractedPair {
  a: DocumentData
  b: DocumentData
  checkboxReviews: ReadonlyMap<string, CheckboxReview>
}

async function prepareDocument(
  bytes: Uint8Array,
  meta: { name: string; path: string },
  onProgress: (progress: ExtractProgress) => void,
  shouldStop?: () => boolean,
): Promise<PreparedDocument> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false })
  let doc: PDFDocumentProxy
  try {
    doc = await loadingTask.promise
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined)
    throw error
  }
  const drafts: PageDraft[] = []
  try {
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      throwIfStopped(shouldStop)
      onProgress({ phase: 'read', done: pageNo, total: doc.numPages, label: `读取 ${meta.name} 第 ${pageNo} 页` })
      const page = await doc.getPage(pageNo)
      const viewport = page.getViewport({ scale: 1 })
      const width = viewport.width
      const height = viewport.height
      const draft = await extractPageGeometry(page, pageNo, width, height)
      const textContent = await page.getTextContent({ disableNormalization: true })
      textContent.items.forEach((item, index) => {
        if (!('str' in item)) return
        const text = item.str
        if (!text.trim()) return
        const x0 = item.transform[4]
        const baseline = item.transform[5]
        const h = item.height
        const y1 = height - baseline
        const y0 = y1 - h
        draft.runs.push({
          id: `p${pageNo}-t${index}`,
          text,
          box: normalizeBox(x0, y0, x0 + item.width, y1),
          source: 'text',
          score: 1,
        })
      })
      const annotations = await page.getAnnotations()
      draft.highlights = annotations
        .filter((ann) => ann.subtype === 'Highlight')
        .map((ann) => {
          const [x1, y1, x2, y2] = ann.rect
          return normalizeBox(x1, height - y2, x2, height - y1)
        })
        .filter((box) => boxArea(box) > 1)
      drafts.push(draft)
      page.cleanup()
    }
    throwIfStopped(shouldStop)

    const ocrPlan = drafts.map((draft) => {
      const checkboxBoxes = draft.checkboxCandidates.map((item) => item.box)
      const regions = dedupeOcrRegions(
        draft.imageRegions
          .filter((image) => {
            const box = image.box
            const bw = box.x1 - box.x0
            const bh = box.y1 - box.y0
            if (bw < 16 && bh < 16) return false
            if (bw * bh < 90) return false
            if (image.hasInk === false) return false
            return !checkboxBoxes.some((cb) => intersectionRatio(box, cb) > 0.6 || centerInside(cb, box))
          })
          .map((image) => ({ box: image.box, hasInk: image.hasInk })),
      )
      const pageArea = Math.max(1, draft.width * draft.height)
      const imageCoverage = draft.imageRegions.reduce((sum, image) => sum + boxArea(image.box), 0) / pageArea
      const textLength = draft.runs.reduce((sum, run) => sum + Array.from(run.text).length, 0)
      const scannedPage = imageCoverage >= 0.72 && textLength < 40
      const fallback = regions.length === 0 && (draft.runs.length === 0 || scannedPage)
      return fallback
        ? [{ box: { x0: 8, y0: 8, x1: draft.width - 8, y1: draft.height - 8 } }]
        : regions
    })
    return { doc, meta, drafts, ocrPlan }
  } catch (error) {
    await doc.destroy().catch(() => undefined)
    throw error
  }
}

async function extractPreparedDocument(
  { doc, meta, drafts, ocrPlan }: PreparedDocument,
  sharedPages: ReadonlySet<number>,
  onProgress: (progress: ExtractProgress) => void,
  shouldStop?: () => boolean,
): Promise<DocumentData> {
  const checkboxesByPage: CheckboxModel[][] = []
  let activeCanvas: HTMLCanvasElement | null = null
  const totalOcrRegions = ocrPlan.reduce((sum, regions, index) =>
    sum + regions.length + (sharedPages.has(drafts[index].page) ? 1 : 0), 0)
  try {

    if (totalOcrRegions > 0) {
      try {
        await prepareOcr()
      } catch (error) {
        if (isAbortError(error) || shouldStop?.()) throw new DOMException('已取消比对', 'AbortError')
        throw new Error('OCR 服务启动失败，请重试')
      }
      throwIfStopped(shouldStop)
      onProgress({ phase: 'ocr', done: 0, total: totalOcrRegions, label: `识别 ${meta.name} 图片文字` })
    }

    let doneOcr = 0
    for (let index = 0; index < drafts.length; index++) {
      throwIfStopped(shouldStop)
      const draft = drafts[index]
      const page = await doc.getPage(draft.page)
      const needsCanvas = ocrPlan[index].length > 0 || draft.checkboxCandidates.length > 0
      let canvas: HTMLCanvasElement | null = null
      if (needsCanvas) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          throwIfStopped(shouldStop)
          canvas = activeCanvas = await renderPageCanvas(page, OCR_SCALE)
          throwIfStopped(shouldStop)
          if (!detectRenderIssue(canvas, draft, ocrPlan[index])) break
          canvas.width = 0
          canvas.height = 0
          canvas = null
          if (attempt === 1) throw new Error('页面图片渲染异常，请重试')
        }
      }
      throwIfStopped(shouldStop)

      const checkboxModels: CheckboxModel[] = []
      if (canvas) {
        draft.checkboxCandidates.forEach((candidate, cbIndex) => {
          const ratio = darknessRatio(canvas!, candidate.box, draft.width, draft.height)
          checkboxModels.push({
            id: `p${draft.page}-cb${cbIndex}`,
            box: candidate.box,
            checked: ratio > 0.03,
            source: candidate.source,
          })
        })
      }

      if (canvas) {
        const pageCanvas = canvas
        const regions = ocrPlan[index]
        let knownBoxes: Box[] | undefined
        let cursor = 0
        let ocrFailed = false
        const processRegion = async (region: OcrRegionPlan, regionIndex: number) => {
          throwIfStopped(shouldStop)
          const ink = regionInkRatio(pageCanvas, region.box, draft.width, draft.height)
          if (region.hasInk === true && ink <= 0.002) {
            throw new Error('页面图片渲染异常，请重试')
          }
          if (ink > 0.002) {
            let lines: OcrLine[] | null = null
            let lastFailure: unknown
            for (let attempt = 0; attempt < 2 && !lines; attempt += 1) {
              throwIfStopped(shouldStop)
              const crop = cropRegion(pageCanvas, region.box, draft.width, draft.height, 4)
              if (!crop) break
              cleanCropBorders(crop.data)
              // One recognized line is not enough to skip a crop containing other ink.
              if (knownBoxes && !hasUncoveredInk(crop.data, crop.region, knownBoxes)) break
              const scaleX = crop.data.width / (crop.region.x1 - crop.region.x0)
              const scaleY = crop.data.height / (crop.region.y1 - crop.region.y0)
              try {
                const result = await recognizeImage(crop.data.data, crop.data.width, crop.data.height)
                lines = result.map((line) => ({
                  ...line,
                  box: normalizeBox(
                    crop.region.x0 + line.box.x0 / scaleX,
                    crop.region.y0 + line.box.y0 / scaleY,
                    crop.region.x0 + line.box.x1 / scaleX,
                    crop.region.y0 + line.box.y1 / scaleY,
                  ),
                }))
              } catch (error) {
                if (isAbortError(error) || shouldStop?.()) throw new DOMException('已取消比对', 'AbortError')
                lastFailure = error
              }
            }
            if (!lines && lastFailure !== undefined) {
              ocrFailed = true
              throw new Error(`OCR 识别失败（第 ${draft.page} 页），请重试`)
            }
            if (lines) {
              for (const line of lines) {
                const text = line.text.trim()
                if (!text || line.score < 0.25) continue
                if (overlapsAny(line.box, draft.runs.map((run) => run.box), 0.3)) continue
                const duplicate = draft.runs.some(
                  (run) => run.source === 'ocr' && run.text === text && intersectionRatio(line.box, run.box) > 0.35,
                )
                if (duplicate) continue
                draft.runs.push({
                  id: `p${draft.page}-o${draft.runs.length}`,
                  text,
                  box: line.box,
                  source: 'ocr',
                  score: line.score,
                  group: `p${draft.page}-r${regionIndex}`,
                })
              }
            }
          }
          throwIfStopped(shouldStop)
          doneOcr += 1
          onProgress({
            phase: 'ocr',
            done: doneOcr,
            total: Math.max(totalOcrRegions, 1),
            label: `识别 ${meta.name} 第 ${draft.page} 页图片文字`,
          })
        }
        if (sharedPages.has(draft.page)) {
          const runCount = draft.runs.length
          const before = doneOcr
          try {
            await processRegion({ box: { x0: 0, y0: 0, x1: draft.width, y1: draft.height } }, -1)
          } catch (error) {
            if (isAbortError(error) || shouldStop?.()) throw error
          }
          if (draft.runs.length > runCount) knownBoxes = draft.runs.map(run => run.box)
          // With no usable shared text, keep the original block recognition path unchanged.
          doneOcr = before + 1
          ocrFailed = false
        }
        const settled = await Promise.allSettled(
          Array.from({ length: Math.min(OCR_CONCURRENCY, Math.max(1, regions.length)) }, async () => {
            while (cursor < regions.length) {
              if (ocrFailed) return
              throwIfStopped(shouldStop)
              const regionIndex = cursor
              const region = regions[cursor]
              cursor += 1
              try {
                await processRegion(region, regionIndex)
              } catch (error) {
                ocrFailed = true
                throw error
              }
            }
          }),
        )
        const failure = settled.find(item => item.status === 'rejected')
        if (failure) throw failure.reason
      }
      draft.runs.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
      checkboxesByPage[index] = checkboxModels
      page.cleanup()
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
        activeCanvas = null
      }
    }

    const pages: PageData[] = drafts.map((draft, index) => ({
      page: draft.page,
      width: draft.width,
      height: draft.height,
      runs: draft.runs,
      checkboxes: checkboxesByPage[index] ?? [],
      highlights: draft.highlights,
      hLines: draft.hLines,
    }))
    return { name: meta.name, path: meta.path, pages }
  } finally {
    if (activeCanvas) activeCanvas.width = activeCanvas.height = 0
  }
}

function projectBox(box: Box, from: PageSize, to: PageSize): Box {
  const x = to.width / from.width
  const y = to.height / from.height
  return { x0: box.x0 * x, x1: box.x1 * x, y0: box.y0 * y, y1: box.y1 * y }
}

type PageSize = { width: number; height: number }

function readCheckboxPatch(canvas: HTMLCanvasElement, page: PageSize, box: Box, width: number, height: number): CheckboxPatch | undefined {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return
  const sx = canvas.width / page.width
  const sy = canvas.height / page.height
  const nativePadX = Math.max(1, Math.round(CHECKBOX_PAD * sx / CHECKBOX_REVIEW_SCALE))
  const nativePadY = Math.max(1, Math.round(CHECKBOX_PAD * sy / CHECKBOX_REVIEW_SCALE))
  const x = Math.round(box.x0 * sx) - nativePadX
  const y = Math.round(box.y0 * sy) - nativePadY
  const w = Math.round(box.x1 * sx) - Math.round(box.x0 * sx) + 2 * nativePadX
  const h = Math.round(box.y1 * sy) - Math.round(box.y0 * sy) + 2 * nativePadY
  if (x < 0 || y < 0 || w < 4 || h < 4 || x + w > canvas.width || y + h > canvas.height) return
  const rgba = context.getImageData(x, y, w, h).data
  const gray = new Uint8Array(width * height)
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const i = (Math.floor(row * h / height) * w + Math.floor(col * w / width)) * 4
    gray[row * width + col] = Math.floor((rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3)
  }
  return { gray, width, height }
}

async function reviewCheckboxes(
  left: PDFDocumentProxy, right: PDFDocumentProxy, a: DocumentData, b: DocumentData,
  report: (p: ExtractProgress) => void, shouldStop?: () => boolean,
): Promise<ReadonlyMap<string, CheckboxReview>> {
  const reviews = new Map<string, CheckboxReview>()
  if (!a.pages.some(p => p.checkboxes.length) && !b.pages.some(p => p.checkboxes.length)) return reviews
  const result = compareDocuments(a, b)
  const byPage = new Map<number, Array<{ id: string; side: 'A' | 'B'; box: Box; checked: boolean }>>()
  for (const diff of result.diffs) {
    const source = singleSidedCheckbox(diff)
    if (!source) continue
    const page = byPage.get(diff.page) ?? []
    // Bound optional verification of noisy shapes; unexamined entries are still reported for review.
    if (page.length < 40) page.push({ id: diff.id, ...source })
    byPage.set(diff.page, page)
  }

  let done = 0
  for (const [page, targets] of byPage) {
    throwIfStopped(shouldStop)
    const pageA = result.pageNumbersA[page - 1]
    const pageB = result.pageNumbersB[page - 1]
    const sizeA = result.pageSizesA[page - 1]
    const sizeB = result.pageSizesB[page - 1]
    report({ phase: 'compare', label: `复查第 ${page} 页勾选框`, done: ++done, total: byPage.size })
    if (!pageA || !pageB || !similarPageSize(sizeA, sizeB)) continue
    const readSide = async (doc: PDFDocumentProxy, number: number, side: 'A' | 'B', size: PageSize) => {
      throwIfStopped(shouldStop)
      const sourcePage = await doc.getPage(number)
      let canvas: HTMLCanvasElement | undefined
      try {
        canvas = await renderPageCanvas(sourcePage, CHECKBOX_REVIEW_SCALE)
        return targets.map(target => {
          const from = target.side === 'A' ? sizeA : sizeB
          const box = target.side === side ? target.box : projectBox(target.box, from, size)
          const width = Math.round((target.box.x1 - target.box.x0) * CHECKBOX_REVIEW_SCALE) + 2 * CHECKBOX_PAD
          const height = Math.round((target.box.y1 - target.box.y0) * CHECKBOX_REVIEW_SCALE) + 2 * CHECKBOX_PAD
          return readCheckboxPatch(canvas!, size, box, width, height)
        })
      } finally {
        sourcePage.cleanup()
        if (canvas) canvas.width = canvas.height = 0
      }
    }
    try {
      const patchesA = await readSide(left, pageA, 'A', sizeA)
      const patchesB = await readSide(right, pageB, 'B', sizeB)
      targets.forEach((target, i) => {
        const isA = target.side === 'A'
        const source = isA ? patchesA[i] : patchesB[i]
        const other = isA ? patchesB[i] : patchesA[i]
        if (!source || !other) return
        const verified = compareCheckboxPatches(source, other, target.checked)
        if (!verified) return
        if (verified.kind === 'same') {
          reviews.set(target.id, verified)
          return
        }
        const from = isA ? sizeA : sizeB
        const to = isA ? sizeB : sizeA
        const box = projectBox(target.box, from, to)
        const dx = verified.dx / CHECKBOX_REVIEW_SCALE * to.width / from.width
        const dy = verified.dy / CHECKBOX_REVIEW_SCALE * to.height / from.height
        reviews.set(target.id, {
          kind: 'state', checked: verified.checked,
          box: { x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy },
        })
      })
    } catch (error) {
      if (isAbortError(error) || shouldStop?.()) throw error
      // Optional re-check could not render: keep the candidates marked for manual review.
    }
  }
  return reviews
}

export async function extractDocumentPair(
  a: { bytes: Uint8Array; name: string; path: string },
  b: { bytes: Uint8Array; name: string; path: string },
  serial: boolean,
  onProgress: (side: 'A' | 'B', progress: ExtractProgress) => void,
  shouldStop?: () => boolean,
): Promise<ExtractedPair> {
  const reportA = (p: ExtractProgress) => onProgress('A', p)
  const reportB = (p: ExtractProgress) => onProgress('B', p)
  let left: PreparedDocument | undefined
  let right: PreparedDocument | undefined
  try {
    left = await prepareDocument(a.bytes, a, reportA, shouldStop)
    right = await prepareDocument(b.bytes, b, reportB, shouldStop)
    const layout = (item: PreparedDocument) => item.drafts.map((draft, i) => ({ ...draft, regionCount: item.ocrPlan[i].length }))
    const pages = sharedOcrPages(layout(left), layout(right))
    let docA: DocumentData
    let docB: DocumentData
    if (serial) {
      docA = await extractPreparedDocument(left, pages, reportA, shouldStop)
      docB = await extractPreparedDocument(right, pages, reportB, shouldStop)
    } else {
      const [resultA, resultB] = await Promise.allSettled([
        extractPreparedDocument(left, pages, reportA, shouldStop),
        extractPreparedDocument(right, pages, reportB, shouldStop),
      ])
      if (resultA.status === 'rejected') throw resultA.reason
      if (resultB.status === 'rejected') throw resultB.reason
      docA = resultA.value
      docB = resultB.value
    }
    throwIfStopped(shouldStop)
    const checkboxReviews = await reviewCheckboxes(left.doc, right.doc, docA, docB, reportA, shouldStop)
    throwIfStopped(shouldStop)
    return { a: docA, b: docB, checkboxReviews }
  } finally {
    await Promise.allSettled([left?.doc.destroy(), right?.doc.destroy()])
  }
}
