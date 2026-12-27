import type { OcrLine } from '../../../lib/ocr'
import { normalizeCjkText } from './cjk.ts'
import type { DocLine, OcrPage } from './types.ts'

export const OCR_PAGE_SCALE = 3
export const OCR_MAX_PIXELS = 12_000_000
export const OCR_MIN_SCORE = 0.25

export function resolveOcrScale(
  pageWidth: number,
  pageHeight: number,
  preferredScale = OCR_PAGE_SCALE,
  maxPixels = OCR_MAX_PIXELS,
): number {
  if (!Number.isFinite(pageWidth) || !Number.isFinite(pageHeight) || pageWidth <= 0 || pageHeight <= 0) {
    throw new Error('无效的页面尺寸')
  }
  if (!Number.isFinite(preferredScale) || preferredScale <= 0) {
    throw new Error('无效的 OCR 缩放比例')
  }
  if (!Number.isFinite(maxPixels) || maxPixels <= 0) return preferredScale
  const limited = Math.sqrt(maxPixels / (pageWidth * pageHeight))
  return Math.max(0.75, Math.min(preferredScale, limited))
}

export function ocrLinesToPage(lines: OcrLine[], scale: number): OcrPage {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('无效的 OCR 缩放比例')
  const converted: DocLine[] = []
  for (const line of lines) {
    if (!Number.isFinite(line.score) || line.score < OCR_MIN_SCORE) continue
    const text = normalizeCjkText(line.text.trim())
    if (!text) continue
    const { x0, y0, x1, y1 } = line.box
    if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) continue
    const left = x0 / scale
    const top = y0 / scale
    const right = x1 / scale
    const bottom = y1 / scale
    converted.push({
      text,
      x0: left,
      x1: right,
      y0: top,
      y1: bottom,
      centerY: (top + bottom) / 2,
    })
  }
  converted.sort((a, b) => a.centerY - b.centerY || a.x0 - b.x0)
  return {
    lines: converted,
    text: converted.map((line) => line.text).join('\n'),
  }
}
