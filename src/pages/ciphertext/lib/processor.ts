import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFPageProxy, PDFDocumentProxy } from 'pdfjs-dist'
import type {
  CiphertextAssemblePage,
  CiphertextPageResult,
} from '../../../shared/types'
import { recognizeImage } from '../../../lib/ocr'
import { checkCancelled, processPages, resolveWindow } from './batch'
import type { Box, OcrLine } from '../../../lib/ocr'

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
const TEXT_DPI = 100
const OCR_DPI = 140
const OUTPUT_DPI = 300

export interface CiphertextOptions {
  standardColumn: boolean
  resultNumbers: boolean
  ocr: boolean
  ratio: number
  pageRange?: { start: number; end: number }
  keepPages?: number[]
  skipPages?: number[]
  forceStandardPages?: number[]
  standardTemplate?: { x0: number; x1: number }
  rangeOverrides?: Record<number, { x0: number; x1: number }>
  rectOverrides?: Record<number, Box[]>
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

function isGarbledText(text: string): boolean {
  const clean = cleanText(text)
  if (clean.length < 20) return false
  const valid = clean.match(/[\u4e00-\u9fffA-Za-z0-9，。、；：（）()《》\-—…%.:/±~]/g)
  return (valid?.length ?? 0) / clean.length < 0.5
}

function findHeader(lines: TextBox[], keywords: string[]): TextBox | null {
  for (const keyword of keywords) {
    const matched = lines.find((line) => cleanText(line.text).includes(keyword))
    if (!matched) continue
    const text = cleanText(matched.text)
    const index = text.indexOf(keyword)
    const total = displayWidth(text)
    const before = displayWidth(text.slice(0, index))
    const keywordWidth = displayWidth(keyword)
    const lineWidth = matched.x1 - matched.x0
    if (total <= 0) return matched
    return {
      text: keyword,
      x0: matched.x0 + (before / total) * lineWidth,
      x1: matched.x0 + ((before + keywordWidth) / total) * lineWidth,
      y0: matched.y0,
      y1: matched.y1,
    }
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

async function redSealRatio(page: PDFPageProxy): Promise<number> {
  const canvas = await renderPage(page, 64)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return 0
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = canvas.height = 0
  let red = 0
  let total = 0
  for (let index = 0; index < data.length; index += 16) {
    const r = data[index]
    const g = data[index + 1]
    const b = data[index + 2]
    total += 1
    if (r > 150 && r > g * 1.5 && r > b * 1.5) red += 1
  }
  return total ? red / total : 0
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
  canvas.width = canvas.height = 0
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
  canvas.width = canvas.height = 0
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
  const center = (header.x0 + header.x1) / 2
  const headerWidth = header.x1 - header.x0
  const sorted = [...lines].sort((a, b) => a - b)
  let best: { left: number; right: number; distance: number } | null = null
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const left = sorted[index]
    const right = sorted[index + 1]
    if (right - left < headerWidth) continue
    const distance = Math.abs((left + right) / 2 - center)
    if (!best || distance < best.distance) best = { left, right, distance }
  }
  const left = best?.left ?? fallback.left
  const right = best?.right ?? fallback.right
  return right > left
    ? { x0: left, x1: right, y0: header.y0, y1: header.y1 }
    : null
}

function collectResultBoxes(lines: TextBox[], column: Box, headerBottom: number): Box[] {
  const plainResult = /^(符合|符合要求|符合规定|合格|\/|—|-)$/
  return lines
    .filter(
      (line) =>
        line.y0 > headerBottom &&
        line.x1 > column.x0 &&
        line.x0 < column.x1 &&
        !plainResult.test(cleanText(line.text)),
    )
    .map((line) => ({
      x0: Math.max(line.x0, column.x0),
      y0: line.y0,
      x1: Math.min(line.x1, column.x1),
      y1: line.y1,
    }))
}

function findDataRowBounds(lines: TextBox[]): { top: number; bottom: number } | null {
  const seqHeader = lines.find((line) => cleanText(line.text).includes('序号'))
  if (!seqHeader) return null
  const rows = lines.filter((line) => {
    const text = cleanText(line.text)
    return (
      /^\d+(\s|$)/.test(text) &&
      line.x0 >= seqHeader.x0 - 24 &&
      line.x0 <= seqHeader.x0 + 90
    )
  })
  if (!rows.length) return null
  return {
    top: Math.min(...rows.map((line) => line.y0)),
    bottom: Math.max(...rows.map((line) => line.y1)),
  }
}

async function maskedPage(
  page: PDFPageProxy,
  boxes: Box[],
  keepBoxes: Box[] = [],
): Promise<CiphertextAssemblePage> {
  const scale = OUTPUT_DPI / 72
  const source = await renderPage(page, OUTPUT_DPI)
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建输出画布')
  context.drawImage(source, 0, 0)
  context.fillStyle = '#ffffff'
  for (const box of boxes) {
    context.fillRect(
      Math.floor(box.x0 * scale) - 1,
      Math.floor(box.y0 * scale) - 1,
      Math.ceil((box.x1 - box.x0) * scale) + 2,
      Math.ceil((box.y1 - box.y0) * scale) + 2,
    )
  }
  for (const box of keepBoxes) {
    const x = Math.max(0, Math.floor(box.x0 * scale) - 2)
    const y = Math.max(0, Math.floor(box.y0 * scale) - 2)
    const width = Math.ceil((box.x1 - box.x0) * scale) + 4
    const height = Math.ceil((box.y1 - box.y0) * scale) + 4
    context.drawImage(source, x, y, width, height, x, y, width, height)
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

function isFrontMatter(text: string): boolean {
  const value = cleanText(text)
  if (!value) return true
  if (value.includes('检验报告首页') || value.includes('注意事项') || value.includes('目录')) {
    return true
  }
  const keywords = [
    '报告编号',
    '样品名称',
    '委托方',
    '检验类别',
    '签发日期',
    '检验结论',
    '批准',
    '审核',
    '邮政编码',
    '报告总结',
    '样品信息',
  ]
  const hits = keywords.filter((keyword) => value.includes(keyword)).length
  return hits >= 3
}

function isSamplePage(text: string): boolean {
  const value = cleanText(text)
  return [
    '样品图片',
    '样品照片',
    '附件照片',
    '样品像片',
    '照片附页',
    '检验报告照片',
    '照片和说明',
  ].some((keyword) =>
    value.includes(keyword),
  )
}

function isPreservedLine(line: TextBox): boolean {
  const value = cleanText(line.text)
  const headerKeywords = [
    '标准要求',
    '技术要求',
    '检验结果',
    '检测结果',
    '序号',
    '检验项目',
    '模式编号',
    '模式名称',
    '模式描述',
    '备注',
    '名称',
    '描述',
  ]
  const headerHits = headerKeywords.filter((keyword) => value.includes(keyword)).length
  return (
    /^(图|表)\s*\d+/.test(value) ||
    headerHits >= 2 ||
    (headerHits >= 1 && value.length <= 12) ||
    (/^\d+(\.\d+)*\s*/.test(value) && value.length <= 40)
  )
}

function ratioBoxes(
  page: PDFPageProxy,
  ratio: number,
  lines: TextBox[],
): { boxes: Box[]; keepBoxes: Box[] } {
  const viewport = page.getViewport({ scale: 1 })
  const bodyLines = lines.filter(
    (line) => line.y0 > viewport.height * 0.08 && line.y1 < viewport.height * 0.92,
  )
  const textLeft = bodyLines.length
    ? Math.min(...bodyLines.map((line) => line.x0))
    : viewport.width * 0.08
  const textRight = bodyLines.length
    ? Math.max(...bodyLines.map((line) => line.x1))
    : viewport.width * 0.92
  const textWidth = Math.max(40, textRight - textLeft)
  const bandWidth = textWidth * ratio
  const x0 = textLeft + (textWidth - bandWidth) / 2
  const top = bodyLines.length
    ? Math.max(viewport.height * 0.1, Math.min(...bodyLines.map((line) => line.y0)) - 4)
    : viewport.height * 0.12
  const bottom = bodyLines.length
    ? Math.min(viewport.height * 0.92, Math.max(...bodyLines.map((line) => line.y1)) + 4)
    : viewport.height * 0.88
  const keepBoxes = lines
    .filter(isPreservedLine)
    .map((line) => ({
      x0: line.x0 - 2,
      y0: line.y0 - 2,
      x1: line.x1 + 2,
      y1: line.y1 + 2,
    }))
    .filter((box) => box.x1 > x0 && box.x0 < x0 + bandWidth)
  return {
    boxes: [{ x0, y0: top, x1: x0 + bandWidth, y1: bottom }],
    keepBoxes,
  }
}

async function processPage(
  page: PDFPageProxy,
  options: CiphertextOptions,
  collectOnly = false,
): Promise<{
  result: CiphertextPageResult
  boxes: Box[]
  keepBoxes: Box[]
  update?: CiphertextAssemblePage
  mode?: 'column' | 'ratio'
}> {
  if (options.keepPages?.includes(page.pageNumber)) {
    return {
      result: emptyResult(page.pageNumber, '手动保留原页'),
      boxes: [],
      keepBoxes: [],
    }
  }
  if (options.skipPages?.includes(page.pageNumber)) {
    return {
      result: emptyResult(page.pageNumber, '本页不遮盖'),
      boxes: [],
      keepBoxes: [],
    }
  }
  if (options.rectOverrides && page.pageNumber in options.rectOverrides) {
    const rects = options.rectOverrides[page.pageNumber]
    if (!rects.length) {
      return {
        result: emptyResult(page.pageNumber, '手动取消本页遮盖'),
        boxes: [],
        keepBoxes: [],
      }
    }
    const update = collectOnly ? undefined : await maskedPage(page, rects)
    return {
      result: {
        page: page.pageNumber,
        kind: 'text',
        homepage: false,
        standardColumn: false,
        resultNumbers: 0,
        modified: true,
        note: '按手动矩形遮盖',
      },
      boxes: rects,
      keepBoxes: [],
      update,
      mode: 'ratio',
    }
  }
  const content = await page.getTextContent()
  const items = content.items.filter((item) => 'str' in item) as TextItem[]
  const fullText = items.map((item) => item.str).join('')
  const isScanned = cleanText(fullText).length < 20 || isGarbledText(fullText)
  let textLines = textLinesFromPdf(page, items)
  let pageText = fullText
  let scannedVerticalLines: number[] = []

  if (isScanned) {
    if (!options.ocr) {
      return {
        result: emptyResult(page.pageNumber, '扫描页：未启用 OCR，保留原页'),
        boxes: [],
        keepBoxes: [],
      }
    }
    try {
      const canvas = await renderPage(page, OCR_DPI)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('无法读取扫描页图像')
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const scale = OCR_DPI / 72
      canvas.width = canvas.height = 0
      const lines = await recognizeImage(image.data, image.width, image.height)
      scannedVerticalLines = await detectVerticalLines(page, 0)
      textLines = ocrLinesToTextBoxes(lines, scale, scannedVerticalLines)
      pageText = lines.map((line) => line.text).join('')
      if (!cleanText(pageText)) throw new Error('未识别到文字')
    } catch {
      if (!collectOnly) throw new Error(`第 ${page.pageNumber} 页 OCR 失败，已停止写出，请重试或手动遮盖`)
      return {
        result: emptyResult(
          page.pageNumber,
          'OCR 失败，请重试或手动遮盖',
        ),
        boxes: [],
        keepBoxes: [],
      }
    }
  }

  if (isHomepage(pageText)) {
    return {
      result: {
        ...emptyResult(page.pageNumber, '识别为检验报告首页，保留原页'),
        homepage: true,
      },
      boxes: [],
      keepBoxes: [],
    }
  }

  const standardHeader = findHeader(textLines, STANDARD_KEYWORDS)
  if (!standardHeader) {
    if (options.forceStandardPages?.includes(page.pageNumber)) {
      return {
        result: emptyResult(page.pageNumber, '按标准版处理但未找到表头，请用手动矩形模板'),
        boxes: [],
        keepBoxes: [],
      }
    }
    if (page.pageNumber <= 4 || isFrontMatter(pageText)) {
      return {
        result: emptyResult(page.pageNumber, '首页/目录页，保留原页'),
        boxes: [],
        keepBoxes: [],
      }
    }
    if (isSamplePage(pageText)) {
      return {
        result: emptyResult(page.pageNumber, '样品图片页，保留原页'),
        boxes: [],
        keepBoxes: [],
      }
    }
    const plan = ratioBoxes(page, options.ratio, textLines)
    if (!plan.boxes.length) {
      return {
        result: emptyResult(page.pageNumber, '未生成遮盖区域'),
        boxes: [],
        keepBoxes: [],
      }
    }
    const update = collectOnly
      ? undefined
      : await maskedPage(page, plan.boxes, plan.keepBoxes)
    return {
      result: {
        page: page.pageNumber,
        kind: isScanned ? 'scanned' : 'text',
        homepage: false,
        standardColumn: false,
        resultNumbers: 0,
        modified: true,
        note: `按 ${Math.round(options.ratio * 100)}% 比例遮盖`,
      },
      boxes: plan.boxes,
      keepBoxes: plan.keepBoxes,
      update,
      mode: 'ratio',
    }
  }
  const resultHeader = findHeader(textLines, RESULT_KEYWORDS)
  const pageWidth = page.getViewport({ scale: 1 }).width

  const verticalLines = isScanned
    ? scannedVerticalLines
    : await detectVerticalLines(page, standardHeader.y0)
  let standardColumn = columnBounds(standardHeader, verticalLines, {
    left: standardHeader.x0 - 8,
    right: resultHeader ? resultHeader.x0 - 2 : standardHeader.x1 + 20,
  })
  const headerWidth = Math.max(24, standardHeader.x1 - standardHeader.x0)
  if (standardColumn && standardColumn.x1 - standardColumn.x0 > headerWidth * 4) {
    standardColumn = {
      x0: standardHeader.x0 - 12,
      x1: resultHeader ? resultHeader.x0 - 8 : standardHeader.x1 + 24,
      y0: standardHeader.y0,
      y1: standardHeader.y1,
    }
  }
  if (standardColumn && options.standardTemplate) {
    standardColumn = {
      ...standardColumn,
      x0: options.standardTemplate.x0,
      x1: options.standardTemplate.x1,
    }
  }
  const overrideRange = options.rangeOverrides?.[page.pageNumber]
  if (standardColumn && overrideRange) {
    standardColumn = {
      ...standardColumn,
      x0: overrideRange.x0,
      x1: overrideRange.x1,
    }
  }
  if (!standardColumn) {
    return {
      result: emptyResult(page.pageNumber, '未识别到标准要求列边界'),
      boxes: [],
      keepBoxes: [],
    }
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
  const padding = Math.min(6, (standardColumn.x1 - standardColumn.x0) * 0.06)
  const dataRows = findDataRowBounds(textLines)
  const bodyTop = dataRows?.top ?? standardHeader.y1 + padding
  let bodyBottom = dataRows?.bottom ?? tableBottom - padding
  if (
    dataRows &&
    tableBottom > bodyBottom &&
    tableBottom - bodyBottom < 80
  ) {
    bodyBottom = tableBottom
  }
  const boxes: Box[] = []
  if (options.standardColumn) {
    boxes.push({
      x0: standardColumn.x0 + padding,
      y0: bodyTop,
      x1: standardColumn.x1 - padding,
      y1: bodyBottom,
    })
  }

  let resultNumbers = 0
  if (options.resultNumbers) {
    if (resultHeader) {
      let resultColumn = columnBounds(resultHeader, verticalLines, {
        left: resultHeader.x0 - 8,
        right: pageWidth - 20,
      })
      const resultHeaderWidth = resultHeader.x1 - resultHeader.x0
      if (
        resultColumn &&
        resultColumn.x1 - resultColumn.x0 > resultHeaderWidth * 4
      ) {
        resultColumn = {
          x0: resultHeader.x0 - 8,
          x1: pageWidth - 30,
          y0: resultHeader.y0,
          y1: resultHeader.y1,
        }
      }
      if (resultColumn) {
        if (isScanned) {
          const columnWidth = resultColumn.x1 - resultColumn.x0
          const sidePadding = columnWidth / 6
          boxes.push({
            x0: resultColumn.x0 + sidePadding,
            y0: bodyTop,
            x1: resultColumn.x1 - sidePadding,
            y1: bodyBottom,
          })
          resultNumbers = 1
        } else {
          const resultBoxes = collectResultBoxes(textLines, resultColumn, resultHeader.y1)
          boxes.push(...resultBoxes)
          resultNumbers = resultBoxes.length
        }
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
      boxes: [],
      keepBoxes: [],
    }
  }

  const update = collectOnly ? undefined : await maskedPage(page, boxes)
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
    boxes,
    keepBoxes: [],
    update,
    mode: 'column',
  }
}

async function pageWindow(
  pdf: PDFDocumentProxy,
  options: CiphertextOptions,
  shouldStop?: () => boolean,
) {
  let stampPage: number | null = null
  if (!options.pageRange?.start) {
    for (let number = 2; number <= Math.min(pdf.numPages, 8); number += 1) {
      checkCancelled(shouldStop)
      const page = await pdf.getPage(number)
      if ((await redSealRatio(page)) > 0.004) {
        stampPage = number
        break
      }
    }
  }
  const bounds = resolveWindow(pdf.numPages, stampPage, options.pageRange?.start, options.pageRange?.end)
  return { ...bounds, stampPage }
}

export async function processPdf(
  data: Uint8Array,
  options: CiphertextOptions,
  onProgress?: (page: number, total: number) => void,
  shouldStop?: () => boolean,
): Promise<ProcessResult> {
  checkCancelled(shouldStop)
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise
  try {
    const updates: CiphertextAssemblePage[] = []
    const { start, end } = await pageWindow(pdf, options, shouldStop)
    const pages = await processPages(pdf.numPages, async number => {
      onProgress?.(number, pdf.numPages)
      if (number < start || number > end) return emptyResult(number, '页码范围外，保留原页')
      const page = await pdf.getPage(number)
      const processed = await processPage(page, options)
      if (processed.update) updates.push(processed.update)
      page.cleanup()
      return processed.result
    }, shouldStop)
    return { pages, updates }
  } finally {
    await pdf.destroy()
  }
}

export async function previewPdf(
  data: Uint8Array,
  options: CiphertextOptions,
  maxPages = 4,
  shouldStop?: () => boolean,
  focusPage?: number,
): Promise<{
  previews: Array<{ page: number; dataUrl: string; width: number; height: number }>
  pages: CiphertextPageResult[]
  scanned: boolean
  plans: Array<{ page: number; boxes: Box[]; keepBoxes: Box[] }>
  stampPage: number | null
  totalPages: number
}> {
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise
  try {
    const previews: Array<{ page: number; dataUrl: string; width: number; height: number }> = []
    const pages: CiphertextPageResult[] = []
    const plans: Array<{ page: number; boxes: Box[]; keepBoxes: Box[] }> = []
    let anyScanned = false
    const { start, end, stampPage } = await pageWindow(pdf, options, shouldStop)
    // 查看单页不会改变实际处理范围。范围之外的预览必须明确标出保留原页。
    const first = focusPage ?? (start > end ? 1 : start)
    const last = focusPage ?? Math.min(pdf.numPages, Math.max(first, end), first + maxPages - 1)
    for (let pageNumber = first; pageNumber <= last; pageNumber += 1) {
      checkCancelled(shouldStop)
      const page = await pdf.getPage(pageNumber)
      const processed = pageNumber < start || pageNumber > end
        ? { result: emptyResult(pageNumber, '页码范围外，保留原页'), boxes: [], keepBoxes: [], mode: undefined }
        : await processPage(page, options, true)
      checkCancelled(shouldStop)
      const { boxes, keepBoxes } = processed
      if (processed.result.kind === 'scanned') anyScanned = true
      pages.push({ ...processed.result, standardColumn: processed.mode === 'column' })
      const scale = 1.2
      const base = await renderPage(page, scale * 72)
      const canvas = document.createElement('canvas')
      canvas.width = base.width
      canvas.height = base.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建预览画布')
      context.drawImage(base, 0, 0)
      context.fillStyle = 'rgba(79, 91, 213, 0.28)'
      context.strokeStyle = 'rgba(79, 91, 213, 0.9)'
      context.lineWidth = 1.5
      for (const box of boxes) {
        const x = box.x0 * scale
        const y = box.y0 * scale
        const width = (box.x1 - box.x0) * scale
        const height = (box.y1 - box.y0) * scale
        context.fillRect(x, y, width, height)
        context.strokeRect(x, y, width, height)
      }
      for (const box of keepBoxes) {
        const x = Math.max(0, box.x0 * scale - 2)
        const y = Math.max(0, box.y0 * scale - 2)
        const width = (box.x1 - box.x0) * scale + 4
        const height = (box.y1 - box.y0) * scale + 4
        context.drawImage(base, x, y, width, height, x, y, width, height)
      }
      if (boxes.length) plans.push({ page: pageNumber, boxes, keepBoxes })
      previews.push({
        page: pageNumber,
        dataUrl: canvas.toDataURL('image/jpeg', 0.82),
        width: page.getViewport({ scale: 1 }).width,
        height: page.getViewport({ scale: 1 }).height,
      })
      canvas.width = canvas.height = base.width = base.height = 0
      page.cleanup()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    checkCancelled(shouldStop)
    return { previews, pages, scanned: anyScanned, plans, stampPage, totalPages: pdf.numPages }
  } finally {
    await pdf.destroy()
  }
}
