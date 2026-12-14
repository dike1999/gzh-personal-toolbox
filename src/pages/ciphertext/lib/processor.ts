import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFPageProxy } from 'pdfjs-dist'
import type {
  CiphertextAssemblePage,
  CiphertextPageResult,
} from '../../../shared/types'
import { recognizeImage } from './ocr'
import type { Box, OcrLine } from './ocr'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const STANDARD_KEYWORDS = ['标准要求', '技术要求']
const RESULT_KEYWORDS = ['检验结果', '检测结果', '实测结果', '试验结果', '结果']
const HOMEPAGE_KEYWORDS = [
  '报告编号',
  '样品名称',
  '委托方',
  '检验类别',
  '签发日期',
  '检验结论',
  '批准',
  '审核',
  '电话',
  '传真',
  '地址',
  '邮政编码',
]
const BODY_KEYWORDS = ['标准要求', '检验结果', '检验项目', '单项标准要求', '技术要求', '备注']
const TEXT_DPI = 120
const OCR_DPI = 200
const OUTPUT_DPI = 300

export interface CiphertextOptions {
  standardColumn: boolean
  resultNumbers: boolean
  ocr: boolean
}

export interface ProcessResult {
  pages: CiphertextPageResult[]
  updates: CiphertextAssemblePage[]
}

interface TextBox extends Box {
  text: string
}

function cleanText(text: string): string {
  return (text ?? '').normalize('NFKC').replace(/[\s\u3000]+/g, '')
}

function containsNumber(text: string): boolean {
  return /[0-9０-９]/.test(text)
}

function isHomepage(text: string): boolean {
  const value = cleanText(text)
  if (!value) return false
  if (value.includes('检验报告首页')) return true
  const homepageHits = HOMEPAGE_KEYWORDS.filter((keyword) => value.includes(keyword)).length
  const bodyHits = BODY_KEYWORDS.filter((keyword) => value.includes(keyword)).length
  if (bodyHits >= 2) return false
  if (homepageHits >= 4 && bodyHits <= 1) return true
  return value.includes('检验结论') && homepageHits >= 2
}

function findHeader(lines: TextBox[], keywords: string[]): TextBox | null {
  for (const keyword of keywords) {
    const matched = lines.find((line) => cleanText(line.text).includes(keyword))
    if (matched) return matched
  }
  return null
}

async function renderPage(page: PDFPageProxy, dpi: number): Promise<HTMLCanvasElement> {
  const scale = dpi / 72
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法创建页面画布')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: context, viewport }).promise
  return canvas
}

function textLinesFromPdf(
  page: PDFPageProxy,
  items: Array<{ str: string; transform: number[]; width: number; height: number }>,
): TextBox[] {
  const viewport = page.getViewport({ scale: 1 })
  const boxes: TextBox[] = []
  for (const item of items) {
    if (!item.str.trim()) continue
    const x = item.transform[4]
    const baseline = item.transform[5]
    const y = viewport.height - baseline - item.height
    boxes.push({
      text: item.str,
      x0: x,
      y0: y,
      x1: x + item.width,
      y1: y + item.height,
    })
  }
  boxes.sort((a, b) => (Math.abs(a.y0 - b.y0) > 2 ? a.y0 - b.y0 : a.x0 - b.x0))
  const lines: TextBox[] = []
  for (const box of boxes) {
    const line = lines[lines.length - 1]
    const gap = Math.max(8, box.y1 - box.y0)
    if (line && Math.abs(line.y0 - box.y0) <= 3 && box.x0 - line.x1 <= gap) {
      line.text += box.text
      line.x0 = Math.min(line.x0, box.x0)
      line.x1 = Math.max(line.x1, box.x1)
      line.y0 = Math.min(line.y0, box.y0)
      line.y1 = Math.max(line.y1, box.y1)
    } else {
      lines.push({ ...box })
    }
  }
  return lines
}

