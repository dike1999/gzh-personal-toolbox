import { watermarkPoints } from '../../src/shared/watermarkPlacement.ts'
import { promises as fs } from 'node:fs'
import {
  degrees,
  PDFDocument,
  PDFDict,
  PDFHexString,
  PDFImage,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import { isEncryptedPdf, PdfProcessError, prepareDocumentForEditing, findSignedFlag } from './processor.ts'
import { commitPdf, type WriteGuard } from './commit.ts'
import type {
  WatermarkImage,
  WatermarkLayout,
  WatermarkOptions,
} from '../../src/shared/types'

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

function placeWatermark(page: PDFPage, watermark: WatermarkImage, layout: WatermarkLayout) {
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const left = Math.max(media.x, crop.x)
  const bottom = Math.max(media.y, crop.y)
  const width = Math.min(media.x + media.width, crop.x + crop.width) - left
  const height = Math.min(media.y + media.height, crop.y + crop.height) - bottom
  const area = width > 0 && height > 0 ? { x: left, y: bottom, width, height } : media
  const angle = page.getRotation().angle
  const rotation = angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0
  const swapped = rotation === 90 || rotation === 270
  const userUnit = page.node.lookup(PDFName.of('UserUnit'))
  const scale = userUnit instanceof PDFNumber ? userUnit.asNumber() : 1
  const unit = Number.isFinite(scale) && scale > 0 ? scale : 1
  const viewport = {
    width: (swapped ? area.height : area.width) * unit,
    height: (swapped ? area.width : area.height) * unit,
  }
  // Layout uses the same displayed page coordinates as the preview, before undoing page rotation.
  const points = watermarkPoints(viewport, watermark.widthPt, watermark.heightPt, layout).map(({ cx, cy }) => {
    const x = cx / unit
    const y = cy / unit
    if (rotation === 90) return { cx: area.x + area.width - y, cy: area.y + x }
    if (rotation === 180) return { cx: area.x + area.width - x, cy: area.y + area.height - y }
    if (rotation === 270) return { cx: area.x + y, cy: area.y + area.height - x }
    return { cx: area.x + x, cy: area.y + y }
  })
  return {
    points,
    mark: {
      ...watermark,
      widthPt: watermark.widthPt / unit,
      heightPt: watermark.heightPt / unit,
      rotation: watermark.rotation + rotation,
    },
  }
}

function drawWatermarkAt(
  page: PDFPage,
  image: PDFImage,
  watermark: WatermarkImage,
  point: { cx: number; cy: number },
): void {
  const w = watermark.widthPt
  const h = watermark.heightPt
  const origin = drawCenter(w, h, point.cx, point.cy, watermark.rotation)
  page.drawImage(image, {
    ...origin,
    width: w,
    height: h,
    opacity: Math.min(1, Math.max(0.05, watermark.opacity)),
    rotate: degrees(watermark.rotation),
  })
}

function rotatedBounds(width: number, height: number, rotation: number): {
  width: number
  height: number
  dx: number
  dy: number
  cos: number
  sin: number
} {
  const rad = (rotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const corners = [
    [0, 0],
    [width * cos, width * sin],
    [-height * sin, height * cos],
    [width * cos - height * sin, width * sin + height * cos],
  ]
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return {
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
    dx: -minX,
    dy: -minY,
    cos,
    sin,
  }
}

function number(value: number): string {
  return Number(value.toFixed(4)).toString()
}

function addWatermarkAnnotation(
  doc: PDFDocument,
  page: PDFPage,
  image: PDFImage,
  watermark: WatermarkImage,
  point: { cx: number; cy: number },
): void {
  const bounds = rotatedBounds(watermark.widthPt, watermark.heightPt, watermark.rotation)
  const alpha = Math.min(1, Math.max(0.05, watermark.opacity))
  const matrix = [
    bounds.cos * watermark.widthPt, bounds.sin * watermark.widthPt,
    -bounds.sin * watermark.heightPt, bounds.cos * watermark.heightPt,
    bounds.dx, bounds.dy,
  ]
  const content = `q /Gswm gs ${matrix.map(number).join(' ')} cm /Im0 Do Q`
  const form = {
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: [0, 0, bounds.width, bounds.height],
    Resources: {
      XObject: { Im0: image.ref },
      ExtGState: { Gswm: { Type: 'ExtGState', ca: alpha, CA: alpha } },
    },
  }
  const appearance = doc.context.register(doc.context.stream(content, form))
  const annot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Stamp',
    Rect: [
      point.cx - bounds.width / 2,
      point.cy - bounds.height / 2,
      point.cx + bounds.width / 2,
      point.cy + bounds.height / 2,
    ],
    F: 4,
    NM: PDFString.of(`gzh-watermark-${Date.now()}`),
    T: PDFHexString.fromText('GZH Watermark'),
    Contents: PDFHexString.fromText(watermark.label || 'watermark'),
    AP: doc.context.obj({ N: appearance }),
  })
  page.node.addAnnot(doc.context.register(annot))
}

