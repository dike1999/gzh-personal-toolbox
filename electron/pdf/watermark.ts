import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  degrees,
  EncryptedPDFError,
  PDFDocument,
  PDFImage,
  PDFPage,
} from 'pdf-lib'
import { PdfProcessError, prepareDocumentForEditing } from './processor'
import type {
  WatermarkImage,
  WatermarkLayout,
  WatermarkOptions,
  WatermarkResult,
} from '../../src/shared/types'

function sanitizeSuffix(raw: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|]/g, '')
  if (!cleaned) return ''
  return cleaned.startsWith('-') || cleaned.startsWith('_') ? cleaned : `-${cleaned}`
}

async function resolveOutputPath(
  inputPath: string,
  options: WatermarkOptions,
): Promise<string> {
  if (options.outputMode === 'overwrite') return inputPath

  const suffix = sanitizeSuffix(options.suffix)
  if (!suffix) throw new PdfProcessError('invalid', '请填写输出后缀，例如 -水印')

  const dir = options.outputDir?.trim() || path.dirname(inputPath)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new Error('not a directory')
  } catch {
    throw new PdfProcessError('io', '输出文件夹不存在，请重新选择')
  }

  const base = path.basename(inputPath, path.extname(inputPath))
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const tail = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(dir, `${base}${suffix}${tail}.pdf`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  throw new PdfProcessError('io', '同名输出文件过多，无法生成新文件名')
}

function decodePng(dataUrl: string): Buffer {
  const marker = 'base64,'
  const index = dataUrl.indexOf(marker)
  if (index < 0) throw new PdfProcessError('invalid', '水印图片数据不合法')
  return Buffer.from(dataUrl.slice(index + marker.length), 'base64')
}

function drawCenter(
  width: number,
  height: number,
  cx: number,
  cy: number,
  rotation: number,
): { x: number; y: number } {
  const rad = (rotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: cx - ((width / 2) * cos - (height / 2) * sin),
    y: cy - ((width / 2) * sin + (height / 2) * cos),
  }
}

function drawWatermarkOnPage(
  page: PDFPage,
  image: PDFImage,
  watermark: WatermarkImage,
  layout: WatermarkLayout,
): void {
  const { width, height } = page.getSize()
  const w = Math.max(4, watermark.widthPt)
  const h = Math.max(4, watermark.heightPt)
  const margin = 40

  const points: Array<{ cx: number; cy: number }> = []

  if (layout.mode === 'tile') {
    const rows = Math.min(8, Math.max(1, layout.rows ?? 3))
    const cols = Math.min(8, Math.max(1, layout.cols ?? 3))
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const cx = cols === 1 ? width / 2 : margin + ((width - margin * 2) * col) / (cols - 1)
        const cy = rows === 1 ? height / 2 : margin + ((height - margin * 2) * row) / (rows - 1)
        points.push({ cx, cy })
      }
    }
  } else if (layout.mode === 'custom') {
    const xPct = Math.min(0.98, Math.max(0.02, layout.xPct ?? 0.5))
    const yPct = Math.min(0.98, Math.max(0.02, layout.yPct ?? 0.5))
    points.push({ cx: width * xPct, cy: height * (1 - yPct) })
  } else if (layout.mode === 'position') {
    const position = layout.position ?? 'center'
    const [vertical, horizontal] = position.split('-')
    const cx =
      horizontal === 'left'
        ? margin + w / 2
        : horizontal === 'right'
          ? width - margin - w / 2
          : width / 2
    const cy =
      vertical === 'top'
        ? height - margin - h / 2
        : vertical === 'bottom'
          ? margin + h / 2
          : height / 2
    points.push({ cx, cy })
  } else {
    points.push({ cx: width / 2, cy: height / 2 })
  }

  for (const point of points) {
    const origin = drawCenter(
      w,
      h,
      point.cx,
      point.cy,
      watermark.rotation,
    )
    page.drawImage(image, {
      x: origin.x,
      y: origin.y,
      width: w,
      height: h,
      opacity: Math.min(1, Math.max(0.05, watermark.opacity)),
      rotate: degrees(watermark.rotation),
    })
  }
}

export async function processWatermarkPdf(
  inputPath: string,
  options: WatermarkOptions,
): Promise<{ outputPath: string; pages: number }> {
  let bytes: Uint8Array
  try {
    bytes = await fs.readFile(inputPath)
  } catch (error) {
    throw new PdfProcessError('io', `读取 PDF 失败：${(error as Error).message}`)
  }

  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new PdfProcessError('encrypted', '密码保护的 PDF 暂不支持，后续接入解密能力')
    }
    throw new PdfProcessError('invalid', `无法解析该 PDF：${(error as Error).message}`)
  }

  prepareDocumentForEditing(doc, inputPath)

  const watermarkImage = await doc.embedPng(decodePng(options.watermark.dataUrl))
  const pages = doc.getPages()
  let affected = 0
  pages.forEach((page, index) => {
    const pageNumber = index + 1
    const wanted =
      options.pageRange === 'all' ||
      (options.pageRange === 'odd' && pageNumber % 2 === 1) ||
      (options.pageRange === 'even' && pageNumber % 2 === 0)
    if (!wanted) return
    drawWatermarkOnPage(page, watermarkImage, options.watermark, options.layout)
    affected += 1
  })

  if (affected === 0) {
    throw new PdfProcessError('invalid', '当前页面范围没有可写入的页面')
  }

  const outputPath = await resolveOutputPath(inputPath, options)
  const tempPath = `${outputPath}.${process.pid}.wm.tmp`

  try {
    if (options.outputMode === 'overwrite') {
      await fs.chmod(inputPath, 0o644).catch(() => undefined)
    }
    const saved = await doc.save({ useObjectStreams: false })
    await fs.writeFile(tempPath, saved)
    await fs.rename(tempPath, outputPath)
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined)
    throw new PdfProcessError('io', `写出 PDF 失败：${(error as Error).message}`)
  }

  return { outputPath, pages: affected }
}

export async function runWatermarkBatch(
  inputPaths: string[],
  options: WatermarkOptions,
  onProgress: (done: number, total: number, currentName: string) => void,
): Promise<WatermarkResult> {
  const startedAt = Date.now()
  const items: WatermarkResult['items'] = []
  const total = inputPaths.length

  onProgress(0, total, '')
  for (const inputPath of inputPaths) {
    const inputName = path.basename(inputPath)
    try {
      const result = await processWatermarkPdf(inputPath, options)
      items.push({
        inputPath,
        inputName,
        ok: true,
        outputPath: result.outputPath,
        pages: result.pages,
      })
    } catch (error) {
      items.push({
        inputPath,
        inputName,
        ok: false,
        message: (error as Error).message,
      })
    }
    onProgress(items.length, total, inputName)
  }

  return {
    total,
    succeeded: items.filter((item) => item.ok).length,
    failed: items.filter((item) => !item.ok).length,
    items,
    durationMs: Date.now() - startedAt,
  }
}