function displayWidth(text: string): number {
  return Array.from(text).reduce((total, char) => total + (char.codePointAt(0)! > 127 ? 2 : 1), 0)
}

function ocrLinesToTextBoxes(
  lines: OcrLine[],
  scale: number,
  verticalLines: number[],
): TextBox[] {
  const boxes: TextBox[] = []
  for (const line of lines) {
    const segments = line.text.split(/\s+/).filter(Boolean)
    if (segments.length <= 1) {
      boxes.push({
        text: line.text,
        x0: line.box.x0 / scale,
        y0: line.box.y0 / scale,
        x1: line.box.x1 / scale,
        y1: line.box.y1 / scale,
      })
      continue
    }
    const widths = segments.map((segment) => displayWidth(segment) + 1)
    const totalWidth = widths.reduce((sum, value) => sum + value, 0)
    const lineWidth = (line.box.x1 - line.box.x0) / scale
    const start = line.box.x0 / scale
    const end = line.box.x1 / scale
    const boundaries: number[] = [start]
    let cursor = start
    segments.forEach((_segment, index) => {
      const width = (widths[index] / totalWidth) * lineWidth
      cursor += width
      boundaries.push(cursor)
    })
    for (let index = 1; index < boundaries.length - 1; index += 1) {
      const nearest = verticalLines.reduce(
        (best, value) =>
          Math.abs(value - boundaries[index]) < Math.abs(best - boundaries[index])
            ? value
            : best,
        verticalLines[0] ?? boundaries[index],
      )
      if (Math.abs(nearest - boundaries[index]) <= 45) boundaries[index] = nearest
    }
    boundaries[boundaries.length - 1] = end
    segments.forEach((segment, index) => {
      const x0 = boundaries[index]
      const x1 = boundaries[index + 1]
      boxes.push({
        text: segment,
        x0,
        y0: line.box.y0 / scale,
        x1,
        y1: line.box.y1 / scale,
      })
    })
  }
  return boxes
}

function cluster(values: number[], gap: number): number[] {
  if (!values.length) return []
  const sorted = [...values].sort((a, b) => a - b)
  const groups: number[][] = [[sorted[0]]]
  for (const value of sorted.slice(1)) {
    const group = groups[groups.length - 1]
    if (value - group[group.length - 1] <= gap) group.push(value)
    else groups.push([value])
  }
  return groups.map((group) => group.reduce((sum, item) => sum + item, 0) / group.length)
}

async function detectVerticalLines(
  page: PDFPageProxy,
  top: number,
): Promise<number[]> {
  const scale = TEXT_DPI / 72
  const canvas = await renderPage(page, TEXT_DPI)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return []
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  const startY = Math.max(0, Math.floor(top * scale) - 10)
  const endY = Math.min(height, Math.floor(height - 12 * scale))
  const counts = new Array(width).fill(0)
  for (let x = 0; x < width; x += 1) {
    let count = 0
    for (let y = startY; y < endY; y += 2) {
      const offset = (y * width + x) * 4
      if (data[offset] < 200 && data[offset + 1] < 200 && data[offset + 2] < 200) count += 1
    }
    counts[x] = count
  }
  const maxCount = Math.max(...counts)
  const threshold = Math.max(20, maxCount * 0.55)
  const candidates: number[] = []
  for (let x = 0; x < width; x += 1) {
    if (maxCount > 20 && counts[x] >= threshold) candidates.push(x)
  }
  return cluster(candidates, Math.max(2, 2 * scale)).map((x) => x / scale)
}