function removeExistingWatermarks(page: PDFPage, doc: PDFDocument): void {
  const annots = page.node.Annots()
  if (!annots) return
  for (let index = annots.size() - 1; index >= 0; index -= 1) {
    const ref = annots.get(index)
    if (!(ref instanceof PDFRef)) continue
    const annot = doc.context.lookup(ref)
    if (!(annot instanceof PDFDict)) continue
    const name = annot.get(PDFName.of('NM'))
    if (name instanceof PDFString || name instanceof PDFHexString) {
      if (name.decodeText().startsWith('gzh-watermark-')) {
        page.node.removeAnnot(ref)
      }
    }
  }
}

function wantedPage(
  pageNumber: number,
  options: WatermarkOptions,
  customPages: Set<number> | null,
): boolean {
  if (options.pageRange === 'all') return true
  if (options.pageRange === 'odd') return pageNumber % 2 === 1
  if (options.pageRange === 'even') return pageNumber % 2 === 0
  return customPages?.has(pageNumber) ?? false
}

function parseCustomPages(raw: string, pageCount: number): Set<number> {
  const pages = new Set<number>()
  for (const token of raw.split(/[,，\s]+/)) {
    if (!token) continue
    const match = token.match(/^(\d+)(?:-(\d+))?$/)
    if (!match) throw new PdfProcessError('invalid', '自定义页码格式不合法')
    const start = Number(match[1])
    const end = match[2] ? Number(match[2]) : start
    for (let page = Math.min(start, end); page <= Math.min(pageCount, Math.max(start, end)); page += 1) {
      if (page >= 1 && page <= pageCount) pages.add(page)
    }
  }
  return pages
}

export async function processWatermarkPdf(
  inputPath: string,
  outputPath: string,
  options: WatermarkOptions,
  guard: WriteGuard,
) {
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
    if (isEncryptedPdf(error)) {
      throw new PdfProcessError('encrypted', '密码保护的 PDF 暂不支持，后续接入解密能力')
    }
    throw new PdfProcessError('invalid', `无法解析该 PDF：${(error as Error).message}`)
  }

  if (!guard.allowSigned && findSignedFlag(doc)) throw new PdfProcessError('invalid', '签名信息已变化，请重新确认')
  prepareDocumentForEditing(doc, inputPath)

  const watermarkImage = await doc.embedPng(decodePng(options.watermark.dataUrl))
  const pages = doc.getPages()
  const customPages =
    options.pageRange === 'custom' ? parseCustomPages(options.customPages, pages.length) : null
  let affected = 0
  pages.forEach((page, index) => {
    const pageNumber = index + 1
    if (!wantedPage(pageNumber, options, customPages)) return
    const { mark, points } = placeWatermark(page, options.watermark, options.layout)
    if (options.editable) removeExistingWatermarks(page, doc)
    for (const point of points) {
      if (options.editable) addWatermarkAnnotation(doc, page, watermarkImage, mark, point)
      else drawWatermarkAt(page, watermarkImage, mark, point)
    }
    affected += 1
  })

  if (affected === 0) {
    throw new PdfProcessError('invalid', '当前页面范围没有可写入的页面')
  }

  const saved = await doc.save({ useObjectStreams: false })
  const backupPath = await commitPdf(inputPath, outputPath, saved, pages.length, check => {
    if (findSignedFlag(check)) throw new PdfProcessError('invalid', '输出仍含签名字段，未写出')
  }, guard)
  return { outputPath, pages: affected, backupPath }
}
