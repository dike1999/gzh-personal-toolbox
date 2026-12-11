import type { PDFDocumentProxy } from 'pdfjs-dist'
import { decodePdfQr } from './pdf'

export interface QrCheckResult {
  status: '命中' | '未命中' | '需复核'
  reason: string
  url?: string
}

function isUrl(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  } catch {
    return false
  }
}

export async function analyzePdfQr(
  pdf: PDFDocumentProxy,
  targetText: string,
  shouldStop?: () => boolean,
): Promise<QrCheckResult> {
  if (shouldStop?.()) throw new Error('已终止')
  const texts = await decodePdfQr(pdf)
  if (shouldStop?.()) throw new Error('已终止')
  if (!texts.length) {
    return { status: '需复核', reason: '第一页左上角二维码未完整识别，请人工复核' }
  }

  let anyUrl = false
  let anyPageLoaded = false
  let anyNonUrl = false

  for (const raw of texts) {
    const value = String(raw).trim()
    if (!value) {
      anyNonUrl = true
      continue
    }
    if (!isUrl(value)) {
      anyNonUrl = true
      continue
    }
    anyUrl = true
    if (shouldStop?.()) throw new Error('已终止')
    const check = await window.docRenameApi.fetchPage(value, targetText)
    if (shouldStop?.()) throw new Error('已终止')
    if (check.pageLoaded) {
      anyPageLoaded = true
      if (check.containsTarget) {
        return {
          status: '命中',
          reason: `二维码已识别，打开的页面中检测到“${targetText}”`,
          url: check.finalUrl,
        }
      }
    }
  }

  if (anyUrl && anyPageLoaded) {
    return {
      status: '未命中',
      reason: `二维码已识别，但打开的页面中未检测到“${targetText}”`,
    }
  }
  if (anyNonUrl && !anyUrl) {
    return { status: '需复核', reason: '二维码已识别，但内容不是网址，请人工复核' }
  }
  return { status: '需复核', reason: '二维码未完整识别或页面无法正常打开，请人工复核' }
}