async function detectTableBottom(
  page: PDFPageProxy,
  left: number,
  right: number,
  headerBottom: number,
  fallbackBottom: number,
): Promise<number> {
  const scale = TEXT_DPI / 72
  const viewport = page.getViewport({ scale: 1 })
  const canvas = await renderPage(page, TEXT_DPI)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return viewport.height - 24
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  const startX = Math.max(0, Math.floor(left * scale))
  const endX = Math.min(width, Math.floor(right * scale))
  const startY = Math.max(0, Math.floor(headerBottom * scale))
  const required = (endX - startX) * 0.6
  let bottom = fallbackBottom * scale
  for (let y = startY; y < height - 8 * scale; y += 1) {
    let count = 0
    for (let x = startX; x < endX; x += 2) {
      const offset = (y * width + x) * 4
      if (data[offset] < 200 && data[offset + 1] < 200 && data[offset + 2] < 200) count += 2
    }
    if (count >= required) bottom = y
  }
  return Math.min(bottom / scale, viewport.height - 12)
}

function columnBounds(
  header: TextBox,
  lines: number[],
  fallback: { left: number; right: number },
): Box | null {
  const leftCandidates = lines.filter((x) => x <= header.x0 + 1)
  const rightCandidates = lines.filter((x) => x >= header.x1 - 1)
  const left = leftCandidates.length ? Math.max(...leftCandidates) : fallback.left
  const right = rightCandidates.length ? Math.min(...rightCandidates) : fallback.right
  return right > left
    ? { x0: left, x1: right, y0: header.y0, y1: header.y1 }
    : null
}

function collectResultBoxes(lines: TextBox[], column: Box, headerBottom: number): Box[] {
  return lines
    .filter((line) => {
      const center = (line.x0 + line.x1) / 2
      return (
        center > column.x0 &&
        center < column.x1 &&
        line.y0 > headerBottom &&
        containsNumber(line.text)
      )
    })
    .map((line) => ({
      x0: line.x0,
      y0: line.y0,
      x1: line.x1,
      y1: line.y1,
    }))
}

async function maskedPage(
  page: PDFPageProxy,
  boxes: Box[],
): Promise<CiphertextAssemblePage> {
  const scale = OUTPUT_DPI / 72
  const canvas = await renderPage(page, OUTPUT_DPI)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建输出画布')
  context.fillStyle = '#ffffff'
  for (const box of boxes) {
    context.fillRect(
      Math.floor(box.x0 * scale) - 1,
      Math.floor(box.y0 * scale) - 1,
      Math.ceil((box.x1 - box.x0) * scale) + 2,
      Math.ceil((box.y1 - box.y0) * scale) + 2,
    )
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('页面导出失败'))),
      'image/jpeg',
      0.92,
    )
  })
  const jpeg = new Uint8Array(await blob.arrayBuffer())
  const viewport = page.getViewport({ scale: 1 })
  return {
    index: page.pageNumber - 1,
    jpeg,
    width: viewport.width,
    height: viewport.height,
  }
}

function emptyResult(page: number, note: string): CiphertextPageResult {
  return {
    page,
    kind: 'skipped',
    homepage: false,
    standardColumn: false,
    resultNumbers: 0,
    modified: false,
    note,
  }
}

type TextItem = { str: string; transform: number[]; width: number; height: number }

async function processPage(
  page: PDFPageProxy,
  options: CiphertextOptions,
): Promise<{ result: CiphertextPageResult; update?: CiphertextAssemblePage }> {
  const content = await page.getTextContent()
  const items = content.items.filter((item) => 'str' in item) as TextItem[]
  const fullText = items.map((item) => item.str).join('')
  const isScanned = cleanText(fullText).length < 20
  let textLines = textLinesFromPdf(page, items)
  let pageText = fullText
  let scannedVerticalLines: number[] = []

  if (isScanned) {
    if (!options.ocr) {
      return { result: emptyResult(page.pageNumber, '扫描页：未启用 OCR，保留原页') }
    }
    try {
      const canvas = await renderPage(page, OCR_DPI)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('无法读取扫描页图像')
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const scale = OCR_DPI / 72
      const lines = await recognizeImage(image.data, image.width, image.height)
      scannedVerticalLines = await detectVerticalLines(page, 0)
      textLines = ocrLinesToTextBoxes(lines, scale, scannedVerticalLines)
      pageText = lines.map((line) => line.text).join('')
    } catch (error) {
      return {
        result: emptyResult(
          page.pageNumber,
          `扫描页 OCR 失败：${(error as Error).message}`,
        ),
      }
    }
  }

  if (isHomepage(pageText)) {
    return {
      result: {
        ...emptyResult(page.pageNumber, '识别为检验报告首页，保留原页'),
        homepage: true,
      },
    }
  }

  const standardHeader = findHeader(textLines, STANDARD_KEYWORDS)
  if (!standardHeader) {
    return { result: emptyResult(page.pageNumber, '未找到标准要求/技术要求表头') }
  }
  const resultHeader = findHeader(textLines, RESULT_KEYWORDS)
  const pageWidth = page.getViewport({ scale: 1 }).width

  const verticalLines = isScanned
    ? scannedVerticalLines
    : await detectVerticalLines(page, standardHeader.y0)
  const standardColumn = columnBounds(standardHeader, verticalLines, {
    left: standardHeader.x0 - 8,
    right: resultHeader ? resultHeader.x0 - 2 : standardHeader.x1 + 20,
  })
  if (!standardColumn) {
    return { result: emptyResult(page.pageNumber, '未识别到标准要求列边界') }
  }

  const tableBottom = await detectTableBottom(
    page,
    standardColumn.x0,
    standardColumn.x1,
    standardHeader.y1,
    Math.max(
      standardHeader.y1 + 6,
      ...textLines
        .filter((line) => {
          const center = (line.x0 + line.x1) / 2
          return center > standardColumn.x0 && center < standardColumn.x1
        })
        .map((line) => line.y1 + 6),
    ),
  )
  const boxes: Box[] = []
  if (options.standardColumn) {
    boxes.push({
      x0: standardColumn.x0 + 1,
      y0: standardHeader.y1 + 2,
      x1: standardColumn.x1 - 1,
      y1: tableBottom - 1,
    })
  }

  let resultNumbers = 0
  if (options.resultNumbers) {
    if (resultHeader) {
      const resultColumn = columnBounds(resultHeader, verticalLines, {
        left: resultHeader.x0 - 8,
        right: pageWidth - 20,
      })
      if (resultColumn) {
        const resultBoxes = collectResultBoxes(textLines, resultColumn, resultHeader.y1)
        boxes.push(...resultBoxes)
        resultNumbers = resultBoxes.length
      }
    }
  }

  if (!boxes.length) {
    return {
      result: {
        page: page.pageNumber,
        kind: isScanned ? 'scanned' : 'text',
        homepage: false,
        standardColumn: Boolean(options.standardColumn),
        resultNumbers,
        modified: false,
        note: '未生成遮盖区域',
      },
    }
  }

  const update = await maskedPage(page, boxes)
  return {
    result: {
      page: page.pageNumber,
      kind: isScanned ? 'scanned' : 'text',
      homepage: false,
      standardColumn: Boolean(options.standardColumn),
      resultNumbers,
      modified: true,
      note: isScanned ? '扫描页已 OCR 遮盖' : '文字页已遮盖',
    },
    update,
  }
}

export async function processPdf(
  data: Uint8Array,
  options: CiphertextOptions,
  onProgress?: (page: number, total: number) => void,
): Promise<ProcessResult> {
  const document = await pdfjsLib.getDocument({ data }).promise
  const pages: CiphertextPageResult[] = []
  const updates: CiphertextAssemblePage[] = []
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    onProgress?.(pageNumber, document.numPages)
    const page = await document.getPage(pageNumber)
    const processed = await processPage(page, options)
    pages.push(processed.result)
    if (processed.update) updates.push(processed.update)
  }
  await document.destroy()
  return { pages, updates }
}
